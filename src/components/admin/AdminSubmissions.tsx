import React, { useCallback, useEffect, useState } from "react";
import { Check, ExternalLink, Loader2, X } from "lucide-react";
import { supabase } from "../../supabase";
import { safeHttpsUrl } from "../../lib/links";
import { formatDateTime, formatSlot } from "../../lib/schedule";
import { KIND_LABEL, type ProposalKind } from "../ProposalForm";

const ExternalUrl: React.FC<{ url?: string | null }> = ({ url }) => {
  const href = safeHttpsUrl(url);
  return href ? <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex max-w-full items-center gap-1 text-fg hover:underline"><span className="truncate">{href}</span> <ExternalLink size={12} className="shrink-0" /></a> : null;
};

/** What mentors would like to publish. Approving puts it on the site at once. */
export const AdminSubmissions: React.FC<{ onChange: () => void }> = ({ onChange }) => {
  const [items, setItems] = useState<any[]>([]);
  const [filter, setFilter] = useState<"pending" | "approved" | "rejected">("pending");
  const [rejecting, setRejecting] = useState<{ id: string; note: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase.from("mentor_submissions").select("*, mentor:mentors(full_name)")
      .eq("status", filter).order("created_at", { ascending: filter === "pending" }).limit(100);
    if (error) setError(error.message);
    setItems(data || []);
    setLoading(false);
  }, [filter]);
  useEffect(() => { load(); }, [load]);

  const review = async (id: string, approve: boolean, note: string | null) => {
    setBusy(true);
    setError("");
    const { error } = await supabase.rpc("admin_review_submission", { p_id: id, p_approve: approve, p_note: note });
    setBusy(false);
    if (error) return setError(error.message);
    setRejecting(null);
    load();
    onChange();
  };

  return (
    <section className="space-y-5" aria-label="Mentor proposals">
      <div className="flex flex-wrap gap-1.5">
        {([["pending", "To review"], ["approved", "Published"], ["rejected", "Rejected"]] as const).map(([id, label]) => (
          <button key={id} aria-pressed={filter === id} onClick={() => { setError(""); setFilter(id); }} className="rounded-lg px-3 py-2 text-xs font-bold text-fg hover:bg-inset aria-pressed:bg-fg aria-pressed:text-on-fg">{label}</button>
        ))}
      </div>
      {error && <p role="alert" className="rounded-xl border border-red-500/20 bg-red-500/10 p-3 text-sm text-red-400">{error}</p>}
      {loading ? <div className="flex justify-center py-12"><Loader2 className="animate-spin text-fg" /></div>
        : items.length === 0 ? <p className="rounded-2xl border border-fg/10 bg-card p-10 text-center text-sm text-muted">{filter === "pending" ? "No proposals are waiting for you." : "Nothing here yet."}</p>
        : (
          <ul className="space-y-3">
            {items.map(({ id, kind, details: d, mentor, created_at, review_note }) => (
              <li key={id} className="space-y-4 rounded-2xl border border-fg/10 bg-card p-5">
                <div className="space-y-2 text-sm text-muted">
                  <p className="text-xs font-semibold">{KIND_LABEL[kind as ProposalKind]} by {mentor?.full_name || "a mentor"}, sent {formatDateTime(created_at)}</p>
                  <h3 className="break-words text-lg font-bold text-fg">{d.title || d.question}</h3>
                  {(d.description || d.subtitle) && <p className="whitespace-pre-line break-words">{d.description || d.subtitle}</p>}
                  {kind === "session" && <p>{formatSlot(d.session_date, d.start_time)}, {d.duration_minutes} minutes, {d.capacity ? `${d.capacity} seats` : "no seat limit"}, free</p>}
                  {Array.isArray(d.options) && <ul className="list-disc pl-5">{d.options.map((o: string) => <li key={o} className="break-words">{o}</li>)}</ul>}
                  <ExternalUrl url={d.url || d.meet_link} />
                  {review_note && <p className="whitespace-pre-line break-words">Note: {review_note}</p>}
                </div>
                {filter === "pending" && (rejecting && rejecting.id === id ? (
                  <form onSubmit={(e) => { e.preventDefault(); review(id, false, rejecting.note); }} className="space-y-3 rounded-xl bg-inset p-4">
                    <label className="block text-sm font-semibold text-fg">What should the mentor change?
                      <textarea required autoFocus rows={2} maxLength={1000} value={rejecting.note} onChange={(e) => setRejecting({ id, note: e.target.value })}
                        className="mt-2 w-full rounded-xl border border-fg/10 bg-card p-3 text-sm font-normal outline-none focus:border-fg" />
                    </label>
                    <div className="flex gap-2">
                      <button type="submit" disabled={busy || !rejecting.note.trim()} className="rounded-xl bg-red-500 px-4 py-2 text-xs font-bold text-white disabled:opacity-50">Reject</button>
                      <button type="button" onClick={() => setRejecting(null)} className="px-4 py-2 text-xs font-bold text-muted">Cancel</button>
                    </div>
                  </form>
                ) : (
                  <div className="flex gap-2">
                    <button disabled={busy} onClick={() => review(id, true, null)} className="flex items-center gap-1.5 rounded-xl bg-green-500 px-4 py-2 text-xs font-bold text-black disabled:opacity-50"><Check size={14} /> Approve and publish</button>
                    <button disabled={busy} onClick={() => setRejecting({ id, note: "" })} className="flex items-center gap-1.5 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-2 text-xs font-bold text-red-400 disabled:opacity-50"><X size={14} /> Reject</button>
                  </div>
                ))}
              </li>
            ))}
          </ul>
        )}
    </section>
  );
};
