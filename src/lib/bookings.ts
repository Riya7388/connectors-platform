import { supabase } from "../supabase";
import { sessionStart } from "./schedule";

type BookingEmail =
  | "new_request" | "request_accepted" | "request_declined" | "first_message"
  | "session_confirmed" | "session_rescheduled" | "issue_report";

/** The server works out recipients and content from the booking. A failed email never blocks the action. */
export function sendBookingEmail(type: BookingEmail, bookingId: string) {
  supabase.functions.invoke("send-email", { body: { type, bookingId } })
    .then(({ error }) => { if (error) console.error(`Email "${type}" was not sent:`, error); })
    .catch(console.error);
}

/**
 * True when this person still has to say whether the session took place.
 * A session is never completed just because its time has passed.
 */
export function needsOutcome(booking: any, asMentor: boolean, now = Date.now()): boolean {
  const start = sessionStart(booking.confirmed_date, booking.confirmed_time);
  return booking.status === "time_confirmed"
    && !booking.needs_review
    && ["paid", "not_required"].includes(booking.payment_status)
    && !(asMentor ? booking.mentor_outcome : booking.student_outcome)
    && start !== null && start.getTime() <= now;
}
