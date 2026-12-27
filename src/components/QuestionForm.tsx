import React, { useState } from "react";
import { SUPPORT_EMAIL } from "../lib/legal";

const ROLES = ["Student", "Parent", "Mentor", "School or college"];
const SUBJECTS = ["Choosing a mentor", "Exam preparation", "Colleges and branches", "Careers and skills", "Becoming a mentor", "Something else"];

const Select: React.FC<{ name: string; label: string; options: string[]; icon: React.ReactNode }> = ({ name, label, options, icon }) => (
  <label className="block text-sm font-medium">
    {label}
    <span className="relative mt-2 block">
      <select name={name} className="field appearance-none pr-10 font-normal">
        {options.map((option) => <option key={option}>{option}</option>)}
      </select>
      <span className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2">{icon}</span>
    </span>
  </label>
);

/** Turns the answers into an email in the visitor's own mail app; nothing is stored. */
export const QuestionForm: React.FC<{ className?: string; icon: React.ReactNode }> = ({ className = "", icon }) => {
  const [draft, setDraft] = useState("");

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const read = (key: string) => String(data.get(key) || "").trim();
    const subject = encodeURIComponent(`Connectors: ${read("subject")}`);
    const body = encodeURIComponent([
      read("message"), "", `Name: ${read("name")}`, `I am a: ${read("role")}`, read("goal") && `Exam, college or career: ${read("goal")}`,
    ].filter((line) => typeof line === "string").join("\n").trim());
    setDraft(`https://mail.google.com/mail/?view=cm&to=${encodeURIComponent(SUPPORT_EMAIL)}&su=${subject}&body=${body}`);
    window.location.href = `mailto:${SUPPORT_EMAIL}?subject=${subject}&body=${body}`;
  };

  return (
    <form onSubmit={handleSubmit} className={`grid content-start gap-5 sm:grid-cols-2 ${className}`}>
      <label className="block text-sm font-medium">
        Name *
        <input name="name" required maxLength={80} autoComplete="name" placeholder="Your name" className="field mt-2 font-normal" />
      </label>
      <Select name="role" label="I am a" options={ROLES} icon={icon} />
      <Select name="subject" label="It's about" options={SUBJECTS} icon={icon} />
      <label className="block text-sm font-medium">
        Exam, college or career
        <input name="goal" maxLength={120} placeholder="For example, JEE 2027" className="field mt-2 font-normal" />
      </label>
      <label className="block text-sm font-medium sm:col-span-2">
        Your question *
        <textarea name="message" required maxLength={1500} rows={5} placeholder="Where are you now, and what are you stuck on?" className="field mt-2 resize-y font-normal" />
      </label>
      <div className="sm:col-span-2">
        <button type="submit" className="btn-square w-full bg-ink text-white hover:bg-ink/80 sm:w-auto sm:min-w-72">Write the email</button>
        <p className="mt-4 text-ink/75" role="status">
          {draft ? (
            <>Your email app should have opened. If it didn't, <a href={draft} target="_blank" rel="noopener noreferrer" className="font-medium underline underline-offset-4">open it in Gmail</a>.</>
          ) : "This opens your email app with the message filled in, ready to send."}
        </p>
      </div>
    </form>
  );
};
