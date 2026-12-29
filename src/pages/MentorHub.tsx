import React, { useCallback, useEffect, useState } from "react";
import { ExternalLink, Loader2, MessageSquare, Pencil, Plus, UserRound } from "lucide-react";
import { supabase } from "../supabase";
import { EmptyState, PageShell, Panel } from "../components/PageShell";
import { BookingStatus, NextSteps, isExpired, type NextStep } from "../components/BookingParts";
import { KIND_LABEL, ProposalForm, type ProposalKind } from "../components/ProposalForm";
import { needsOutcome, sendBookingEmail } from "../lib/bookings";
import { isNotThereYet, queryBookings } from "../lib/compat";
import { formatDateTime, formatSlot, sessionEnd } from "../lib/schedule";

const PROPOSAL_STATE: Record<string, { label: string; tone: string }> = {
  pending: { label: "Waiting for approval", tone: "bg-amber-500/10 text-amber-500 border-amber-500/20" },
  approved: { label: "Published", tone: "bg-green-500/10 text-green-500 border-green-500/20" },
  rejected: { label: "Not published", tone: "bg-red-500/10 text-red-400 border-red-500/20" },
};
const PAGE_OF: Record<ProposalKind, string> = { session: "sessions", video: "resources", poll: "polls" };

function nextSteps(bookings: any[]): NextStep[] {
  return bookings.flatMap((b) => {
    const slot = formatSlot(b.confirmed_date, b.confirmed_time);
    const end = sessionEnd(b.confirmed_date, b.confirmed_time, b.confirmed_duration_minutes);
    const step = (rank: number, title: string, detail: string, action: string) => [{ bookingId: b.id, rank, title, detail, action, at: end?.getTime() ?? 0 }];
    if (needsOutcome(b, true)) return step(1, "Did your session with a student take place?", slot, "Confirm");
    if (b.status !== "time_confirmed" || b.payment_status === "pending" || !end || end.getTime() < Date.now()) return [];
    return b.meet_link ? step(2, "Upcoming session with a student", slot, "Open") : step(0, `Add the meeting link for ${slot}`, "Session with a student", "Add link");
  });
}

