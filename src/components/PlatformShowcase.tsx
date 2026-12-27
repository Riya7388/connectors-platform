import React, { useEffect, useRef } from "react";
import stones from "../assets/home/art-stones.webp";
import gate from "../assets/home/art-gate.webp";
import rings from "../assets/home/art-rings.webp";
import steps from "../assets/home/art-steps.webp";
import bloom from "../assets/home/art-bloom.webp";

const ITEMS = [
  { tab: "find-mentor", name: "One-to-one mentoring", kind: "Video call", stat: "Just you two", note: "and a private call", art: stones, letter: "text-[#1f3f8f]",
    text: "Pick someone who has done it, agree on a time in chat and talk it through.", tags: "Exams · Colleges · Careers" },
  { tab: "sessions", name: "Live sessions", kind: "Talks and workshops", stat: "Live", note: "with invited speakers", art: gate, letter: "text-[#2f6b55]",
    text: "Join a talk with other students and bring your own questions.", tags: "Upcoming · Past recordings" },
  { tab: "resources", name: "Resource library", kind: "Recorded videos", stat: "Any time", note: "at your own pace", art: rings, letter: "text-[#6f6a12]",
    text: "Watch earlier sessions and guidance videos when it suits you.", tags: "Recordings · Guidance" },
  { tab: "polls", name: "Polls", kind: "Student votes", stat: "You choose", note: "what comes next", art: steps, letter: "text-[#8d1239]",
    text: "Vote on the next topic, or suggest one you want covered.", tags: "Vote · Suggest a topic" },
  { tab: "become-mentor", name: "Mentor others", kind: "For seniors", stat: "Your hours", note: "and your topics", art: bloom, letter: "text-[#0f1011]",
    text: "Share what you learned with a junior on the path you took.", tags: "Apply · Get reviewed · Start" },
];

/** On wide screens the row stays pinned while the page scroll moves it sideways. Elsewhere it swipes. */
export const PlatformShowcase: React.FC<{ setActiveTab: (tab: string) => void }> = ({ setActiveTab }) => {
  const runwayRef = useRef<HTMLDivElement>(null);
  const pinRef = useRef<HTMLDivElement>(null);
  const clipRef = useRef<HTMLUListElement>(null);
  const barRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const runway = runwayRef.current!;
    const pin = pinRef.current!;
    const clip = clipRef.current!;
    const bar = barRef.current!;
    const wide = window.matchMedia("(min-width: 1024px) and (prefers-reduced-motion: no-preference)");
    let travel = 0;
    let top = 0;

    const showProgress = () => {
      const distance = clip.scrollWidth - clip.clientWidth;
      bar.style.transform = `scaleX(${distance > 0 ? Math.max(0.05, clip.scrollLeft / distance) : 1})`;
    };
    const onScroll = () => {
      if (travel) clip.scrollLeft = Math.min(travel, Math.max(0, top - runway.getBoundingClientRect().top));
    };
    const configure = () => {
      travel = 0;
      runway.style.height = "";
      pin.style.position = "";
      clip.style.overflowX = "";
      // Pinning only works when the whole block fits on screen
      if (wide.matches && pin.offsetHeight <= window.innerHeight - 32) {
        travel = clip.scrollWidth - clip.clientWidth;
        top = Math.max(16, (window.innerHeight - pin.offsetHeight) / 2);
        runway.style.height = `${pin.offsetHeight + travel}px`;
        pin.style.position = "sticky";
        pin.style.top = `${top}px`;
        clip.style.overflowX = "hidden";
        onScroll();
      }
      showProgress();
    };
    // Tabbing to a card that is off to the side brings it into view
    const onFocus = (e: FocusEvent) => {
      const card = (e.target as HTMLElement).closest("li");
      if (!travel || !card || !(e.target as HTMLElement).matches(":focus-visible")) return;
      const start = runway.getBoundingClientRect().top + window.scrollY - top;
      window.scrollTo({ top: start + Math.min(travel, card.offsetLeft - clip.offsetLeft), behavior: "instant" });
    };

    configure();
    document.fonts.ready.then(configure);
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", configure);
    wide.addEventListener("change", configure);
    clip.addEventListener("scroll", showProgress, { passive: true });
    clip.addEventListener("focusin", onFocus);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", configure);
      wide.removeEventListener("change", configure);
      clip.removeEventListener("scroll", showProgress);
      clip.removeEventListener("focusin", onFocus);
    };
  }, []);

  return (
    <section className="band bg-black text-white">
      <div ref={runwayRef}>
        <div ref={pinRef}>
          <p className="label">On Connectors</p>
          <h2 className="display-2 mt-5">Built around real conversations.</h2>
          <p className="mt-5 max-w-2xl text-lg leading-snug lg:text-xl">Talk to one person, listen to many, or pass on what you know.</p>
          <div aria-hidden="true" className="mt-6 h-0.5 overflow-hidden">
            <div ref={barRef} className="h-full origin-left bg-white" />
          </div>
          <ul ref={clipRef} className="relative mt-6 flex snap-x snap-mandatory gap-4 overflow-x-auto [scrollbar-width:none] lg:snap-none lg:gap-8 [&::-webkit-scrollbar]:hidden">
            {ITEMS.map((item) => (
              <li key={item.tab} className="w-[84%] shrink-0 snap-start sm:w-[60%] lg:w-[min(47.5rem,62%)]">
                <button onClick={() => setActiveTab(item.tab)} className="group flex h-full w-full flex-col gap-4 text-left focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-ink">
                  <span className="relative block h-56 w-full overflow-hidden lg:h-[min(22.5rem,36vh)]">
                    <img src={item.art} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover transition-transform duration-700 ease-out group-hover:scale-[1.03] motion-reduce:transition-none" />
                    <span aria-hidden="true" className={`absolute bottom-4 left-6 text-[9rem] font-black leading-[0.74] lg:text-[13rem] ${item.letter}`}>{item.name.charAt(0)}</span>
                  </span>
                  <span className="flex w-full flex-1 flex-col gap-5 bg-white p-5 text-ink lg:p-6">
                    <span className="flex flex-col justify-between gap-4 sm:flex-row">
                      <span>
                        <span className="block text-2xl font-medium tracking-[-0.02em]">{item.name}</span>
                        <span className="label mt-2 block text-ink/70">{item.kind}</span>
                      </span>
                      <span className="sm:text-right">
                        <span className="block text-2xl font-semibold tracking-[-0.03em]">{item.stat}</span>
                        <span className="block text-sm text-ink/70">{item.note}</span>
                      </span>
                    </span>
                    <span className="max-w-md text-lg leading-snug text-ink/70">{item.text}</span>
                    <span className="label mt-auto block text-ink/70">{item.tags}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
};
