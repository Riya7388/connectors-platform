import React, { useEffect, useRef } from "react";

interface Bead { x: number; y: number; z: number; size: number; hue: number; light: number }

// Brand gradient stops, left ring to right ring
const STOPS = [[255, 157, 46], [255, 45, 143], [168, 85, 247], [79, 70, 229]];
const SHADES = 24;
// Each link leans away from the other, so both openings stay visible
const LEAN = 0.72;
const ROLL = -0.42;
const SWING = 0.38;

const colorAt = (t: number, light: number) => {
  const p = Math.min(0.999, Math.max(0, t)) * (STOPS.length - 1);
  const i = Math.floor(p);
  return `rgb(${STOPS[i].map((c, k) => Math.round(Math.min(255, (c + (STOPS[i + 1][k] - c) * (p - i)) * light))).join(",")})`;
};

/** Two interlocked chain links, built from beads scattered around a thick ring. */
function buildBeads(count: number): Bead[] {
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  return Array.from({ length: count }, (_, i) => {
    const right = i % 2 === 1;
    const u = random() * Math.PI * 2;
    const v = random() * Math.PI * 2;
    const lumps = 0.022 * Math.sin(u * 5 + (right ? 2 : 0)) + 0.014 * Math.sin(u * 11 + v * 2);
    const tube = 0.2 + lumps + (random() < 0.04 ? random() * 0.14 : random() * 0.02);
    const ring = 0.8 + tube * Math.cos(v);
    const a = ring * Math.cos(u);
    const b = ring * Math.sin(u);
    const c = tube * Math.sin(v);
    const x = a + (right ? 0.52 : -0.52);
    const lean = right ? -LEAN : LEAN;
    return {
      x, y: b * Math.cos(lean) - c * Math.sin(lean), z: b * Math.sin(lean) + c * Math.cos(lean),
      size: 0.6 + random() * 0.9,
      hue: (x + 1.5) / 3,
      light: 0.55 + random() * 0.75,
    };
  });
}

/** Decorative hero art. Sways slowly, stops when off screen, and stays still for reduced motion. */
export const LinkedRings: React.FC<{ className?: string }> = ({ className }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    const beads = buildBeads(window.innerWidth < 768 ? 7000 : 15000);
    // Precomputed colours: [hue step][brightness step]
    const palette = Array.from({ length: SHADES }, (_, h) =>
      Array.from({ length: SHADES }, (_, l) => colorAt(h / SHADES, 0.12 + (l / SHADES) * 1.35)));
    const still = window.matchMedia("(prefers-reduced-motion: reduce)");
    let width = 0, height = 0, frame = 0, visible = true, time = 0, last = 0;

    const draw = () => {
      ctx.clearRect(0, 0, width, height);
      const wide = width >= 1024;
      const scale = wide ? Math.min(width * 0.165, height * 0.27) : Math.min(width * 0.26, height * 0.15);
      const cx = width * (wide ? 0.76 : 0.5);
      const cy = height * (wide ? 0.38 : 0.21);
      const angle = Math.sin(time) * SWING;
      const cos = Math.cos(angle), sin = Math.sin(angle), cr = Math.cos(ROLL), sr = Math.sin(ROLL);
      const points = beads.map((b) => {
        const x = b.x * cos + b.z * sin;
        return { b, x: x * cr - b.y * sr, y: x * sr + b.y * cr, z: b.z * cos - b.x * sin };
      }).sort((p, q) => p.z - q.z);
      for (const { b, x, y, z } of points) {
        const depth = 3.6 / (3.6 - z);
        // Lit from the upper left, falling off with depth
        const lit = b.light * (0.52 + z * 0.5 - y * 0.16);
        const shade = Math.max(0, Math.min(SHADES - 1, Math.floor(lit * SHADES)));
        const hue = Math.max(0, Math.min(SHADES - 1, Math.floor(b.hue * SHADES)));
        ctx.fillStyle = palette[hue][shade];
        ctx.beginPath();
        ctx.arc(cx + x * scale * depth, cy + y * scale * depth, b.size * depth * scale * 0.0145, 0, 6.3);
        ctx.fill();
      }
    };

    const tick = (now: number) => {
      // About 30 frames a second is plenty for this speed
      if (now - last > 32) {
        time += Math.min(now - last, 100) * 0.0002;
        last = now;
        draw();
      }
      frame = requestAnimationFrame(tick);
    };
    const update = () => {
      cancelAnimationFrame(frame);
      if (visible && !still.matches) frame = requestAnimationFrame(tick);
    };

    const resize = new ResizeObserver(() => {
      const ratio = Math.min(window.devicePixelRatio || 1, 1.5);
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      canvas.width = width * ratio;
      canvas.height = height * ratio;
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      draw();
    });
    const inView = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; update(); });
    resize.observe(canvas);
    inView.observe(canvas);
    still.addEventListener("change", update);
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      inView.disconnect();
      still.removeEventListener("change", update);
    };
  }, []);

  return <canvas ref={canvasRef} aria-hidden="true" className={className} />;
};
