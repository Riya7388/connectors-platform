import React, { useState } from "react";
import { Plus, X } from "lucide-react";
import { supabase } from "../supabase";
import { scheduleProblem, todayIST } from "../lib/schedule";
import { safeHttpsUrl } from "../lib/links";

export type ProposalKind = "session" | "video" | "poll";
export const KIND_LABEL: Record<ProposalKind, string> = { session: "Group session", video: "Video", poll: "Poll" };

interface ProposalFormProps {
  kind: ProposalKind;
  /** The answers of an earlier proposal, to change and send again. */
  initial?: Record<string, any>;
  onSent: () => void;
  onCancel: () => void;
}

/** Sends a session, video or poll to the admins. Nothing here is public until one of them approves it. */
export const ProposalForm: React.FC<ProposalFormProps> = ({ kind, initial = {}, onSent, onCancel }) => {
  const [form, setForm] = useState<Record<string, any>>(() => ({
    title: "", description: "", url: "", session_date: "", start_time: "18:00", duration_minutes: "60", capacity: "", meet_link: "", question: "", subtitle: "",
    ...Object.fromEntries(Object.entries(initial).filter(([, value]) => value !== null)),
  }));
  const [options, setOptions] = useState<string[]>(Array.isArray(initial.options) ? initial.options : ["", ""]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const bind = (key: string) => ({
    value: String(form[key] ?? ""),
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setForm({ ...form, [key]: e.target.value }),
    className: "input-soft mt-1 w-full",
  });

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    const pick = (...keys: string[]) => Object.fromEntries(keys.map((key) => [key, String(form[key] ?? "").trim() || null]));
    const details = kind === "video" ? pick("title", "url", "description")
      : kind === "poll" ? { ...pick("question", "subtitle"), options: options.map((o) => o.trim()).filter(Boolean) }
      : pick("title", "description", "session_date", "start_time", "duration_minutes", "capacity", "meet_link");
    const link = form.url || form.meet_link;
    const problem = kind === "session" ? scheduleProblem(form.session_date, form.start_time) : null;
    if (problem) return setError(problem);
    if (link && !safeHttpsUrl(link)) return setError("Paste the full link, starting with https://");

    setSaving(true);
    setError("");
    const { error } = await supabase.rpc("submit_for_approval", { p_kind: kind, p_details: details });
    setSaving(false);
    if (error) return setError(error.message);
    onSent();
  };

  return (
    <form onSubmit={send} aria-label={`Propose: ${KIND_LABEL[kind]}`} className="grid gap-4 text-sm text-muted sm:grid-cols-2">
      {kind === "poll" ? (
        <>
          <label className="sm:col-span-2">Question<input required maxLength={300} {...bind("question")} /></label>
          <label className="sm:col-span-2">Explanation (optional)<input maxLength={300} {...bind("subtitle")} /></label>
          <fieldset className="space-y-2 sm:col-span-2">
            <legend className="mb-1">Answers</legend>
            {options.map((option, i) => (
              <div key={i} className="flex gap-2">
                <input required={i < 2} maxLength={120} aria-label={`Answer ${i + 1}`} value={option} className="input-soft w-full"
                  onChange={(e) => setOptions(options.map((o, n) => (n === i ? e.target.value : o)))} />
                {options.length > 2 && (
                  <button type="button" aria-label={`Remove answer ${i + 1}`} onClick={() => setOptions(options.filter((_, n) => n !== i))} className="px-2 text-muted hover:text-fg"><X size={16} /></button>
                )}
              </div>
            ))}
            {options.length < 8 && (
              <button type="button" onClick={() => setOptions([...options, ""])} className="flex items-center gap-1.5 font-semibold text-fg hover:underline"><Plus size={14} /> Add an answer</button>
            )}
          </fieldset>
        </>
      ) : (
        <>
          <label className="sm:col-span-2">Title<input required maxLength={200} {...bind("title")} /></label>
          {kind === "video" && (
            <label className="sm:col-span-2">Video link<input required type="url" maxLength={500} placeholder="https://www.youtube.com/watch?v=..." {...bind("url")} /></label>
          )}
          <label className="sm:col-span-2">{kind === "video" ? "Description (optional)" : "What will students learn?"}
            <textarea required={kind === "session"} rows={3} maxLength={kind === "video" ? 1000 : 2000} {...bind("description")} />
          </label>
          {kind === "session" && (
            <>
              <label>Date<input required type="date" min={todayIST()} {...bind("session_date")} /></label>
              <label>Start time (IST)<input required type="time" {...bind("start_time")} /></label>
              <label>Length
                <select {...bind("duration_minutes")}><option value="60">60 minutes</option><option value="90">90 minutes</option></select>
              </label>
              <label>Seats (optional)<input type="number" min={1} max={1000} placeholder="No limit" {...bind("capacity")} /></label>
              <label className="sm:col-span-2">Meeting link (optional)<input type="url" maxLength={500} placeholder="https://meet.google.com/..." {...bind("meet_link")} /></label>
            </>
          )}
        </>
      )}
      {error && <p role="alert" className="rounded-xl border border-red-500/20 bg-red-500/10 p-3 text-red-400 sm:col-span-2">{error}</p>}
      <div className="flex flex-wrap items-center justify-between gap-3 sm:col-span-2">
        <p>{kind === "session" ? "Sessions are free for students. " : ""}An admin checks it before anyone else can see it.</p>
        <div className="flex gap-2">
          <button type="button" onClick={onCancel} className="px-4 py-2 font-bold text-muted">Cancel</button>
          <button type="submit" disabled={saving} className="rounded-xl bg-fg px-5 py-2 font-bold text-on-fg disabled:opacity-50">{saving ? "Sending..." : "Send for approval"}</button>
        </div>
      </div>
    </form>
  );
};
