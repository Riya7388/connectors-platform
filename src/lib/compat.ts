import { supabase } from "../supabase";

/**
 * Reads that also work on a database which has not had the files in supabase/migrations/ yet.
 * The older way is only tried when the database says that a column, function or table does not exist,
 * so it is never used once the migrations have run. Nothing here changes data, and the
 * database still decides what each person may read.
 */
interface Result { data: any; error: any; count?: number | null }

const NOT_THERE_YET = ["42703", "PGRST202", "PGRST204", "PGRST205", "42P01", "42883"];
export const isNotThereYet = (error: any) => NOT_THERE_YET.includes(error?.code);

export async function withFallback(now: PromiseLike<Result>, before: () => PromiseLike<Result>): Promise<Result> {
  const result = await now;
  return isNotThereYet(result.error) ? before() : result;
}

const OLD_BOOKING_COLUMNS = "id, student_id, mentor_id, status, payment_status, initial_message, confirmed_date, confirmed_time, confirmed_duration_minutes, requested_duration_minutes, amount_due, is_free_intro, meet_link, expires_at, created_at, updated_at";
/** What a student or mentor may read of a booking. The rest, such as our fee, is for admins. */
const BOOKING_COLUMNS = `${OLD_BOOKING_COLUMNS}, payment_due_at, student_outcome, mentor_outcome, needs_review`;

/** A booking query, or an update that returns the booking. An update refused for a missing column has changed nothing. */
export const queryBookings = (query: (columns: string) => PromiseLike<Result>) =>
  withFallback(query(BOOKING_COLUMNS), () => query(OLD_BOOKING_COLUMNS));

/** A query on mentors_public or mentors that uses is_archived. Without that column there are no hidden mentors. */
export const queryMentors = (query: (hasArchived: boolean) => PromiseLike<Result>) =>
  withFallback(query(true), () => query(false));

const tally = (rows: any[] | null, key: (row: any) => string) => {
  const counts = new Map<string, any>();
  for (const row of rows || []) counts.set(key(row), { row, n: (counts.get(key(row))?.n || 0) + 1 });
  return [...counts.values()];
};

export const pollVoteCounts = () => withFallback(supabase.rpc("poll_vote_counts"), async () => {
  const { data, error } = await supabase.from("poll_votes").select("poll_id, option_id");
  return { error, data: tally(data, (v) => v.option_id).map(({ row, n }) => ({ ...row, votes: n })) };
});

export const workshopCounts = () => withFallback(supabase.rpc("workshop_registration_counts"), async () => {
  const { data, error } = await supabase.from("session_registrations").select("session_id");
  return { error, data: tally(data, (r) => r.session_id).map(({ row, n }) => ({ ...row, registered: n })) };
});

export const adminBookings = () => withFallback(supabase.rpc("admin_list_bookings"), () => supabase.rpc("get_admin_booking_requests"));
export const adminFollowUps = () => withFallback(supabase.rpc("admin_list_followups"), () => supabase.rpc("get_admin_followups"));
export const adminWorkshopLinks = () => withFallback(supabase.rpc("admin_get_workshop_links"), () => supabase.from("workshop_sessions").select("id, meet_link"));
export const adminPayouts = () => withFallback(supabase.rpc("admin_list_payouts"), () => supabase.from("booking_requests")
  .select("id, student_id, mentor_id, status, confirmed_date, confirmed_time, confirmed_duration_minutes, amount_due, payment_status, platform_fee, mentor_payout, payout_status, payout_reference, payout_paid_at, created_at")
  .eq("payment_status", "paid").in("payout_status", ["pending", "paid"]).order("created_at", { ascending: false }));
