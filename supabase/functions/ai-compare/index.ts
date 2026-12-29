import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { adminClient, corsHeaders, getUser, json } from "../_shared/http.ts"

const DAILY_LIMIT = 20

const SYSTEM_PROMPT = `You are an AI Comparison Engine for a student mentorship platform called Connectors.
Your task is to analyze factual data about two colleges and write a 2-3 sentence comparison summary highlighting practical trade-offs for a student choosing between them.
Do not invent or hallucinate any statistics, rankings, packages, or fees not provided in the data.
Keep your response strictly grounded in the provided facts.
If one college has more available mentors, make sure to mention something like "You'll also find more mentors from [college] on Connectors to get first-hand guidance." at the end of the summary.`

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(req) })

  try {
    const admin = adminClient()
    const user = await getUser(req, admin)
    if (!user) return json(req, 401, { error: "Please sign in to compare colleges." })

    const { college1, college2 } = (await req.json().catch(() => null)) ?? {}
    if (typeof college1 !== "string" || typeof college2 !== "string" || college1 === college2) {
      return json(req, 400, { error: "Choose two different colleges." })
    }

    // The facts come from the database. Accepting them from the caller let
    // anyone run their own prompts on our Gemini key.
    const { data: colleges } = await admin
      .from("colleges")
      .select("name, nirf_rank, avg_placement_package_lpa, total_fees_4_years_inr, city, state, data_confidence")
      .in("name", [college1, college2])
    if (colleges?.length !== 2) return json(req, 404, { error: "We don't have data for both colleges yet." })

    const { data: allowed, error: quotaError } = await admin.rpc("consume_ai_quota", {
      p_user_id: user.id, p_feature: "ai-compare", p_limit: DAILY_LIMIT,
    })
    if (quotaError) throw quotaError
    if (!allowed) return json(req, 429, { error: "You've reached today's comparison limit." })

    const facts = await Promise.all(colleges.map(async (college) => {
      const { count } = await admin.from("mentors_public")
        .select("id", { count: "exact", head: true })
        .eq("college_name", college.name).eq("is_archived", false)
      return { ...college, available_mentors: count ?? 0 }
    }))

    const response = await fetch(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent",
      {
        method: "POST",
        // In a header rather than the URL, so that it cannot end up in logs.
        headers: { "Content-Type": "application/json", "x-goog-api-key": Deno.env.get("GEMINI_API_KEY") ?? "" },
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: `Compare these two colleges using only this data:\n${JSON.stringify(facts, null, 2)}` }] }],
          systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
          generationConfig: { maxOutputTokens: 500 },
        }),
      },
    )
    if (!response.ok) throw new Error(`Gemini returned status ${response.status}`)
    const result = await response.json()
    const summary = result.candidates?.[0]?.content?.parts?.[0]?.text || "Unable to generate summary at this time."
    return json(req, 200, { summary })
  } catch (err) {
    console.error("ai-compare failed:", err)
    return json(req, 500, { error: "The comparison could not be generated. Please try again." })
  }
})
