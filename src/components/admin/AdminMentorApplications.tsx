import React, { useCallback, useEffect, useState } from "react";
import { Archive, ArchiveRestore, Check, ChevronDown, ExternalLink, Loader2, RefreshCw, Search, X } from "lucide-react";
import { supabase } from "../../supabase";
import { getSignedUrl } from "../../lib/storage";
import { safeHttpsUrl } from "../../lib/links";
import { getInitials } from "../../lib/formatters";

type Filter = "pending" | "approved" | "rejected" | "archived" | "all";
const FILTERS: { id: Filter; label: string }[] = [
  { id: "pending", label: "To review" },
  { id: "approved", label: "Approved" },
  { id: "rejected", label: "Rejected" },
  { id: "archived", label: "Archived" },
  { id: "all", label: "All" },
];

const stateOf = (m: any): Filter =>
  m.is_archived ? "archived"
    : m.application_status === "approved" && m.verified ? "approved"
    : m.application_status === "rejected" ? "rejected" : "pending";

const BADGE: Record<string, string> = {
  pending: "bg-amber-500/10 text-amber-400 border-amber-500/30",
  approved: "bg-green-500/10 text-green-400 border-green-500/30",
  rejected: "bg-red-500/10 text-red-400 border-red-500/30",
  archived: "bg-white/5 text-[#A1A1AA] border-white/10",
};

/** Uploaded files belonging to an application, with the private bucket each is in. */
function documentsOf(m: any): { label: string; bucket: string; url: string }[] {
  const list = (value: unknown) => (Array.isArray(value) ? value : String(value ?? "").split(",")).map((v) => String(v ?? "").trim()).filter(Boolean);
  const numbered = (label: string, i: number, all: string[]) => (all.length > 1 ? `${label} ${i + 1}` : label);
  return [
    ...list(m.govt_id_url).map((url, i, all) => ({ label: numbered("ID proof", i, all), fallback: "government-ids", url })),
    ...list(m.student_id_front_url).map((url) => ({ label: "Student ID (front)", fallback: "student-ids", url })),
    ...list(m.student_id_back_url).map((url) => ({ label: "Student ID (back)", fallback: "student-ids", url })),
    ...list(m.achievement_proof_urls).map((url, i, all) => ({ label: numbered("Achievement proof", i, all), fallback: "achievement-proofs", url })),
  ].map(({ fallback, ...doc }) => ({
    ...doc,
    bucket: ["government-ids", "student-ids", "achievement-proofs"].find((b) => doc.url.includes(`/${b}/`)) ?? fallback,
  }));
}

const Fact: React.FC<{ label: string; value: unknown }> = ({ label, value }) => {
  const text = Array.isArray(value) ? value.filter(Boolean).join(", ") : value;
  return text ? (
    <div>
      <dt className="text-xs text-[#A1A1AA]">{label}</dt>
      <dd className="text-sm text-white break-words whitespace-pre-line">{String(text)}</dd>
    </div>
  ) : null;
};

