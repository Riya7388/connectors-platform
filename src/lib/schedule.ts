/** Session dates and times are stored as separate strings and always mean India time. */
const IST = "Asia/Kolkata";

export function sessionStart(date?: string | null, time?: string | null): Date | null {
  if (!date || !time) return null;
  const start = new Date(`${date}T${time.slice(0, 5)}:00+05:30`);
  return isNaN(start.getTime()) ? null : start;
}

export function sessionEnd(date?: string | null, time?: string | null, minutes?: number | null): Date | null {
  const start = sessionStart(date, time);
  return start && new Date(start.getTime() + (minutes || 30) * 60000);
}

/** Today in India as YYYY-MM-DD, for the `min` of a date input. */
export function todayIST(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: IST, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

/** Why this slot cannot be booked, or null if it can. The database checks this too. */
export function scheduleProblem(date: string, time: string): string | null {
  const start = sessionStart(date, time);
  if (!start) return "Choose a date and time.";
  if (start.getTime() <= Date.now()) return "That time has already passed. Please choose a future time (IST).";
  return null;
}

export function formatDateTime(value: Date | string): string {
  return new Intl.DateTimeFormat("en-IN", {
    weekday: "short", day: "numeric", month: "short", year: "numeric",
    hour: "numeric", minute: "2-digit", timeZone: IST,
  }).format(new Date(value)) + " IST";
}

export function formatSlot(date?: string | null, time?: string | null): string {
  const start = sessionStart(date, time);
  return start ? formatDateTime(start) : "";
}

export function googleCalendarUrl(event: { title: string; start: Date; minutes: number; details: string }): string {
  const stamp = (d: Date) => d.toISOString().replace(/[-:]|\.\d{3}/g, "");
  const end = new Date(event.start.getTime() + event.minutes * 60000);
  return "https://calendar.google.com/calendar/render?" + new URLSearchParams({
    action: "TEMPLATE", text: event.title, dates: `${stamp(event.start)}/${stamp(end)}`, details: event.details,
  });
}
