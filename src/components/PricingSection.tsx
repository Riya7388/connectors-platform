import type { FC } from "react";
import { FREE_MODE } from "../lib/config";

const TIERS = [
  {
    name: "Budget-friendly", price: "₹0 – ₹200", summary: "Perfect for getting started",
    points: ["Quick doubt-clearing sessions", "Guidance from junior mentors", "Great for first-time users"],
  },
  {
    name: "Most popular", price: "₹200 – ₹500", summary: "In-depth guidance from experienced seniors",
    points: ["Detailed exam strategy sessions", "Access to top-rated mentors", "Available across all exam categories"],
  },
  {
    name: "Premium", price: "₹500 – ₹1000", summary: "Extended sessions with top experts",
    points: ["Longer, in-depth sessions", "Highly experienced professionals", "Priority scheduling with top mentors"],
  },
];

const PricingSection: FC<{ setActiveTab: (tab: string) => void }> = ({ setActiveTab }) => (
  <section className="bg-paper text-ink">
    <div className="mx-auto max-w-7xl px-6 py-20 lg:py-28">
      <h2 className="display-2 max-w-3xl">
        {FREE_MODE ? "Completely free for students." : "Pay for the session, nothing else."}
      </h2>
      <p className="mt-6 max-w-2xl text-lg text-ink/75 sm:text-xl">
        {FREE_MODE
          ? "No subscriptions, no hidden fees and no payments."
          : "No subscriptions and no hidden fees. Each mentor sets a price, and many offer a free first session."}
      </p>

      <div className="mt-14 grid border-t border-ink/20 lg:grid-cols-3">
        {TIERS.map((tier, i) => (
          <div key={tier.name} className={`flex flex-col border-b border-ink/20 py-8 lg:border-b-0 lg:py-10 ${i ? "lg:border-l lg:pl-8" : ""} lg:pr-8`}>
            <h3 className="text-xl font-medium tracking-[-0.02em]">{tier.name}</h3>
            <p className="mt-6 text-4xl font-medium tracking-[-0.04em] tabular-nums">
              {FREE_MODE ? (
                <>Free <s className="ml-2 text-xl tracking-normal text-ink/60">{tier.price}</s></>
              ) : tier.price}
            </p>
            <p className="mt-1 text-ink/70">{FREE_MODE ? "for every session" : "per session"}</p>
            <p className="mt-6 text-lg">{tier.summary}</p>
            <ul className="mt-3 space-y-1.5 text-ink/75">
              {tier.points.map((point) => <li key={point}>{point}</li>)}
            </ul>
          </div>
        ))}
      </div>
      <button onClick={() => setActiveTab("find-mentor")} className="btn-square mt-10 bg-ink text-white hover:bg-ink/80">
        Compare mentors
      </button>
    </div>
  </section>
);

export default PricingSection;
