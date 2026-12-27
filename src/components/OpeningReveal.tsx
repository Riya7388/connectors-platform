import React, { useEffect, useRef } from "react";

interface OpeningRevealProps {
  word: string;
  video: string;
  /** Lighter copy for phones and tablets */
  smallVideo: string;
  poster: string;
}

const END_SCALE = 100;
const FONT = '900 100px Switzer, "Helvetica Neue", Arial, sans-serif';

const VERTEX = `
attribute vec2 p;
varying vec2 vUv;
void main() { vUv = p * 0.5 + 0.5; gl_Position = vec4(p, 0.0, 1.0); }`;

// The picture bends around the pointer and splits into its colours while the pointer moves
const FRAGMENT = `
precision highp float;
uniform sampler2D uImage;
uniform vec2 uCanvas, uMedia, uPointer, uVelocity;
uniform float uTime;
varying vec2 vUv;
vec2 cover(vec2 uv) {
  float c = uCanvas.x / uCanvas.y, m = uMedia.x / uMedia.y;
  vec2 s = c > m ? vec2(1.0, m / c) : vec2(c / m, 1.0);
  return uv * s + (1.0 - s) * 0.5;
}
void main() {
  vec2 d = vUv - uPointer;
  d.x *= uCanvas.x / uCanvas.y;
  float dist = length(d);
  float falloff = exp(-3.2 * pow(dist / 0.8, 2.0));
  float speed = min(length(uVelocity) * 14.0, 1.5);
  float ripple = sin(dist * 42.0 - uTime * 0.012);
  vec2 flow = uVelocity * falloff * 0.42 * (0.86 + ripple * 0.14);
  flow += normalize(d + 0.00001) * ripple * falloff * speed * 0.038;
  vec2 uv = cover(vUv - flow), split = flow * 1.85;
  gl_FragColor = vec4(texture2D(uImage, uv - split).r, texture2D(uImage, uv).g, texture2D(uImage, uv + split).b, 1.0);
}`;

const AROUND = [[1, 0], [-1, 0], [0, 1], [0, -1], [0.7, 0.7], [-0.7, 0.7], [0.7, -0.7], [-0.7, -0.7]];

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
 * until the picture behind fills the screen, where it stays as the backdrop of the page.
 */
export const OpeningReveal: React.FC<OpeningRevealProps> = ({ word, video, smallVideo, poster }) => {
  const rootRef = useRef<HTMLDivElement>(null);
  const layerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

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
      if (!mask) return;
      // Small screens need the name at full width to read well
      const startScale = root.clientWidth < 640 ? 1.04 : 0.8;
      const progress = Math.min(1, Math.max(0, window.scrollY / window.innerHeight));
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

  // The picture. Touch screens and reduced motion get the plain video or its first frame.
  useEffect(() => {
    const media = videoRef.current!;
    const canvas = canvasRef.current!;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)");
    const play = () => { if (still.matches) media.pause(); else media.play().catch(() => undefined); };
    play();
    still.addEventListener("change", play);
    const stopPlaying = () => still.removeEventListener("change", play);

    const gl = window.matchMedia("(hover: hover) and (pointer: fine)").matches && !still.matches
      ? canvas.getContext("webgl", { antialias: false, powerPreference: "high-performance" })
      : null;
    if (!gl) return stopPlaying;

    const program = gl.createProgram()!;
    for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return stopPlaying;
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const position = gl.getAttribLocation(program, "p");
    gl.enableVertexAttribArray(position);
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    for (const [key, value] of [
      [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
    ]) gl.texParameteri(gl.TEXTURE_2D, key, value);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 1);
    const at = (name: string) => gl.getUniformLocation(program, name);
    const uniforms = { canvas: at("uCanvas"), media: at("uMedia"), pointer: at("uPointer"), velocity: at("uVelocity"), time: at("uTime") };

    const pointer = { x: -10, y: -10 };
    const target = { x: -10, y: -10 };
    const velocity = { x: 0, y: 0 };
    const push = { x: 0, y: 0 };
    let last = { x: 0, y: 0, time: 0 };
    let shownTime = -1;
    let frame = 0;

    const onMove = (e: PointerEvent) => {
      const x = e.clientX / window.innerWidth;
      const y = 1 - e.clientY / window.innerHeight;
      if (last.time) {
        const step = 16.67 / Math.max(8, e.timeStamp - last.time);
        push.x = (x - last.x) * step;
        push.y = (y - last.y) * step;
      } else {
        pointer.x = x;
        pointer.y = y;
      }
      target.x = x;
      target.y = y;
      last = { x, y, time: e.timeStamp };
    };

    const render = (time: number) => {
      frame = requestAnimationFrame(render);
      if (media.readyState < 2) return;
      for (const axis of ["x", "y"] as const) {
        pointer[axis] += (target[axis] - pointer[axis]) * 0.41;
        velocity[axis] += (push[axis] - velocity[axis]) * 0.41;
        push[axis] *= 0.92;
      }
      const width = Math.round(canvas.clientWidth * Math.min(window.devicePixelRatio || 1, 1.5));
      const height = Math.round(canvas.clientHeight * Math.min(window.devicePixelRatio || 1, 1.5));
      const resized = canvas.width !== width || canvas.height !== height;
      const newFrame = media.currentTime !== shownTime;
      // Nothing moved since the last draw
      if (!resized && !newFrame && Math.hypot(velocity.x, velocity.y) < 0.0001) return;
      if (resized) {
        canvas.width = width;
        canvas.height = height;
        gl.viewport(0, 0, width, height);
      }
      if (newFrame) {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, media);
        shownTime = media.currentTime;
      }
      gl.uniform2f(uniforms.canvas, width, height);
      gl.uniform2f(uniforms.media, media.videoWidth || 16, media.videoHeight || 9);
      gl.uniform2f(uniforms.pointer, pointer.x, pointer.y);
      gl.uniform2f(uniforms.velocity, velocity.x, velocity.y);
      gl.uniform1f(uniforms.time, time);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      canvas.style.visibility = "visible";
    };
    const onLost = () => { cancelAnimationFrame(frame); canvas.style.visibility = "hidden"; };

    window.addEventListener("pointermove", onMove, { passive: true });
    canvas.addEventListener("webglcontextlost", onLost);
    frame = requestAnimationFrame(render);
    return () => {
      stopPlaying();
      cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("webglcontextlost", onLost);
    };
  }, []);

  return (
    <div ref={rootRef} aria-hidden="true" className="sticky top-0 h-lvh overflow-hidden bg-white">
      <div ref={layerRef} className="absolute inset-0 [mask-repeat:no-repeat]" style={{ visibility: "hidden" }}>
        <video ref={videoRef} src={window.innerWidth < 1024 ? smallVideo : video} poster={poster} muted loop playsInline preload="auto" className="absolute inset-0 h-full w-full object-cover" />
        <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" style={{ visibility: "hidden" }} />
      </div>
    </div>
  );
};
