// Run: deno test -A --no-check --config supabase/tests/functions/deno.json supabase/tests/functions
import { tables, users } from "./supabase.ts"

Deno.env.set("RESEND_API_KEY", "test")
let sent: any[] = []
let resendUp = true
globalThis.fetch = ((_: string, init: any) => {
  if (!resendUp) return Promise.resolve(new Response("{}", { status: 500 }))
  sent.push(JSON.parse(init.body))
  return Promise.resolve(new Response("{}"))
}) as any
await import("../../functions/send-email/index.ts")

const at = (minutes: number) => {
  const ist = new Date(Date.now() + (minutes + 330) * 60000).toISOString()
  return { date: ist.slice(0, 10), time: ist.slice(11, 19) }
}
const slot = at(60)

function reset() {
  sent = []; resendUp = true
  users.student = { id: "s1", email: "student@x.in", user_metadata: { full_name: "<img src=x>\nBcc: evil" } }
  users.mentor = { id: "m1", email: "mentor@x.in" }
  users.stranger = { id: "z1", email: "stranger@x.in" }
  tables.email_log = []
  tables.mentors = [{ id: "M", user_id: "m1", full_name: "Asha" }]
  tables.booking_requests = [{ id: "B", student_id: "s1", mentor_id: "M", status: "pending", payment_status: null }]
  const session = { title: "Talk", session_date: slot.date, start_time: slot.time, duration_minutes: 60, meet_link: "https://meet.google.com/abc", status: "upcoming" }
  tables.session_registrations = [
    { id: "R1", full_name: "Paid", email: "paid@x.in", payment_status: "paid", session },
    { id: "R2", full_name: "Unpaid", email: "unpaid@x.in", payment_status: "pending", session },
  ]
}
async function call(token: string, body: unknown, headers = {}) {
  const res = await (globalThis as any).handler(new Request("http://x", {
    method: "POST", body: JSON.stringify(body), headers: { Authorization: `Bearer ${token}`, ...headers },
  }))
  return { status: res.status, body: await res.json() }
}
function eq(actual: unknown, expected: unknown) {
  const [a, b] = [JSON.stringify(actual), JSON.stringify(expected)]
  if (a !== b) throw new Error(`expected ${b}, got ${a}`)
}
const to = () => sent.flatMap((m) => m.to)

Deno.test("the anon key cannot send anything", async () => {
  reset()
  eq((await call("anon", { type: "new_request", bookingId: "B", to: "victim@x.in", html: "<b>phish</b>" })).status, 401)
  eq((await call("anon", { to: "victim@x.in", subject: "hi", html: "phish" })).status, 401)
  eq(sent, [])
})
Deno.test("a stranger or the wrong side cannot send", async () => {
  reset()
  eq((await call("stranger", { type: "new_request", bookingId: "B" })).status, 403)
  eq((await call("student", { type: "request_accepted", bookingId: "B" })).status, 403)
  eq((await call("mentor", { type: "payment_success", bookingId: "B" })).status, 403)
  eq((await call("mentor", { type: "request_accepted", bookingId: "B" })).status, 409)
  eq(sent, [])
})
Deno.test("a request goes to the mentor only, escaped, once", async () => {
  reset()
  await call("student", { type: "new_request", bookingId: "B", to: "victim@x.in" })
  await call("student", { type: "new_request", bookingId: "B" })
  eq(to(), ["mentor@x.in"])
  if (sent[0].html.includes("<img src=x>") || /[\r\n]/.test(sent[0].subject)) throw new Error("not escaped")
})
Deno.test("a name cannot carry a link", async () => {
  reset()
  users.student.user_metadata.full_name = "Account locked, go to https://evil.example/login or evil.example"
  await call("student", { type: "new_request", bookingId: "B" })
  if (/evil\.example/.test(sent[0].subject + sent[0].html)) throw new Error(sent[0].subject)
})
Deno.test("only the database can send database emails", async () => {
  reset()
  Object.assign(tables.booking_requests[0], { status: "time_confirmed", confirmed_date: slot.date, confirmed_time: slot.time })
  eq((await call("", { type: "session_reminder", bookingId: "B" }, { "x-internal-secret": "guess" })).status, 401)
  await call("", { type: "session_reminder", bookingId: "B" }, { "x-internal-secret": "db-secret" })
  eq(to(), ["student@x.in", "mentor@x.in"])
})
Deno.test("a failed email can be sent again", async () => {
  reset(); resendUp = false
  eq((await call("student", { type: "new_request", bookingId: "B" })).status, 500)
  resendUp = true
  await call("student", { type: "new_request", bookingId: "B" })
  eq(to(), ["mentor@x.in"])
})
Deno.test("workshop mail reaches paid registrants only, with our content, on time", async () => {
  reset()
  await call("anon", { type: "workshop_registered", to: ["paid@x.in", "unpaid@x.in", "victim@x.in"], data: { session_title: "Talk", meet_link: "https://evil.example" } })
  eq(to(), ["paid@x.in"])
  if (sent[0].html.includes("evil") || sent[0].html.includes("meet.google.com")) throw new Error("wrong content")
  await call("anon", { type: "workshop_started", to: "paid@x.in", data: { session_title: "Talk" } })
  eq(sent.length, 1)
  await call("anon", { type: "workshop_reminder", to: "paid@x.in", data: { session_title: "Talk" } })
  eq(sent.length, 2)
  if (!sent[1].html.includes("https://meet.google.com/abc")) throw new Error("no link")
})
Deno.test("a report's reason cannot put a link in the admins' inbox", async () => {
  reset()
  users.admin = { id: "a1", email: "admin@x.in" }
  tables.admins = [{ user_id: "a1" }]
  tables.session_reports = [{ id: "P", booking_request_id: "B", reported_by: "s1", reason: "Urgent: log in at https://evil.example/admin\nBcc: x@evil.example " + "x".repeat(500), details: "d" }]
  eq((await call("student", { type: "issue_report", bookingId: "B" })).status, 200)
  eq(to(), ["admin@x.in"])
  if (/https?:|evil\.example|[\r\n]|x{100}/.test(sent[0].subject)) throw new Error(sent[0].subject)
})
