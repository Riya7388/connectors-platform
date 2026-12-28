import { tables, users } from "./supabase.ts"

Deno.env.set("RAZORPAY_KEY_ID", "k"); Deno.env.set("RAZORPAY_KEY_SECRET", "s")
let orders: Record<string, any> = {}
globalThis.fetch = ((url: string, init: any = {}) => {
  if (init.method === "POST") {
    const order = { ...JSON.parse(init.body), id: `o${Object.keys(orders).length + 1}`, status: "created" }
    orders[order.id] = order
    return Promise.resolve(Response.json(order))
  }
  const order = orders[url.split("/").pop()!]
  return Promise.resolve(Response.json(order ?? {}, { status: order ? 200 : 400 }))
}) as any
await import("../../functions/create-razorpay-order/index.ts")
const handler = (globalThis as any).handler

function reset() {
  orders = {}
  users.student = { id: "s1", email: "student@x.in" }
  users.stranger = { id: "z1", email: "stranger@x.in" }
  tables.booking_requests = [{ id: "B", student_id: "s1", amount_due: 500, status: "time_confirmed", payment_status: "pending", razorpay_order_id: null }]
  tables.workshop_sessions = [{ id: "W", access_type: "paid_for_all", price_amount: 49900, status: "upcoming" }]
  tables.session_registrations = [{ id: "R", session_id: "W", user_id: "s1", payment_status: "pending", razorpay_order_id: null }]
}
async function call(token: string, body: unknown) {
  const res = await handler(new Request("http://x", { method: "POST", body: JSON.stringify(body), headers: { Authorization: `Bearer ${token}` } }))
  return { status: res.status, ...(await res.json()) }
}
function eq(actual: unknown, expected: unknown) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`got ${JSON.stringify(actual)}, want ${JSON.stringify(expected)}`)
}
const booking = { bookingRequestId: "B" }, workshop = { kind: "workshop_session", session_id: "W", registration_id: "R" }

Deno.test("only the owner gets an order", async () => {
  reset()
  eq((await call("nobody", booking)).status, 401)
  eq((await call("stranger", booking)).status, 403)
  eq((await call("stranger", workshop)).status, 403)
  eq(Object.keys(orders).length, 0)
})
for (const [name, body] of [["booking", booking], ["workshop", workshop]] as const) {
  Deno.test(`${name}: a second attempt pays the same order`, async () => {
    reset()
    eq((await call("student", body)).order_id, "o1")
    orders.o1.status = "attempted"
    eq((await call("student", body)).order_id, "o1")
  })
  Deno.test(`${name}: never charged twice`, async () => {
    reset()
    await call("student", body)
    orders.o1.status = "paid"
    eq((await call("student", body)).status, 409)
    eq(Object.keys(orders).length, 1)
  })
}
Deno.test("no payment for a seat that is gone", async () => {
  reset()
  tables.workshop_sessions[0].full = true
  eq(await call("student", workshop), { status: 400, error: "This session is full." })
  eq(Object.keys(orders).length, 0)
})
Deno.test("no endless payment attempts", async () => {
  reset()
  users.overLimit = true
  eq((await call("student", booking)).status, 429)
  eq((await call("student", workshop)).status, 429)
  delete users.overLimit
  eq(Object.keys(orders).length, 0)
})
Deno.test("a changed price needs a new order", async () => {
  reset()
  await call("student", workshop)
  tables.workshop_sessions[0].price_amount = 100
  const second = await call("student", workshop)
  eq([second.order_id, second.amount], ["o2", 100])
})
Deno.test("no payment for a cancelled workshop", async () => {
  reset()
  tables.workshop_sessions[0].status = "cancelled"
  eq((await call("student", workshop)).status, 400)
})
