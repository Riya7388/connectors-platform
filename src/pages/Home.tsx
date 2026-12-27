import React, { useEffect, useState } from "react";
import { ArrowUpRight, ChevronDown, Minus, Plus } from "lucide-react";
import Lenis from "lenis";
import { FeaturedMentors } from "../components/FeaturedMentors";
import { Footer } from "../components/Footer";
import { MotionTile } from "../components/MotionTile";
import { OpeningReveal } from "../components/OpeningReveal";
import { PlatformShowcase } from "../components/PlatformShowcase";
import PricingSection from "../components/PricingSection";
import { QuestionForm } from "../components/QuestionForm";
import { FAQ_DATA } from "../lib/faqData";
import { FREE_MODE } from "../lib/config";
import brainBeads from "../assets/home/brain.bin?url";
import brainStill from "../assets/home/brain.webp";
import brainStillTall from "../assets/home/brain-tall.webp";
import waterVideo from "../assets/home/water.mp4";
import waterPoster from "../assets/home/water.webp";
import stoneVideo from "../assets/home/stone.mp4";
import stonePoster from "../assets/home/stone.webp";
import figureGlass from "../assets/home/figure-glass.webp";
import figureSequence from "../assets/home/figure-sequence.webp";
import figureLight from "../assets/home/figure-light.webp";
import figureSeated from "../assets/home/figure-seated.webp";

interface HomeProps {
  setActiveTab: (tab: string) => void;
}

const FIELDS = ["JEE", "NEET", "CUET", "CAT", "UPSC", "CLAT", "CA"];

const REASONS = [
  {
    title: "Every mentor is checked",
    text: "Our team reads each application and the proof behind it before a profile goes live.",
    className: "bg-white lg:col-span-5 lg:min-h-[17.5rem]",
  },
  {
    title: "It's just the two of you",
    text: "Chat first, agree on a time, then meet on a private video call.",
    className: "bg-white lg:col-span-3 lg:mt-[7.5rem]",
  },
  {
    title: "Try before you commit",
    text: "Many mentors offer a free first session, so you can find out if they're the right fit.",
    className: "bg-black text-white lg:col-span-4 lg:mt-10 lg:min-h-[17.5rem]",
  },
];

const PATHS = {
  student: {
    label: "I'm a student", action: "Find a mentor", tab: "find-mentor",
    steps: [
      { where: "Mentors", title: "Choose", text: "Look through mentors and pick someone who has done what you're aiming for.", tags: "Exam · College · Skill" },
      { where: "Chat", title: "Agree on a time", text: "Send a request, say what you need and settle on a time that works for both of you.", tags: "Request · Message · Confirm" },
      { where: "Video call", title: "Meet", text: "Join from your dashboard and ask the things you couldn't find anywhere else.", tags: "One to one · Private" },
      { where: "Dashboard", title: "Leave a rating", text: "Tell us how it went. Your rating helps the next student choose.", tags: "Confirm · Rate" },
    ],
  },
  mentor: {
    label: "I'm a mentor", action: "Apply as a mentor", tab: "become-mentor",
    steps: [
      { where: "Form", title: "Apply", text: "Tell us about your background and add proof of what you've done.", tags: "Profile · Documents" },
      { where: "Email", title: "Get reviewed", text: "Our team checks your application and emails you the result.", tags: "Check · Decision" },
      { where: "Dashboard", title: "Accept requests", text: "See who is asking and why, then take the ones you can help with.", tags: "Your topics · Your hours" },
      { where: "Video call", title: "Start helping", text: "Meet the student, share what worked for you and build your rating.", tags: "One to one · Rated" },
    ],
  },
};

const TOPICS = [
  { title: "Competitive exams", text: "Study plans, mock tests and what to do when a subject won't click.", covers: "Preparation · Mock tests · Revision", ask: "How did you split your last three months?" },
  { title: "Colleges and branches", text: "What a campus and a branch are really like, from people studying there.", covers: "Campus life · Branches · Admissions", ask: "Would you choose the same branch again?" },
  { title: "Careers and skills", text: "Internships, first jobs, switching fields and starting something of your own.", covers: "Internships · First job · Startups", ask: "What got you your first interview?" },
];

const PRINCIPLES = [
  { quote: "A profile goes live only after a person on our team has read the proof behind it.", title: "Checked by people", about: "How mentors join" },
  { quote: "You talk to your mentor in chat before you meet, so the call starts with your question.", title: "No cold calls", about: "How sessions begin" },
  { quote: "If something feels wrong, report it. We can restrict or remove an account.", title: "Safe to speak up", about: "How we look after you" },
];

// "Is Connectors free?" says everything is free, so it only belongs next to free pricing
const HOME_FAQ = FAQ_DATA.filter((item) => FREE_MODE || item.question !== "Is Connectors free?");

