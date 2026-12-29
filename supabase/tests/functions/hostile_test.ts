// Every function, with bodies nobody should send. None may crash into a success,
// reach a paid service, or show internals.
import { tables, users } from "./supabase.ts"

Deno.env.set("RAZORPAY_KEY_ID", "k"); Deno.env.set("RAZORPAY_KEY_SECRET", "secret-razorpay")
Deno.env.set("RESEND_API_KEY", "secret-resend"); Deno.env.set("GEMINI_API_KEY", "secret-gemini")
Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "secret-service")

const NAMES = ["ai-compare", "create-razorpay-order", "verify-razorpay-payment", "mentor-genie-chat", "send-email"]
const handlers: Record<string, any> = {}
for (const name of NAMES) {
  await import(`../../functions/${name}/index.ts`)
  handlers[name] = (globalThis as any).handler
}
const odd: unknown[] = [null, [], "x", 5, true, {}, { a: 1 }, { __proto__: { admin: true } }, "x".repeat(300000)]
const fields = ["type", "bookingId", "bookingRequestId", "kind", "session_id", "registration_id", "message", "history",
  "college1", "college2", "razorpay_order_id", "razorpay_payment_id", "razorpay_signature", "to", "data", "mentorId", "delay_ms"]
const bodies: unknown[] = [...odd, ...odd.map((v) => Object.fromEntries(fields.map((f) => [f, v]))),
  { kind: "workshop_session", session_id: {}, registration_id: [] }, { type: "session_reminder", bookingId: "B" },
  { type: "mentor_approved", mentorId: "M" }, { razorpay_order_id: "o", razorpay_payment_id: "../orders", razorpay_signature: "0".repeat(64) }]

for (const name of NAMES) {
  for (const token of ["", "anon-key", "student"]) {
    Deno.test(`${name} as ${token || "nobody"}`, async () => {
      let paidCalls = 0
      globalThis.fetch = (() => { paidCalls++; return Promise.resolve(new Response("{}", { status: 500 })) }) as any
      users.student = { id: "s1", email: "student@x.in" }
      tables.booking_requests = [{ id: "B", student_id: "other", mentor_id: "M", status: "time_confirmed", payment_status: "pending", amount_due: 1 }]
      tables.mentors = [{ id: "M", user_id: "m1", full_name: "Asha" }]
      const quiet = console.error; console.error = () => {}
      try {
        for (const body of [...bodies.map((b) => JSON.stringify(b)), "{not json", ""]) {
          const before = paidCalls
          const res: Response = await handlers[name](new Request("http://x", { method: "POST", body, headers: token ? { Authorization: `Bearer ${token}` } : {} }))
          const text = await res.text()
          if (res.ok) throw new Error(`accepted ${body.slice(0, 120)} -> ${text}`)
          if (/secret-|\.ts|TypeError|at async|service_role/i.test(text)) throw new Error(`leaked: ${text}`)
          if (res.status >= 500 && paidCalls === before) throw new Error(`crashed on ${body.slice(0, 120)}`)
          if (text.length > 1000) throw new Error("echoes the input back")
          if (!token && res.status === 200) throw new Error("no sign-in needed")
        }
      } finally { console.error = quiet }
      // "x" is a real question to the assistant, so that one may go through.
      if (name === "mentor-genie-chat" && token === "student") paidCalls -= 1
      if (paidCalls) throw new Error(`${paidCalls} calls to a paid service`)
    })
  }
  Deno.test(`${name} answers other websites with our origin only`, async () => {
    const res: Response = await handlers[name](new Request("http://x", { method: "OPTIONS", headers: { Origin: "https://evil.example" } }))
    if (res.headers.get("access-control-allow-origin") !== "https://connectorsapp.info") throw new Error("open to every site")
  })
}
