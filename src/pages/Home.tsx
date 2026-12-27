import React from "react";
import { ExternalLink, Plus } from "lucide-react";
import PricingSection from "../components/PricingSection";
import { FeaturedMentors } from "../components/FeaturedMentors";
import { LinkedRings } from "../components/LinkedRings";
import { FAQ_DATA } from "../lib/faqData";
import { FREE_MODE } from "../lib/config";

interface HomeProps {
  setActiveTab: (tab: string) => void;
}

const REASONS = [
  {
    title: "Every mentor is checked",
    text: "Our team reviews each application and the proof behind it before a profile goes live.",
    className: "bg-white lg:col-span-5 lg:min-h-[21rem]",
  },
  {
    title: "It's just the two of you",
    text: "Chat first, agree on a time, then meet on a private video call.",
    className: "bg-white lg:col-span-3 lg:mt-28 lg:min-h-[21rem]",
  },
  {
    title: "Try before you commit",
    text: "Many mentors offer a free first session, so you can find out if they're the right fit.",
    className: "bg-black text-white lg:col-span-4 lg:mt-10 lg:min-h-[21rem]",
  },
];

const TOPICS = [
  { title: "Competitive exams", text: "Study plans, mock tests and what to do when a subject won't click.", ask: "How did you split your last three months?" },
  { title: "Colleges and branches", text: "What a campus and a branch are really like, from people studying there.", ask: "Would you choose the same branch again?" },
  { title: "Careers and skills", text: "Internships, first jobs, switching fields and starting something of your own.", ask: "What got you your first interview?" },
];

const PATHS = [
  {
    title: "For students", action: "Find a mentor", tab: "find-mentor",
    steps: [
      { title: "Choose", text: "Pick a mentor by exam, college or skill." },
      { title: "Agree on a time", text: "Send a request and settle the details in chat." },
      { title: "Meet", text: "Talk on a video call, then leave a rating." },
    ],
  },
  {
    title: "For mentors", action: "Become a mentor", tab: "become-mentor",
    steps: [
      { title: "Apply", text: "Tell us about your background and add proof." },
      { title: "Get reviewed", text: "Our team checks it and emails you the result." },
      { title: "Start helping", text: "Accept requests and choose times that suit you." },
    ],
  },
];

// "Is Connectors free?" says everything is free, so it only belongs next to free pricing
const HOME_FAQ = FAQ_DATA.filter((item) => [
  "What is Connectors?",
  ...(FREE_MODE ? ["Is Connectors free?"] : []),
  "Who can become a mentor?",
  "Are mentors verified?",
  "What if a mentor does not attend a session?",
  "Can I report inappropriate behaviour?",
].includes(item.question));

