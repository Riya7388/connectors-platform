import React from "react";
import { AlertCircle, CalendarClock, CheckCircle2, Clock, XCircle } from "lucide-react";
import { formatSlot } from "../lib/schedule";

/** Something this person should do about a booking. The lowest rank is the most urgent. */
export interface NextStep {
  bookingId: string;
  rank: number;
  title: string;
  detail: string;
  action: string;
  at: number;
}

export const NextSteps: React.FC<{ steps: NextStep[]; onOpen: (bookingId: string) => void }> = ({ steps, onOpen }) => {
  if (steps.length === 0) return null;
  const sorted = [...steps].sort((a, b) => a.rank - b.rank || a.at - b.at);
  return (
    <section className="space-y-4" aria-labelledby="next-steps">
      <h2 id="next-steps" className="text-2xl font-bold text-on-surface">Next steps</h2>
      <ul className="grid gap-3">
        {sorted.slice(0, 6).map((step) => (
          <li key={step.bookingId} className="bg-primary/10 border border-primary/20 rounded-2xl p-4 flex items-center justify-between gap-4">
            <div className="flex items-start gap-3 min-w-0">
              <CalendarClock size={20} className="text-primary shrink-0 mt-0.5" />
              <div className="min-w-0">
                <p className="font-bold text-on-surface">{step.title}</p>
                <p className="text-sm text-on-surface-variant">{step.detail}</p>
              </div>
            </div>
            <button onClick={() => onOpen(step.bookingId)} className="shrink-0 px-4 py-2 bg-primary text-on-primary-fixed rounded-full font-bold text-sm">
              {step.action}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
};

export const isExpired = (request: any) =>
  request.status === "expired" || (["pending", "accepted"].includes(request.status) && new Date() > new Date(request.expires_at));

const BADGES: Record<string, { label: string; tone: string; icon: typeof Clock }> = {
  expired: { label: "Expired", tone: "bg-red-500/10 text-red-500 border-red-500/20", icon: AlertCircle },
  pending: { label: "Pending", tone: "bg-amber-500/10 text-amber-500 border-amber-500/20", icon: Clock },
  accepted: { label: "Accepted", tone: "bg-blue-500/10 text-blue-500 border-blue-500/20", icon: CheckCircle2 },
  time_confirmed: { label: "Confirmed", tone: "bg-green-500/10 text-green-500 border-green-500/20", icon: CheckCircle2 },
  completed: { label: "Completed", tone: "bg-purple-500/10 text-purple-400 border-purple-500/20", icon: CheckCircle2 },
  declined: { label: "Declined", tone: "bg-surface-container-high text-on-surface-variant border-fg/10", icon: XCircle },
  not_held: { label: "Did not take place", tone: "bg-surface-container-high text-on-surface-variant border-fg/10", icon: XCircle },
};

/** The state of a booking, with its date once there is one. */
export const BookingStatus: React.FC<{ booking: any }> = ({ booking }) => {
  const expired = isExpired(booking);
  const badge = BADGES[expired ? "expired" : booking.status];
  const slot = !expired && ["time_confirmed", "completed"].includes(booking.status) && formatSlot(booking.confirmed_date, booking.confirmed_time);
  return (
    <div className="flex items-center gap-3 flex-wrap">
      {badge && (
        <span className={`flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold border ${badge.tone}`}>
          <badge.icon size={14} /> {badge.label}
        </span>
      )}
      {slot && (
        <span className="text-xs text-on-surface-variant font-medium whitespace-nowrap bg-surface-container-high px-2 py-1 rounded-md border border-fg/5">
          📅 {slot}
        </span>
      )}
    </div>
  );
};