export const Home: React.FC<HomeProps> = ({ setActiveTab }) => {
  const [side, setSide] = useState<keyof typeof PATHS>("student");
  const path = PATHS[side];

  // Softens mouse-wheel scrolling so the opening zoom glides. Touch and trackpads keep their own feel.
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const lenis = new Lenis({ duration: 1.2, autoRaf: true, allowNestedScroll: true });
    return () => lenis.destroy();
  }, []);

  return (
    <main className="relative -mt-[69px] overflow-x-clip bg-white">
      <OpeningReveal word="connectors" question="Foggy about what's next?" beads={brainBeads} still={brainStill} stillTall={brainStillTall} />
      {/* Room to scroll while the fog clears */}
      <div className="h-lvh motion-reduce:hidden" />

      <div className="relative z-10 mx-auto flex w-[95%] max-w-[1920px] flex-col gap-4 motion-reduce:-mt-[100lvh] lg:gap-8">
        <section className="flex min-h-svh flex-col justify-end pb-8 pt-28 text-white lg:pb-10">
          <h1 className="display-1 max-w-5xl [text-shadow:0_2px_28px_rgba(0,12,32,0.55)]"><span className="block">Find the right mentor.</span> <span className="block">Build the right path.</span></h1>
          <div className="mt-6 flex flex-wrap gap-3">
            <button onClick={() => setActiveTab("find-mentor")} className="btn-square bg-ink text-white hover:bg-black">Find a mentor</button>
            <button onClick={() => setActiveTab("become-mentor")} className="btn-square bg-white text-ink hover:bg-paper">Become a mentor</button>
          </div>
        </section>

        <section className="flex flex-col gap-5 bg-white px-4 py-7 text-ink sm:px-8 lg:flex-row lg:items-center lg:justify-between lg:py-8">
          <p className="label">Mentors for the path you're on</p>
          <ul className="flex flex-wrap gap-x-7 gap-y-2 text-xl font-extrabold tracking-[-0.03em] text-ink/70">
            {FIELDS.map((field) => <li key={field}>{field}</li>)}
          </ul>
        </section>

        {/* Why */}
        <section className="band bg-paper text-ink">
          <div className="grid gap-6 lg:grid-cols-12">
            <p className="label lg:col-span-2">Why Connectors</p>
            <h2 className="display-2 lg:col-span-9">Skip the brochure. Ask someone who lived it.</h2>
          </div>
          <div className="mt-10 grid items-start gap-4 lg:mt-16 lg:grid-cols-12 lg:gap-6">
            {REASONS.map((reason, i) => (
              <div key={reason.title} className={`p-6 ${reason.className}`}>
                <div className="flex items-start justify-between">
                  <span className="text-[2.75rem] font-medium leading-none tracking-[-0.05em] tabular-nums">0{i + 1}</span>
                  <ArrowUpRight size={20} strokeWidth={1.5} aria-hidden="true" />
                </div>
                <h3 className="mt-12 text-2xl font-medium leading-tight tracking-[-0.02em]">{reason.title}</h3>
                <p className="mt-3 max-w-sm leading-relaxed opacity-75">{reason.text}</p>
              </div>
            ))}
            <img src={figureGlass} alt="" loading="lazy" className="h-60 w-full object-cover lg:col-span-7 lg:h-[22.5rem]" />
            <MotionTile video={waterVideo} poster={waterPoster} className="h-60 lg:col-span-5 lg:h-[22.5rem]" />
          </div>
        </section>

        <PlatformShowcase setActiveTab={setActiveTab} />

        <FeaturedMentors setActiveTab={setActiveTab} />

        {/* How it works */}
        <section id="how-it-works" className="band bg-white text-ink">
          <p className="label">How it works</p>
          <h2 className="display-2 mt-5 max-w-4xl">Four steps, whichever side you're on.</h2>
          <div role="group" aria-label="Show the steps for" className="mt-8 inline-flex border border-ink">
            {(Object.keys(PATHS) as (keyof typeof PATHS)[]).map((key) => (
              <button key={key} aria-pressed={side === key} onClick={() => setSide(key)} className={`btn-square ${side === key ? "bg-ink text-white" : "bg-white text-ink hover:bg-paper"}`}>
                {PATHS[key].label}
              </button>
            ))}
          </div>
          <div className="mt-10 grid gap-4 md:grid-cols-2 lg:mt-14 lg:grid-cols-3 lg:gap-6">
            <img src={figureSequence} alt="" loading="lazy" className="h-60 w-full object-cover md:h-full md:min-h-[21rem]" />
            <ol className="contents">
              {path.steps.map((step, i) => (
                <li key={step.title} className="flex flex-col border border-[#e8e8e8] p-6 lg:min-h-[21rem]">
                  <div className="flex items-start justify-between">
                    <span aria-hidden="true" className="text-[2.75rem] font-medium leading-none tracking-[-0.05em] tabular-nums">0{i + 1}</span>
                    <span className="label">{step.where}</span>
                  </div>
                  <h3 className="mt-8 text-2xl font-medium leading-tight tracking-[-0.02em]">{step.title}</h3>
                  <p className="mb-8 mt-3 leading-relaxed text-ink/70">{step.text}</p>
                  <p className="label mt-auto text-ink/70">{step.tags}</p>
                </li>
              ))}
            </ol>
            <div className="flex items-end">
              <button onClick={() => setActiveTab(path.tab)} className="btn-square bg-ink text-white hover:bg-ink/80">{path.action}</button>
            </div>
          </div>
        </section>

        {/* Topics */}
        <section className="band bg-ink text-white">
          <p className="label">What to ask</p>
          <h2 className="display-2 mt-5 max-w-4xl">Bring the question you can't search for.</h2>
          <p className="mt-5 max-w-2xl text-lg leading-snug lg:text-xl">Pick one thing for a session, or start wide and let your mentor narrow it down.</p>
          <ul className="group/rows mt-12 max-w-5xl border-b border-white/60 lg:mt-16">
            {TOPICS.map((topic, i) => (
              <li key={topic.title} className="grid gap-x-10 gap-y-4 border-t border-white/60 py-8 transition-opacity duration-300 lg:grid-cols-[4rem_1fr_1fr] [@media(hover:hover)]:opacity-60 [@media(hover:hover)]:hover:opacity-100">
                <span aria-hidden="true" className="label pt-2">0{i + 1}</span>
                <div>
                  <h3 className="text-2xl font-medium tracking-[-0.02em]">{topic.title}</h3>
                  <p className="mt-3 leading-relaxed">{topic.text}</p>
                </div>
                <div className="leading-relaxed">
                  <p>{topic.covers}</p>
                  <p className="mt-3">“{topic.ask}”</p>
                </div>
              </li>
            ))}
          </ul>
          <img src={figureLight} alt="" loading="lazy" className="mt-12 h-64 w-full object-cover lg:mt-16 lg:h-[26rem]" />
        </section>

        <PricingSection setActiveTab={setActiveTab} />

        {/* Principles */}
        <section className="band bg-paper text-ink">
          <div className="grid items-start gap-6 lg:grid-cols-12">
            <div className="lg:sticky lg:top-24 lg:col-span-4">
              <p className="label">How we work</p>
              <h2 className="display-2 mt-5">Good advice starts with trust.</h2>
              <p className="mt-5 max-w-sm text-lg leading-snug lg:text-xl">Three things we hold to, for students and mentors alike.</p>
            </div>
            <MotionTile video={stoneVideo} poster={stonePoster} className="h-72 lg:sticky lg:top-24 lg:col-span-3 lg:h-[26rem]" />
            <ul className="grid gap-4 lg:col-span-5 lg:gap-6">
              {PRINCIPLES.map((item) => (
                <li key={item.title} className="border border-[#e8e8e8] bg-white p-7">
                  <p className="label">Our promise</p>
                  <p className="mt-10 text-2xl font-medium leading-tight tracking-[-0.02em]">{item.quote}</p>
                  <p className="mt-10 text-sm font-medium">{item.title}</p>
                  <p className="mt-1 text-sm text-ink/70">{item.about}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* FAQ */}
        <section id="faq" className="band relative bg-ink text-white">
          <div className="grid gap-12 lg:grid-cols-12 lg:gap-6">
            <div className="flex flex-col lg:col-span-4">
              <p className="label">Questions, answered</p>
              <h2 className="display-2 mt-5">Good to know before you start.</h2>
              <p className="mt-5 max-w-sm text-lg leading-snug lg:text-xl">Something else on your mind? Send it to us below.</p>
              <span aria-hidden="true" className="mt-auto hidden pt-16 text-[12rem] font-medium leading-[0.8] tracking-[-0.06em] text-white/30 lg:block">0{HOME_FAQ.length}</span>
            </div>
            <div className="self-start bg-white p-2 text-ink sm:p-4 lg:col-span-8">
              {HOME_FAQ.map((item) => (
                <details key={item.id} className="group border-t border-[#e8e8e8] first:border-t-0">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-6 px-4 py-6 text-xl font-medium leading-snug tracking-[-0.02em] transition-colors hover:bg-black hover:text-white sm:text-2xl [&::-webkit-details-marker]:hidden">
                    {item.question}
                    <Plus size={20} strokeWidth={1.5} aria-hidden="true" className="shrink-0 group-open:hidden" />
                    <Minus size={20} strokeWidth={1.5} aria-hidden="true" className="hidden shrink-0 group-open:block" />
                  </summary>
                  <p className="max-w-2xl px-4 pb-7 pt-1 leading-relaxed text-ink/75">{item.answer}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        {/* Question */}
        <section className="band bg-paper text-ink">
          <div className="grid gap-10 lg:grid-cols-12 lg:gap-6">
            <div className="lg:col-span-4">
              <img src={figureSeated} alt="" loading="lazy" className="h-60 w-full object-cover lg:h-[18.75rem]" />
              <p className="label mt-6">Ask us</p>
              <h2 className="display-2 mt-5">Not sure who to talk to?</h2>
              <p className="mt-5 max-w-sm text-lg leading-snug lg:text-xl">Tell us where you are and where you want to get to. We'll read it and write back.</p>
            </div>
            <QuestionForm className="lg:col-span-8 lg:p-8" icon={<ChevronDown size={18} strokeWidth={1.5} aria-hidden="true" />} />
          </div>
        </section>

        <Footer setActiveTab={setActiveTab} callToAction />
      </div>
    </main>
  );
};