export const AdminMentorApplications: React.FC<{ onChanged: () => void }> = ({ onChanged }) => {
  const [mentors, setMentors] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [filter, setFilter] = useState<Filter>("pending");
  const [search, setSearch] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase.from("mentors").select("*").order("created_at", { ascending: false });
    if (error) setError(error.message);
    setMentors(data || []);
    setLoading(false);
  }, []);
  useEffect(() => { load(); }, [load]);

  const run = async (id: string, message: string, call: () => PromiseLike<{ error: { message: string } | null }>) => {
    setBusyId(id);
    setError("");
    setNotice("");
    const { error } = await call();
    setBusyId(null);
    if (error) return setError(error.message);
    setNotice(message);
    setRejectingId(null);
    setReason("");
    await load();
    onChanged();
  };

  const review = (m: any, approve: boolean) =>
    run(m.id, approve ? `${m.full_name} is approved and now visible to students.` : `${m.full_name} was rejected and will get your reason by email.`,
      () => supabase.rpc("admin_review_mentor", { p_mentor_id: m.id, p_approve: approve, p_note: approve ? null : reason.trim() }));

  const archive = (m: any, archived: boolean) =>
    run(m.id, archived ? `${m.full_name} is hidden from students.` : `${m.full_name} is visible to students again.`,
      () => supabase.rpc("admin_set_mentor_archived", { p_mentor_id: m.id, p_archived: archived }));

  const openDocument = async (doc: { bucket: string; url: string }) => {
    // Opened straight away, because browsers block windows opened after a wait.
    const tab = window.open("", "_blank");
    const url = safeHttpsUrl(await getSignedUrl(doc.bucket, doc.url, 600));
    if (!url || !tab) {
      tab?.close();
      return setError("That document could not be opened. Please allow pop-ups and try again.");
    }
    tab.opener = null;
    tab.location.href = url;
  };

  const query = search.trim().toLowerCase();
  const shown = mentors.filter((m) =>
    (filter === "all" || stateOf(m) === filter) &&
    (!query || [m.full_name, m.personal_email, m.phone_number, m.college_name, m.exam_category, m.branch]
      .some((v) => String(v ?? "").toLowerCase().includes(query))));

  return (
    <section className="space-y-5" aria-label="Mentor applications">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Filter applications">
          {FILTERS.map(({ id, label }) => (
            <button key={id} onClick={() => setFilter(id)} aria-pressed={filter === id}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold border ${filter === id ? "bg-white text-black border-white" : "bg-[#141417] text-[#A1A1AA] border-white/10 hover:text-white"}`}>
              {label} ({id === "all" ? mentors.length : mentors.filter((m) => stateOf(m) === id).length})
            </button>
          ))}
        </div>
        <div className="flex gap-2">
          <label className="relative flex-1 lg:w-72">
            <span className="sr-only">Search applications</span>
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#A1A1AA]" />
            <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Name, email, phone or college"
              className="w-full pl-9 pr-3 py-2.5 bg-[#141417] border border-white/10 rounded-xl text-sm text-white outline-none focus:border-[#A855F7]" />
          </label>
          <button onClick={load} aria-label="Refresh applications" className="px-3 rounded-xl bg-[#141417] border border-white/10 text-white">
            <RefreshCw size={15} className={loading ? "animate-spin" : ""} />
          </button>
        </div>
      </div>

      {error && <p role="alert" className="p-3 rounded-xl bg-red-500/10 border border-red-500/20 text-sm text-red-400">{error}</p>}
      {notice && <p role="status" className="p-3 rounded-xl bg-green-500/10 border border-green-500/20 text-sm text-green-400">{notice}</p>}

      {loading && mentors.length === 0 ? (
        <div className="py-16 flex justify-center"><Loader2 className="animate-spin text-[#A855F7]" /></div>
      ) : shown.length === 0 ? (
        <p className="bg-[#141417] border border-white/10 rounded-2xl p-10 text-center text-sm text-[#A1A1AA]">
          {query ? "No applications match your search." : filter === "pending" ? "No applications are waiting for review." : "Nothing here."}
        </p>
      ) : (
        <ul className="space-y-3">
          {shown.map((m) => {
            const state = stateOf(m);
            const open = openId === m.id;
            const busy = busyId === m.id;
            const documents = documentsOf(m);
            const linkedIn = safeHttpsUrl(m.linkedin_url);
            return (
              <li key={m.id} className="bg-[#141417] border border-white/10 rounded-2xl">
                <div className="p-4 flex flex-col md:flex-row md:items-center gap-4">
                  <button onClick={() => setOpenId(open ? null : m.id)} aria-expanded={open} className="flex items-center gap-3 flex-1 min-w-0 text-left">
                    <span className="relative w-11 h-11 rounded-full overflow-hidden bg-[#1C1C21] flex items-center justify-center text-sm font-bold text-white shrink-0">
                      {getInitials(m.full_name)}
                      {m.profile_photo_url && <img src={m.profile_photo_url} alt="" onError={(e) => { e.currentTarget.hidden = true; }} className="absolute inset-0 w-full h-full object-cover" />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-white">{m.full_name}</span>
                        <span className={`px-2 py-0.5 rounded-md border text-[11px] font-bold ${BADGE[state]}`}>{FILTERS.find((f) => f.id === state)!.label}</span>
                      </span>
                      <span className="block text-xs text-[#A1A1AA] truncate">
                        {[m.college_name || m.current_organization, m.exam_category, m.created_at && `Applied ${new Date(m.created_at).toLocaleDateString("en-IN")}`].filter(Boolean).join(" · ")}
                      </span>
                    </span>
                    <ChevronDown size={18} className={`text-[#A1A1AA] shrink-0 transition-transform ${open ? "rotate-180" : ""}`} />
                  </button>
                  <div className="flex gap-2 shrink-0">
                    {(state === "pending" || state === "rejected") && (
                      <button disabled={busy} onClick={() => review(m, true)}
                        className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-green-500 text-black disabled:opacity-50">
                        {busy ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} Approve
                      </button>
                    )}
                    {state === "pending" && (
                      <button disabled={busy} onClick={() => { setRejectingId(m.id); setReason(""); }}
                        className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-red-500/10 text-red-400 border border-red-500/30 disabled:opacity-50">
                        <X size={14} /> Reject
                      </button>
                    )}
                    {state === "approved" && (
                      <button disabled={busy} onClick={() => archive(m, true)}
                        className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-[#1C1C21] text-white border border-white/10 disabled:opacity-50">
                        <Archive size={14} /> Hide
                      </button>
                    )}
                    {state === "archived" && (
                      <button disabled={busy} onClick={() => archive(m, false)}
                        className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-[#1C1C21] text-white border border-white/10 disabled:opacity-50">
                        <ArchiveRestore size={14} /> Restore
                      </button>
                    )}
                  </div>
                </div>

                {rejectingId === m.id && (
                  <form onSubmit={(e) => { e.preventDefault(); review(m, false); }} className="mx-4 mb-4 p-4 rounded-xl bg-[#1C1C21] space-y-3">
                    <label className="block text-sm font-semibold text-white">
                      What should {m.full_name} fix? They'll get this by email and can apply again.
                      <textarea required autoFocus value={reason} onChange={(e) => setReason(e.target.value)} maxLength={1000} rows={3}
                        placeholder="e.g. The ID photo is blurred. Please upload a clear one."
                        className="mt-2 w-full bg-[#141417] border border-white/10 rounded-xl p-3 text-sm font-normal outline-none focus:border-[#A855F7]" />
                    </label>
                    <div className="flex gap-2">
                      <button type="submit" disabled={busy || !reason.trim()} className="px-4 py-2 rounded-xl text-xs font-bold bg-red-500 text-white disabled:opacity-50">Reject and send</button>
                      <button type="button" onClick={() => setRejectingId(null)} className="px-4 py-2 rounded-xl text-xs font-bold text-[#A1A1AA]">Cancel</button>
                    </div>
                  </form>
                )}

                {open && (
                  <div className="border-t border-white/10 p-4 sm:p-6 space-y-5">
                    <div>
                      <h4 className="text-sm font-bold text-white mb-2">Documents</h4>
                      {documents.length === 0 ? <p className="text-sm text-amber-400">No proof was uploaded.</p> : (
                        <div className="flex flex-wrap gap-2">
                          {documents.map((doc) => (
                            <button key={doc.label + doc.url} onClick={() => openDocument(doc)}
                              className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-[#1C1C21] border border-white/10 text-white hover:border-[#A855F7]">
                              <ExternalLink size={13} /> {doc.label}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                    <dl className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
                      <Fact label="Email" value={m.personal_email} />
                      <Fact label="Phone" value={m.phone_number} />
                      <Fact label="WhatsApp" value={m.whatsapp_number} />
                      <Fact label="City" value={m.city} />
                      <Fact label="College" value={m.college_name === "Other" ? m.institution_other : m.college_name} />
                      <Fact label="Branch / degree" value={[m.branch, m.degree_type]} />
                      <Fact label="Graduation year" value={m.graduation_year} />
                      <Fact label="Exam" value={[m.exam_category, m.target_exam, m.other_exam, m.ca_stage, m.upsc_stage]} />
                      <Fact label="Organisation" value={[m.current_organization, m.years_of_experience && `${m.years_of_experience} years`]} />
                      <Fact label="Expertise" value={m.areas_of_expertise} />
                      <Fact label="Languages" value={m.languages_known} />
                      <Fact label="Availability" value={m.availability_time} />
                    </dl>
                    <dl className="space-y-4">
                      <Fact label="Bio" value={m.bio} />
                      <Fact label="Top achievement" value={m.top_achievement} />
                      <Fact label="Achievements" value={(m.achievements || []).join("\n")} />
                      <Fact label="How they help" value={m.help_statement} />
                      <Fact label="Last review note" value={m.review_note} />
                    </dl>
                    {linkedIn && <a href={linkedIn} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#C084FC] hover:underline">LinkedIn profile <ExternalLink size={13} /></a>}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
};