export const Home: React.FC<HomeProps> = ({ setActiveTab }) => (
  <main className="font-display overflow-x-clip">
    {/* Hero */}
    <section className="relative isolate overflow-hidden bg-[radial-gradient(ellipse_at_70%_40%,#3a1458_0%,#1a0b33_45%,#08050f_100%)] text-white">
      <LinkedRings className="absolute inset-0 -z-10 h-full w-full" />
      {/* Darkens the beads behind the headline */}
      <div aria-hidden="true" className="absolute inset-0 -z-10 hidden bg-[linear-gradient(to_top_right,#0b0616_25%,rgba(11,6,22,0.8)_42%,transparent_58%)] lg:block" />
      <div className="mx-auto flex min-h-[calc(100svh-5rem)] max-w-7xl flex-col justify-end px-6 pb-12 pt-[38svh] lg:pb-16 lg:pt-24">
        <h1 className="display-1 max-w-4xl"><span className="block">Find the right mentor.</span> <span className="block">Build the right path.</span></h1>
        <p className="mt-6 max-w-lg text-lg text-white/85 sm:text-xl">
          Talk one to one with people who recently sat your exam, went to your college or started the career you want.
        </p>
        <div className="mt-8 flex flex-col gap-3 sm:flex-row">
          <button onClick={() => setActiveTab("find-mentor")} className="btn-square bg-white text-ink hover:bg-white/85">
            Find a mentor
          </button>
          <button onClick={() => setActiveTab("become-mentor")} className="btn-square bg-black text-white hover:bg-black/60">
            Become a mentor
          </button>
        </div>
      </div>
    </section>

    {/* Why */}
    <section className="bg-paper text-ink">
      <div className="mx-auto max-w-7xl px-6 py-20 lg:py-28">
        <h2 className="display-2 max-w-3xl lg:ml-[16.6%]">Skip the brochure. Ask someone who lived it.</h2>
        <div className="mt-14 grid items-start gap-6 lg:grid-cols-12">
          {REASONS.map((reason) => (
            <div key={reason.title} className={`flex flex-col justify-end p-6 pt-20 sm:p-8 sm:pt-24 ${reason.className}`}>
              <h3 className="text-2xl font-medium leading-tight tracking-[-0.02em]">{reason.title}</h3>
              <p className="mt-3 max-w-sm leading-relaxed opacity-75">{reason.text}</p>
            </div>
          ))}
        </div>
      </div>
    </section>

    {/* Mentors */}
    <section className="bg-black text-white">
      <div className="mx-auto max-w-7xl px-6 py-20 lg:py-28">
        <div className="flex flex-col items-start justify-between gap-8 lg:flex-row lg:items-end">
          <h2 className="display-2 max-w-3xl">Meet people a few steps ahead of you.</h2>
          <button onClick={() => setActiveTab("find-mentor")} className="btn-square shrink-0 bg-white text-ink hover:bg-white/85">
            See all mentors
          </button>
        </div>
        <FeaturedMentors setActiveTab={setActiveTab} />
      </div>
    </section>

    {/* How it works, for each side */}
    <section id="how-it-works" className="bg-white text-ink">
      <div className="mx-auto max-w-7xl px-6 py-20 lg:py-28">
        <h2 className="display-2 max-w-3xl">Three steps, whichever side you're on.</h2>
        <div className="mt-14 space-y-14 lg:space-y-6">
          {PATHS.map((path) => (
            <div key={path.tab} className="grid gap-6 lg:grid-cols-4">
              <div className="flex flex-col items-start justify-between gap-5 lg:py-6">
                <h3 className="text-3xl font-medium tracking-[-0.03em]">{path.title}</h3>
                <button onClick={() => setActiveTab(path.tab)} className="btn-square bg-ink text-white hover:bg-ink/80">
                  {path.action}
                </button>
              </div>
              <ol className="grid gap-3 sm:grid-cols-3 sm:gap-6 lg:col-span-3">
                {path.steps.map((step, i) => (
                  <li key={step.title} className="border border-ink/15 p-6">
                    <span aria-hidden="true" className="block text-5xl font-medium tracking-[-0.05em] tabular-nums sm:text-6xl">{i + 1}</span>
                    <h4 className="mt-6 text-2xl font-medium leading-tight tracking-[-0.02em] sm:mt-10">{step.title}</h4>
                    <p className="mt-2 leading-relaxed text-ink/70">{step.text}</p>
                  </li>
                ))}
              </ol>
            </div>
          ))}
        </div>
      </div>
    </section>

    {/* Topics */}
    <section className="bg-ink text-white">
      <div className="mx-auto max-w-7xl px-6 py-20 lg:py-28">
        <h2 className="display-2 max-w-3xl">Bring the question you can't search for.</h2>
        <dl className="mt-14 border-b border-white/25">
          {TOPICS.map((topic) => (
            <div key={topic.title} className="grid gap-3 border-t border-white/25 py-8 lg:grid-cols-12 lg:gap-6 lg:py-10">
              <dt className="text-2xl font-medium tracking-[-0.02em] lg:col-span-4">{topic.title}</dt>
              <dd className="leading-relaxed text-white/70 lg:col-span-4">{topic.text}</dd>
              <dd className="text-xl leading-snug tracking-[-0.01em] lg:col-span-4">“{topic.ask}”</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>

    <PricingSection setActiveTab={setActiveTab} />

    {/* FAQ */}
    <section className="bg-ink text-white">
      <div className="mx-auto grid max-w-7xl gap-12 px-6 py-20 lg:grid-cols-12 lg:py-28">
        <div className="lg:col-span-4">
          <h2 className="display-2">Good to know before you start.</h2>
          <button onClick={() => setActiveTab("faq")} className="mt-8 text-lg underline underline-offset-4 hover:no-underline">
            View all questions
          </button>
        </div>
        <div className="bg-white px-5 text-ink sm:px-8 lg:col-span-8">
          {HOME_FAQ.map((item) => (
            <details key={item.id} className="group border-b border-ink/15 last:border-b-0">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-6 py-6 text-xl font-medium leading-snug tracking-[-0.02em] sm:text-2xl [&::-webkit-details-marker]:hidden">
                {item.question}
                <Plus size={22} strokeWidth={1.5} aria-hidden="true" className="shrink-0 transition-transform duration-200 group-open:rotate-45 motion-reduce:transition-none" />
              </summary>
              <p className="max-w-2xl pb-7 text-lg leading-relaxed text-ink/75">{item.answer}</p>
            </details>
          ))}
        </div>
      </div>
    </section>

    {/* Closing */}
    <section className="bg-paper text-ink">
      <div className="mx-auto max-w-7xl px-6 py-20 lg:py-28">
        <h2 className="display-2 max-w-4xl">Already been through it? Someone is where you were.</h2>
        <p className="mt-6 max-w-xl text-lg text-ink/75 sm:text-xl">
          Help a junior aiming for the path you took. You choose your topics and when you're available.
        </p>
        <button onClick={() => setActiveTab("become-mentor")} className="btn-square mt-8 bg-ink text-white hover:bg-ink/80">
          Become a mentor
        </button>
        <div className="mt-20 flex flex-col items-start justify-between gap-4 border-t border-ink/20 pt-6 sm:flex-row sm:items-center">
          <p className="text-ink/75">Used Connectors already? Tell us what to fix. It takes two minutes and we read every response.</p>
          <a
            href="https://docs.google.com/forms/d/e/1FAIpQLSdBPsSL8NW7jvUWrzpD9-BSDsOLNjLKucc9Z5fTUDmUbkl6oA/viewform"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex shrink-0 items-center gap-2 font-medium underline underline-offset-4 hover:no-underline"
          >
            Share your feedback <ExternalLink size={16} aria-hidden="true" />
          </a>
        </div>
      </div>
    </section>
  </main>
);