/** Everything an approved mentor can do. The database checks each step again. */
export const MentorHub: React.FC<{ setActiveTab: (tab: string) => void }> = ({ setActiveTab }) => {
  const [mentor, setMentor] = useState<any>(null);
  const [requests, setRequests] = useState<any[]>([]);
  const [proposals, setProposals] = useState<any[]>([]);
  const [canPropose, setCanPropose] = useState(false);
  const [draft, setDraft] = useState<{ kind: ProposalKind; initial?: Record<string, any> } | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    const { data: { session } } = await supabase.auth.getSession();
    const { data: own, error } = await supabase.from("mentors").select("*").eq("user_id", session?.user.id ?? "").limit(1).maybeSingle();
    if (error) setError("Your mentor page could not be loaded. Please try again.");
    if (own?.application_status === "approved") {
      const [bookings, sent] = await Promise.all([
        queryBookings((columns) => supabase.from("booking_requests").select(columns).eq("mentor_id", own.id).order("created_at", { ascending: false })),
        supabase.from("mentor_submissions").select("*").eq("mentor_id", own.id).order("created_at", { ascending: false }).limit(50),
      ]);
      if (bookings.error || (sent.error && !isNotThereYet(sent.error))) setError("Some of your page could not be loaded. Please try again.");
      setRequests(bookings.data || []);
      setProposals(sent.data || []);
      setCanPropose(!sent.error);
    }
    setMentor(own);
    setLoading(false);
  }, []);
  useEffect(() => { load(); }, [load]);

  const run = async (action: () => PromiseLike<{ error: any }>, done?: () => void) => {
    setBusy(true);
    setError("");
    setNotice("");
    const { error } = await action();
    setBusy(false);
    if (error) return setError(error.message);
    done?.();
    load();
  };

  const answer = (id: string, status: "accepted" | "declined") => run(
    () => supabase.from("booking_requests").update({ status }).eq("id", id),
    () => sendBookingEmail(status === "accepted" ? "request_accepted" : "request_declined", id),
  );

  if (loading) return <div className="flex min-h-[60vh] items-center justify-center"><Loader2 size={36} className="animate-spin text-fg" /></div>;

  if (mentor?.application_status !== "approved") {
    return (
      <PageShell title="Mentor page">
        <EmptyState icon={<UserRound size={22} />} title={error ? "Something went wrong" : mentor ? "Your application is not approved yet" : "This page is for mentors"}
          text={error || (mentor ? "You can use this page once an admin has approved your application." : "Apply to become a mentor. An admin checks every application.")}>
          <button onClick={() => (error ? window.location.reload() : setActiveTab("become-mentor"))} className="btn-main px-6">
            {error ? "Reload page" : mentor ? "View my application" : "Become a mentor"}
          </button>
        </EmptyState>
      </PageShell>
    );
  }

  return (
    <PageShell title="Mentor page" intro="Your students, your profile and what you would like to share with everyone.">
      <div className="space-y-10">
        {error && <p role="alert" className="rounded-xl border border-red-500/20 bg-red-500/10 p-4 text-sm text-red-400">{error}</p>}
        {notice && <p role="status" className="rounded-xl border border-green-500/20 bg-green-500/10 p-4 text-sm text-green-400">{notice}</p>}
        {mentor.is_archived && (
          <p role="status" className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-fg">
            An admin has hidden your profile, so students cannot find or book you right now. Please contact support.
          </p>
        )}

        <Panel as="section" aria-label="Profile" className="flex flex-col gap-5 p-6 sm:flex-row sm:items-center sm:justify-between">
          <label className="flex cursor-pointer items-center gap-3">
            <input type="checkbox" role="switch" checked={!!mentor.is_online} disabled={busy || mentor.is_archived} className="peer sr-only"
              onChange={(e) => { const is_online = e.target.checked; run(() => supabase.from("mentors").update({ is_online, last_online_at: new Date().toISOString() }).eq("id", mentor.id)); }} />
            <span aria-hidden="true" className="relative h-6 w-11 shrink-0 rounded-full bg-fg/20 transition-colors after:absolute after:left-0.5 after:top-0.5 after:h-5 after:w-5 after:rounded-full after:bg-white after:transition-transform peer-checked:bg-green-500 peer-checked:after:translate-x-5 peer-focus-visible:ring-2 peer-focus-visible:ring-fg" />
            <span>
              <span className="block font-bold text-fg">{mentor.is_online ? "You are available" : "You are offline"}</span>
              <span className="block text-sm text-muted">Students see this on your profile.</span>
            </span>
          </label>
          <div className="space-y-2">
            <div className="flex flex-wrap gap-2">
            <button onClick={() => setActiveTab("become-mentor")} className="flex items-center gap-2 rounded-xl border border-fg/10 bg-inset px-4 py-2 text-sm font-bold text-fg"><Pencil size={14} /> Edit profile</button>
            <button onClick={() => setActiveTab(`mentor-profile/${mentor.id}`)} className="flex items-center gap-2 rounded-xl border border-fg/10 bg-inset px-4 py-2 text-sm font-bold text-fg"><ExternalLink size={14} /> View as a student</button>
            </div>
            <p className="max-w-sm text-xs text-muted">College, ID proof and LinkedIn are verified and stay locked. Contact support if one of them is wrong.</p>
          </div>
        </Panel>

        <NextSteps steps={nextSteps(requests)} onOpen={(id) => setActiveTab(`chat/${id}`)} />

        <section aria-labelledby="requests" className="space-y-4">
          <h2 id="requests" className="text-2xl font-bold text-fg">Requests from students</h2>
          {requests.length === 0 ? <p className="rounded-2xl border border-fg/10 bg-card p-8 text-center text-sm text-muted">You have no requests yet.</p> : (
            <ul className="grid gap-4">
              {requests.map((req) => {
                const expired = isExpired(req);
                return (
                  <li key={req.id} className="flex flex-col gap-4 rounded-2xl border border-fg/10 bg-card p-5 sm:p-6">
                    <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                      <div>
                        <h3 className="text-lg font-bold text-fg">Student {req.student_id.substring(0, 6)}</h3>
                        <p className="text-sm text-muted">Requested {new Date(req.created_at).toLocaleDateString("en-IN")}</p>
                      </div>
                      <BookingStatus booking={req} />
                    </div>
                    {req.initial_message && <p className="whitespace-pre-line break-words rounded-xl bg-inset p-4 text-sm text-muted">{req.initial_message}</p>}
                    {!expired && req.status === "pending" && (
                      <div className="flex gap-3">
                        <button disabled={busy} onClick={() => answer(req.id, "accepted")} className="flex-1 rounded-xl border border-green-500/30 bg-green-500/20 py-2.5 text-sm font-bold text-green-500 disabled:opacity-50">Accept</button>
                        <button disabled={busy} onClick={() => answer(req.id, "declined")} className="flex-1 rounded-xl border border-red-500/20 bg-red-500/10 py-2.5 text-sm font-bold text-red-500 disabled:opacity-50">Decline</button>
                      </div>
                    )}
                    {!expired && ["accepted", "time_confirmed", "completed"].includes(req.status) && (
                      <button onClick={() => setActiveTab(`chat/${req.id}`)} className="flex items-center gap-2 self-end rounded-full bg-fg px-6 py-2.5 text-sm font-bold text-on-fg">
                        <MessageSquare size={16} /> {req.status === "completed" ? "View session" : "Open chat"}
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {canPropose && <section aria-labelledby="proposals" className="space-y-4">
          <div>
            <h2 id="proposals" className="text-2xl font-bold text-fg">Share something with everyone</h2>
            <p className="mt-1 text-sm text-muted">Propose a free group session, a video for the library or a poll. It is published once an admin approves it.</p>
          </div>
          {!mentor.is_archived && (
            <div className="flex flex-wrap gap-2">
              {(Object.keys(KIND_LABEL) as ProposalKind[]).map((kind) => (
                <button key={kind} onClick={() => { setNotice(""); setDraft({ kind }); }} aria-pressed={draft?.kind === kind}
                  className="flex items-center gap-2 rounded-xl border border-fg/10 bg-card px-4 py-2.5 text-sm font-bold text-fg aria-pressed:bg-fg aria-pressed:text-on-fg">
                  <Plus size={15} /> {KIND_LABEL[kind]}
                </button>
              ))}
            </div>
          )}
          {draft && (
            <Panel>
              <ProposalForm key={`${draft.kind}-${draft.initial ? JSON.stringify(draft.initial) : "new"}`} kind={draft.kind} initial={draft.initial} onCancel={() => setDraft(null)}
                onSent={() => { setDraft(null); setNotice("Sent. You will see the answer here once an admin has checked it."); load(); }} />
            </Panel>
          )}
          {proposals.length > 0 && (
            <ul className="divide-y divide-fg/5 rounded-2xl border border-fg/10 bg-card">
              {proposals.map((p) => {
                const state = PROPOSAL_STATE[p.status];
                return (
                  <li key={p.id} className="flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center">
                    <div className="min-w-0">
                      <p className="break-words font-semibold text-fg">{p.details.title || p.details.question}</p>
                      <p className="text-xs text-muted">{KIND_LABEL[p.kind as ProposalKind]}, sent {formatDateTime(p.created_at)}</p>
                      {p.review_note && <p className="mt-1 whitespace-pre-line break-words text-sm text-muted">{p.review_note}</p>}
                    </div>
                    <div className="flex shrink-0 items-center gap-3">
                      <span className={`rounded-full border px-3 py-1 text-xs font-bold ${state?.tone}`}>{state?.label}</span>
                      {p.status === "pending" && <button disabled={busy} onClick={() => run(() => supabase.rpc("withdraw_submission", { p_id: p.id }))} className="text-sm font-bold text-muted hover:text-fg disabled:opacity-50">Withdraw</button>}
                      {p.status === "rejected" && !mentor.is_archived && <button onClick={() => { setNotice(""); setDraft({ kind: p.kind, initial: p.details }); }} className="text-sm font-bold text-fg hover:underline">Change and resend</button>}
                      {p.status === "approved" && <button onClick={() => setActiveTab(PAGE_OF[p.kind as ProposalKind])} className="text-sm font-bold text-fg hover:underline">View</button>}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>}
      </div>
    </PageShell>
  );
};
