import React, { useState } from "react";
import { CheckCircle2, Loader2, Star, XCircle } from "lucide-react";
import { supabase } from "../supabase";
import { needsOutcome } from "../lib/bookings";
import { sessionEnd } from "../lib/schedule";

interface SessionFollowUpProps {
  booking: any;
  isMentor: boolean;
  /** The other person, as shown in the question. */
  otherName: string;
  /** The student's rating for this session, if they left one. */
  rating: number | null;
  now: number;
  onChange: (changes: Record<string, unknown>, rating?: number) => void;
}

const LABELS = ["", "Poor", "Fair", "Good", "Great", "Excellent"];

/** Asks both people whether the session happened, and the student for a rating. */
export const SessionFollowUp: React.FC<SessionFollowUpProps> = ({ booking, isMentor, otherName, rating, now, onChange }) => {
  const [stars, setStars] = useState(0);
  const [hover, setHover] = useState(0);
  const [review, setReview] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const asks = needsOutcome(booking, isMentor, now);
  const end = sessionEnd(booking.confirmed_date, booking.confirmed_time, booking.confirmed_duration_minutes);
  const ended = end !== null && end.getTime() <= now;
  const answered = isMentor ? booking.mentor_outcome : booking.student_outcome;
  const canRate = !isMentor && rating === null && (booking.status === "completed" || (asks && ended));

  const answer = async (happened: boolean) => {
    setSaving(true);
    setError("");
    const { data, error } = await supabase.rpc("confirm_session_outcome", { p_booking_id: booking.id, p_happened: happened });
    setSaving(false);
    if (error) return setError(error.message);
    onChange({ status: data, [isMentor ? "mentor_outcome" : "student_outcome"]: happened ? "happened" : "not_happened" });
  };

  const submitRating = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError("");
    const { data, error } = await supabase.rpc("submit_session_rating", {
      p_booking_id: booking.id, p_rating: stars, p_review: review.trim() || null,
    });
    setSaving(false);
    if (error) return setError(error.message);
    onChange({ status: data, student_outcome: "happened" }, stars);
  };

  if (booking.needs_review) {
    return (
      <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-on-surface">
        Our team is checking what happened with this session and will get back to you.
      </p>
    );
  }
  if (!isMentor && rating !== null) {
    return (
      <p className="flex items-center gap-2 rounded-xl border border-green-500/20 bg-green-500/10 p-4 text-sm text-on-surface">
        <Star size={16} className="fill-yellow-400 text-yellow-400" /> You rated this session {rating}/5. Thank you!
      </p>
    );
  }
  if (!asks && !canRate) {
    return booking.status === "time_confirmed" && answered ? (
      <p className="rounded-xl border border-white/10 bg-surface-container p-4 text-sm text-on-surface-variant">
        Thanks for confirming. We're waiting for {otherName} to confirm too.
      </p>
    ) : null;
  }

  return (
    <div className="rounded-xl border border-primary/30 bg-primary/10 p-4 space-y-4">
      {canRate ? (
        <form onSubmit={submitRating} className="space-y-3">
          <fieldset>
            <legend className="font-bold text-on-surface">How was your session with {otherName}?</legend>
            <div className="mt-2 flex items-center gap-1" onMouseLeave={() => setHover(0)}>
              {[1, 2, 3, 4, 5].map((n) => (
                <button key={n} type="button" onClick={() => setStars(n)} onMouseEnter={() => setHover(n)}
                  aria-label={`${n} star${n > 1 ? "s" : ""}: ${LABELS[n]}`} aria-pressed={stars === n}
                  className="p-1.5 rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
                  <Star size={30} className={n <= (hover || stars) ? "text-yellow-400 fill-yellow-400" : "text-on-surface-variant/50"} />
                </button>
              ))}
              <span className="ml-2 text-sm font-semibold text-on-surface-variant">{LABELS[hover || stars]}</span>
            </div>
          </fieldset>
          {stars > 0 && (
            <div className="flex flex-col sm:flex-row gap-3">
              <textarea value={review} onChange={(e) => setReview(e.target.value)} maxLength={2000} rows={2}
                aria-label="Written review (optional)" placeholder="What helped? (optional)"
                className="flex-1 bg-surface-container border border-white/10 rounded-xl p-3 text-sm text-on-surface outline-none focus:border-primary/50" />
              <button type="submit" disabled={saving}
                className="sm:self-end px-6 py-3 bg-primary text-on-primary-fixed rounded-xl font-bold text-sm disabled:opacity-50 flex items-center justify-center gap-2">
                {saving && <Loader2 size={16} className="animate-spin" />} Submit rating
              </button>
            </div>
          )}
          {asks && (
            <button type="button" disabled={saving} onClick={() => answer(false)}
              className="text-sm text-on-surface-variant underline hover:text-on-surface disabled:opacity-50">
              The session didn't take place
            </button>
          )}
        </form>
      ) : (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p className="font-bold text-on-surface">Did your session with {otherName} take place?</p>
          <div className="flex gap-2">
            <button type="button" disabled={saving} onClick={() => answer(true)}
              className="flex items-center gap-2 px-4 py-2 rounded-full bg-green-500/20 text-green-500 border border-green-500/30 text-sm font-bold disabled:opacity-50">
              <CheckCircle2 size={16} /> Yes, it did
            </button>
            <button type="button" disabled={saving} onClick={() => answer(false)}
              className="flex items-center gap-2 px-4 py-2 rounded-full bg-surface-container text-on-surface border border-white/10 text-sm font-bold disabled:opacity-50">
              <XCircle size={16} /> No
            </button>
          </div>
        </div>
      )}
      {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
    </div>
  );
};
