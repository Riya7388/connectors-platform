import React, { useEffect, useRef, useState } from "react";
import { createBrainScene, type BrainScene } from "../lib/brainScene";

interface OpeningRevealProps {
  word: string;
  /** Shown over the fog, before the picture clears */
  question: string;
  /** The beads that make up the brain */
  beads: string;
  /** Still pictures for reduced motion and browsers that can't draw the scene */
  still: string;
  stillTall: string;
}

const END_SCALE = 100;
const FONT = '900 100px Switzer, "Helvetica Neue", Arial, sans-serif';

const AROUND = [[1, 0], [-1, 0], [0, 1], [0, -1], [0.7, 0.7], [-0.7, 0.7], [0.7, -0.7], [-0.7, -0.7]];

const between = (value: number, from: number, to: number) => Math.min(1, Math.max(0, (value - from) / (to - from)));
const ease = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2);

/** Draws the word, and finds the thickest letter stroke near the middle to zoom into. */
function drawWord(word: string, width: number, height: number) {
  // Large enough to keep its edges while zoomed, small enough for any phone
  const ratio = Math.min(3072 / Math.max(width, height), Math.max(window.devicePixelRatio || 1, 2048 / width));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.font = FONT;
  const letters = [...word];
  const spacing = -4;
  const measure = letters.reduce((sum, l) => sum + ctx.measureText(l).width + spacing, -spacing);
  const size = (100 * canvas.width * 0.84) / measure;
  ctx.font = FONT.replace("100px", `${size}px`);
  ctx.textBaseline = "alphabetic";
  let x = (canvas.width - (measure * size) / 100) / 2;
  const baseline = canvas.height / 2 + size * 0.27;
  for (const letter of letters) {
    ctx.fillText(letter, x, baseline);
    x += ctx.measureText(letter).width + (spacing * size) / 100;
  }

  // How far a point sits from the nearest edge, looking in eight directions
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const solid = (px: number, py: number) => data[(Math.round(py) * canvas.width + Math.round(px)) * 4 + 3] > 200;
  const step = Math.max(1, size / 80);
  let best = { x: canvas.width / 2, y: canvas.height / 2, room: 0 };
  for (let py = baseline - size * 0.5; py < baseline; py += step * 2) {
    for (let px = canvas.width * 0.3; px < canvas.width * 0.7; px += step) {
      let room = 0;
      while (AROUND.every(([dx, dy]) => solid(px + dx * room, py + dy * room))) room += step;
      if (room > best.room) best = { x: px, y: py, room };
    }
  }
  return { url: canvas.toDataURL(), anchorX: best.x / canvas.width, anchorY: best.y / canvas.height };
}

/**
 * The opening screen: a white page with the name cut out of it. Scrolling zooms through a letter
 * into thick fog. Scrolling on clears the fog until the brain behind it is sharp, and it stays as
 * the backdrop of the page. The page needs one screen of empty space after this for the clearing.
 */
export const OpeningReveal: React.FC<OpeningRevealProps> = ({ word, question, beads, still: stillImage, stillTall }) => {
  const rootRef = useRef<HTMLDivElement>(null);
  const layerRef = useRef<HTMLDivElement>(null);
  const questionRef = useRef<HTMLParagraphElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sceneRef = useRef<BrainScene | null>(null);
  const [live, setLive] = useState(() => !window.matchMedia("(prefers-reduced-motion: reduce)").matches);

  // The name, zoomed by scroll
  useEffect(() => {
    const root = rootRef.current!;
    const layer = layerRef.current!;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)");
    let mask: ReturnType<typeof drawWord> | null = null;
    let frame = 0;
    let gone = false;

    const update = () => {
      frame = 0;
      const screens = window.scrollY / window.innerHeight;
      sceneRef.current?.setClarity(between(screens, 0.6, 1.75));
      sceneRef.current?.setCovered(screens > 2.6);
      const asking = still.matches ? 0 : between(screens, 0.42, 0.62) * (1 - between(screens, 0.95, 1.2));
      questionRef.current!.style.opacity = String(asking);
      questionRef.current!.style.filter = asking < 1 ? `blur(${(1 - asking) * 14}px)` : "none";
      if (!mask) return;
      // Small screens need the name at full width to read well
      const startScale = root.clientWidth < 640 ? 1.04 : 0.8;
      const progress = between(screens, 0, 1);
      const scale = startScale + (END_SCALE - startScale) * ease(progress);
      if (still.matches || progress > 0.995) {
        layer.style.maskImage = "none";
        return;
      }
      const w = root.clientWidth;
      const h = root.clientHeight;
      // The letter drifts to the middle of the screen as it grows
      const drift = Math.min(1, ease(progress) * 12);
      const place = (anchor: number) => 0.5 + (anchor - 0.5) * startScale * (1 - drift) - anchor * scale;
      const x = w * place(mask.anchorX);
      const y = h * place(mask.anchorY);
      layer.style.maskImage = `url("${mask.url}")`;
      layer.style.maskSize = `${w * scale}px ${h * scale}px`;
      layer.style.maskPosition = `${x}px ${y}px`;
    };
    const schedule = () => { frame ||= requestAnimationFrame(update); };
    const redraw = async () => {
      await document.fonts.load(FONT, word).catch(() => undefined);
      if (gone) return;
      mask = drawWord(word, root.clientWidth, root.clientHeight);
      layer.style.visibility = "visible";
      update();
    };

    let timer = 0;
    const observer = new ResizeObserver(() => {
      window.clearTimeout(timer);
      timer = window.setTimeout(redraw, mask ? 150 : 0);
    });
    observer.observe(root);
    window.addEventListener("scroll", schedule, { passive: true });
    still.addEventListener("change", schedule);
    return () => {
      gone = true;
      window.clearTimeout(timer);
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("scroll", schedule);
      still.removeEventListener("change", schedule);
    };
  }, [word]);

  // The picture
  useEffect(() => {
    const still = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = () => setLive(!still.matches);
    still.addEventListener("change", onChange);
    return () => still.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    if (!live) return;
    const scene = createBrainScene(canvasRef.current!, beads, () => setLive(false));
    if (!scene) {
      setLive(false);
      return;
    }
    sceneRef.current = scene;
    window.dispatchEvent(new Event("scroll"));
    return () => {
      sceneRef.current = null;
      scene.destroy();
    };
  }, [live, beads]);

  return (
    <div ref={rootRef} className="sticky top-0 h-lvh overflow-hidden bg-white">
      <div ref={layerRef} aria-hidden="true" className="absolute inset-0 bg-[#4C6B7B] [mask-repeat:no-repeat]" style={{ visibility: "hidden" }}>
        {live ? (
          <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" />
        ) : (
          <picture>
            <source media="(orientation: portrait)" srcSet={stillTall} />
            <img src={stillImage} alt="" className="absolute inset-0 h-full w-full object-cover" />
          </picture>
        )}
      </div>
      <p ref={questionRef} style={{ opacity: 0 }} className="display-1 pointer-events-none absolute inset-0 flex items-center justify-center px-6 text-center text-white [text-shadow:0_2px_32px_rgba(0,20,36,0.5)]">
        {question}
      </p>
    </div>
  );
};
