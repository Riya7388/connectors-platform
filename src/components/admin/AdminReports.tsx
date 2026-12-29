import React, { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { supabase } from "../../supabase";
import { adminBookings } from "../../lib/compat";
import { formatDateTime } from "../../lib/schedule";

const STATES = { open: "Open", reviewing: "Reviewing", resolved_refunded: "Resolved, refunded", resolved_no_refund: "Resolved, no refund" };

/** Issues that students and mentors reported from a chat. */
export const AdminReports: React.FC<{ onChange: () => void }> = ({ onChange }) => {
  const [reports, setReports] = useState<any[]>([]);
  const [people, setPeople] = useState<Record<string, any>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    (async () => {
      const [list, bookings] = await Promise.all([
        supabase.from("session_reports").select("*").order("created_at", { ascending: false }).limit(200),
        adminBookings(),
      ]);
      const failed = list.error || bookings.error;
      if (failed) setError(failed.message);
      setReports(list.data || []);
      setPeople(Object.fromEntries((bookings.data || []).map((b: any) => [b.id, b])));
      setLoading(false);
    })();
  }, []);

  const setStatus = async (id: string, status: string) => {
    setError("");
    const { error } = await supabase.from("session_reports").update({ status }).eq("id", id);
    if (error) return setError(error.message);
    setReports((all) => all.map((r) => (r.id === id ? { ...r, status } : r)));
    onChange();
  };

  if (loading) return <div className="flex justify-center py-12"><Loader2 className="animate-spin text-fg" /></div>;
  return (
    <section className="space-y-4" aria-label="Issue reports">
      <p className="text-sm text-muted">This only records your decision. Make the refund itself in Razorpay.</p>
      {error && <p role="alert" className="rounded-xl border border-red-500/20 bg-red-500/10 p-3 text-sm text-red-400">{error}</p>}
      {reports.length === 0 ? <p className="rounded-2xl border border-fg/10 bg-card p-10 text-center text-sm text-muted">Nobody has reported an issue.</p> : (
        <ul className="space-y-3">
          {reports.map((r) => {
            const b = people[r.booking_request_id];
            return (
              <li key={r.id} className="flex flex-col justify-between gap-4 rounded-2xl border border-fg/10 bg-card p-5 sm:flex-row">
                <div className="min-w-0 space-y-1 text-sm text-muted">
                  <p className="font-bold capitalize text-fg">{String(r.reason).replace(/_/g, " ")}</p>
                  {r.details && <p className="whitespace-pre-line break-words">{r.details}</p>}
                  {b && <p>{b.student_name || "Student"} with {b.mentor_name || "mentor"}. Reported by the {r.reported_by === b.student_id ? "student" : "mentor"}.</p>}
                  <p className="text-xs">{formatDateTime(r.created_at)}</p>
                </div>
                <label className="shrink-0 text-xs text-muted">Status
                  <select value={r.status} onChange={(e) => setStatus(r.id, e.target.value)} className="mt-1 block rounded-xl border border-fg/10 bg-inset px-3 py-2 text-sm text-fg">
                    {Object.entries(STATES).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                  </select>
                </label>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
};
