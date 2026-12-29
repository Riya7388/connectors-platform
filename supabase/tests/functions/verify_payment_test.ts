import { tables, users } from "./supabase.ts"

Deno.env.set("RAZORPAY_KEY_ID", "k"); Deno.env.set("RAZORPAY_KEY_SECRET", "s")
await import("../../functions/verify-razorpay-payment/index.ts")
const handler = (globalThis as any).handler

let payment: any
function reset() {
  payment = { id: "p1", order_id: "o1", amount: 50000, currency: "INR", status: "captured" }
  globalThis.fetch = (() => Promise.resolve(Response.json(payment))) as any
  users.student = { id: "s1", email: "student@x.in" }
  users.stranger = { id: "z1", email: "stranger@x.in" }
  tables.mentor_payout_settings = [{ mentor_id: "M", commission_percent: 20 }]
  tables.booking_requests = [
    { id: "B", student_id: "s1", mentor_id: "M", amount_due: 500, status: "time_confirmed", payment_status: "pending", razorpay_order_id: "o1", mentors: { id: "M", is_paid: true } },
    { id: "B2", student_id: "s1", mentor_id: "M", amount_due: 500, status: "time_confirmed", payment_status: "pending", razorpay_order_id: "o2", mentors: { id: "M", is_paid: true } },
  ]
  tables.session_registrations = [{ id: "R", session_id: "W", user_id: "s1", payment_status: "pending", razorpay_order_id: "o1", session: { price_amount: 50000 } }]
}
async function sign(order: string, id: string, secret = "s") {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"])
  const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${order}|${id}`))
  return [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, "0")).join("")
}
async function call(token: string, extra: any = {}) {
  const body = { bookingRequestId: "B", razorpay_order_id: "o1", razorpay_payment_id: "p1", razorpay_signature: await sign("o1", "p1"), ...extra }
  const res = await handler(new Request("http://x", { method: "POST", body: JSON.stringify(body), headers: { Authorization: `Bearer ${token}` } }))
  await res.text()
  return res.status
}
const workshop = { kind: "workshop_session", registration_id: "R" }
const paid = () => [...tables.booking_requests, ...tables.session_registrations].filter((r) => r.payment_status === "paid").map((r) => r.id).join()
function eq(actual: unknown, expected: unknown) {
  if (actual !== expected) throw new Error(`got ${actual}, want ${expected}`)
}

Deno.test("a real payment is recorded, with the fee", async () => {
  reset()
  eq(await call("student"), 200); eq(paid(), "B")
  eq(tables.booking_requests[0].platform_fee, 100); eq(tables.booking_requests[0].mentor_payout, 400)
  reset()
  eq(await call("student", workshop), 200); eq(paid(), "R")
})
Deno.test("without a commission the payout waits, and stays visible", async () => {
  for (const settings of [[], [{ mentor_id: "M", commission_percent: null }], [{ mentor_id: "M", commission_percent: 150 }]]) {
    reset()
    tables.mentor_payout_settings = settings
    eq(await call("student"), 200); eq(paid(), "B")
    eq(tables.booking_requests[0].payout_status, "pending"); eq(tables.booking_requests[0].mentor_payout, null)
  }
})
Deno.test("repeating it does not release a second payout", async () => {
  reset()
  await call("student")
  tables.booking_requests[0].payout_status = "paid"
  eq(await call("student"), 200); eq(tables.booking_requests[0].payout_status, "paid")
})
const attacks: [string, string, any, any?][] = [
  ["not signed in", "", {}],
  ["somebody else's booking", "stranger", {}],
  ["somebody else's registration", "stranger", workshop],
  ["made-up signature", "student", { razorpay_signature: "0".repeat(64) }],
  ["signature as a list", "student", { razorpay_signature: ["x"] }],
  ["one payment for two bookings", "student", { bookingRequestId: "B2" }],
  ["only authorised", "student", {}, { status: "failed" }],
  ["refunded", "student", {}, { status: "refunded" }],
  ["one rupee", "student", {}, { amount: 100 }],
  ["one rupee for a workshop", "student", workshop, { amount: 100 }],
  ["another currency", "student", {}, { currency: "IDR" }],
  ["payment for another order", "student", {}, { order_id: "o9" }],
]
for (const [name, token, extra, change] of attacks) {
  Deno.test(`refused: ${name}`, async () => {
    reset()
    Object.assign(payment, change)
    if (await call(token, extra) < 400) throw new Error("accepted")
    eq(paid(), "")
  })
}
Deno.test("refused: signed with another key", async () => {
  reset()
  eq(await call("student", { razorpay_signature: await sign("o1", "p1", "guess") }), 400); eq(paid(), "")
})
