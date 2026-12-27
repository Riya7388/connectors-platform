/**
 * A brain built from small beads, drawn live. It starts scattered and lost in fog, and gathers
 * into shape as `clarity` goes from 0 to 1.
 *
 * brain.bin holds the beads in random order, 10 bytes each: position (3 × int16), surface
 * direction (3 × int8) and depth inside a fold (uint8). The shape is derived from the
 * ICBM 152 average brain; see public/brain-credits.txt.
 */
const BYTES_PER_BEAD = 10;

const BEAD_VERTEX = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPosition;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in float aFold;
uniform mat3 uTurn;
uniform vec2 uSize, uShift;
uniform float uTime, uClarity, uScale, uBead, uCore;
out vec3 vNormal;
out vec3 vTint;
out float vLight;

float hash(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
vec3 wave(vec3 p) {
  return sin(p.yzx * 2.3 + vec3(0.0, 1.7, 4.1)) + 0.5 * sin(p.zxy * 5.1 + vec3(2.3, 0.4, 3.3));
}

void main() {
  float id = float(gl_VertexID);
  float a = hash(id + 0.5), b = hash(id + 71.3), c = hash(id + 313.7);
  vec3 p = aPosition;

  // Uneven, mossy surface, breathing slightly
  float clump = wave(p * 9.0).x * 0.5 + wave(p * 21.0).y * 0.3;
  p += aNormal * (clump * 0.008 + (b - 0.4) * 0.014 + sin(uTime * 0.8 + p.x * 4.0) * 0.003);
  p -= aNormal * uCore * 0.026;

  // Every bead finds its place at its own moment
  float loose = 1.0 - smoothstep(a * 0.45, 0.5 + a * 0.45, uClarity);
  vec3 drift = wave(p * 1.4 + uTime * 0.12 + a * 0.6) * vec3(0.5, 0.34, 0.45) + (vec3(a, b, c) - 0.5) * 0.7;
  p += drift * loose;

  // A few never settle
  float stray = step(0.9955, c) * (1.0 - uCore);
  p += stray * (aNormal * (0.06 + 0.3 * a * a) + wave(vec3(a, b, c) * 6.0 + uTime * 0.15) * 0.03);

  vec3 q = uTurn * p;
  vNormal = uTurn * aNormal;
  float depth = 4.2 - q.z;
  vec2 at = q.xy * uScale * 4.2 / depth;
  at.x *= uSize.y / uSize.x;
  gl_Position = vec4(at + uShift, (depth - 4.0) / 3.0, 1.0);
  float size = uBead * (0.62 + 0.85 * b * b) * mix(1.0, 1.45 * (1.0 - smoothstep(0.0, 0.25, loose)), uCore) * (1.0 - stray * 0.35);
  gl_PointSize = max(1.0, size * uScale * uSize.y * 4.2 / depth);
  // The dark filling only appears where the shape has closed
  if (uCore > 0.5 && loose > 0.25) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  // Nothing on the far side can be seen once the shape is closed
  if (uCore < 0.5 && loose < 0.01 && stray < 0.5 && vNormal.z < -0.35) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);

  float open = 1.0 - smoothstep(0.10, 0.60, aFold);
  float above = dot(vNormal, normalize(vec3(0.25, 0.85, 0.5)));
  vLight = (0.10 + 0.9 * smoothstep(-0.55, 0.95, above)) * mix(0.24, 1.0, open);
  vLight = mix(vLight, 0.6, loose) * mix(1.0, 0.12, uCore);
  float yellow = clamp(0.38 + 0.4 * wave(p * 3.1 + 2.0).z + (c - 0.5) * 0.7, 0.0, 1.0);
  vTint = mix(vec3(0.24, 0.66, 0.07), vec3(0.80, 0.88, 0.20), yellow * (0.35 + 0.65 * open));
}`;

const BEAD_FRAGMENT = `#version 300 es
precision highp float;
in vec3 vNormal;
in vec3 vTint;
in float vLight;
out vec4 color;
void main() {
  vec2 d = gl_PointCoord * 2.0 - 1.0;
  float r = dot(d, d);
  if (r > 1.0) discard;
  vec3 n = vec3(d.x, -d.y, sqrt(1.0 - r));
  float lit = clamp(dot(n, normalize(vec3(0.25, 0.8, 0.55))), 0.0, 1.0);
  float shade = vLight * (0.32 + 0.95 * lit);
  vec3 c = mix(vec3(0.0, 0.10, 0.10), vTint, smoothstep(0.0, 0.75, shade)) * (0.35 + 0.85 * shade);
  c += vec3(0.95, 1.0, 0.6) * pow(lit, 14.0) * 0.32 * vLight;
  // Blue light from the surroundings along the lower edge
  c += vec3(0.0, 0.10, 0.17) * (1.0 - lit) * 0.6;
  color = vec4(c, 1.0);
}`;

const SCREEN_VERTEX = `#version 300 es
void main() {
  vec2 p = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0);
  gl_Position = vec4(p, 0.0, 1.0);
}`;

const SCREEN_FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D uBeads;
uniform vec2 uSize, uShift, uPointer, uVelocity;
uniform float uTime, uClarity;
out vec4 color;

float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float cloud(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { v += a * noise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p; a *= 0.5; }
  return v;
}
vec4 soft(vec2 uv, float blur) {
  if (blur < 0.05) return textureLod(uBeads, uv, 0.0);
  vec2 r = exp2(blur) * 0.9 / uSize;
  vec4 s = textureLod(uBeads, uv, blur);
  for (int i = 0; i < 6; i++) {
    float a = float(i) * 1.0472;
    s += textureLod(uBeads, uv + vec2(cos(a), sin(a)) * r, blur);
  }
  return s / 7.0;
}

void main() {
  vec2 uv = gl_FragCoord.xy / uSize;
  float aspect = uSize.x / uSize.y;

  // The picture bends around a moving pointer and splits into its colours
  vec2 d = (uv - uPointer) * vec2(aspect, 1.0);
  float dist = length(d);
  float near = exp(-5.0 * dist * dist);
  float speed = min(length(uVelocity) * 14.0, 1.5);
  float ripple = sin(dist * 42.0 - uTime * 12.0);
  vec2 flow = uVelocity * near * 0.42 * (0.86 + ripple * 0.14) + normalize(d + 0.00001) * ripple * near * speed * 0.03;
  vec2 at = uv - flow, split = flow * 1.85;

  // Fog thins out with clarity, and a little more under the pointer
  float fog = 1.0 - smoothstep(0.0, 0.92, uClarity);
  fog *= 1.0 - 0.45 * exp(-14.0 * dist * dist);

  float up = at.y + 0.10 * (1.0 - abs(at.x - 0.5) * 2.0);
  vec3 back = mix(vec3(0.0, 0.055, 0.17), vec3(0.0, 0.33, 0.56), smoothstep(-0.1, 1.05, up));
  vec2 middle = (at - 0.5 - uShift * 0.5) * vec2(aspect, 1.0);
  back += vec3(0.02, 0.17, 0.16) * exp(-5.0 * dot(middle, middle)) * (0.5 + 0.5 * uClarity);

  float blur = fog * 5.0;
  vec4 beads = soft(at, blur);
  if (length(flow) > 0.0002) { beads.r = soft(at - split, blur).r; beads.b = soft(at + split, blur).b; }
  vec4 halo = soft(at, 6.5);
  back += halo.rgb * vec3(0.10, 0.22, 0.20);
  vec3 c = back * (1.0 - beads.a) + beads.rgb;

  vec2 f = uv * vec2(aspect, 1.0) * 1.7;
  float drift = cloud(f + vec2(uTime * 0.035, -uTime * 0.012));
  float mist = cloud(f * 1.4 + drift * 1.8 - vec2(uTime * 0.05, 0.0));
  float density = clamp(fog * (0.34 + 0.85 * mist), 0.0, 1.0);
  vec3 fogColor = mix(vec3(0.17, 0.34, 0.43), vec3(0.50, 0.64, 0.69), smoothstep(0.25, 0.75, mist));
  c = mix(c, fogColor, density);

  // Fine grain keeps the dark blue from banding
  color = vec4(c + (hash(gl_FragCoord.xy + fract(uTime)) - 0.5) * 0.012, 1.0);
}`;

export interface BrainScene {
  /** 0 is lost in the fog, 1 is clear */
  setClarity(value: number): void;
  /** Draws less often while the page covers most of the picture */
  setCovered(value: boolean): void;
  destroy(): void;
}

function link(gl: WebGL2RenderingContext, vertex: string, fragment: string) {
  const program = gl.createProgram()!;
  for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  const at = (name: string) => gl.getUniformLocation(program, name);
  return { program, at };
}

/** Returns null when the browser can't draw the scene. `onLost` runs if it stops being able to. */
export function createBrainScene(canvas: HTMLCanvasElement, beadsUrl: string, onLost: () => void): BrainScene | null {
  const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, depth: false, powerPreference: "high-performance" });
  if (!gl) return null;
  const bead = link(gl, BEAD_VERTEX, BEAD_FRAGMENT);
  const screen = link(gl, SCREEN_VERTEX, SCREEN_FRAGMENT);
  if (!bead || !screen) return null;

  const beadAt = {
    turn: bead.at("uTurn"), size: bead.at("uSize"), shift: bead.at("uShift"), time: bead.at("uTime"),
    clarity: bead.at("uClarity"), scale: bead.at("uScale"), bead: bead.at("uBead"), core: bead.at("uCore"),
  };
  const screenAt = {
    size: screen.at("uSize"), shift: screen.at("uShift"), pointer: screen.at("uPointer"),
    velocity: screen.at("uVelocity"), time: screen.at("uTime"), clarity: screen.at("uClarity"),
  };

  const texture = gl.createTexture();
  const depth = gl.createRenderbuffer();
  const buffer = gl.createFramebuffer();
  const beads = gl.createVertexArray();
  const empty = gl.createVertexArray();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  const small = window.matchMedia("(max-width: 1023px)").matches;
  let share = small ? 0.5 : 1;
  let pixels = Math.min(window.devicePixelRatio || 1, small ? 2 : 1.5);
  let total = 0;
  let clarity = 0;
  let shown = 0;
  let covered = false;
  let frame = 0;
  let lastDraw = 0;
  let slow = 0;
  const loading = new AbortController();

  fetch(beadsUrl, { signal: loading.signal })
    .then((response) => (response.ok ? response.arrayBuffer() : Promise.reject(new Error("Brain shape did not load"))))
    .then((data) => {
      gl.bindVertexArray(beads);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, gl.SHORT, true, BYTES_PER_BEAD, 0);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 3, gl.BYTE, true, BYTES_PER_BEAD, 6);
      gl.enableVertexAttribArray(2);
      gl.vertexAttribPointer(2, 1, gl.UNSIGNED_BYTE, true, BYTES_PER_BEAD, 9);
      total = Math.floor(data.byteLength / BYTES_PER_BEAD);
    })
    .catch(() => { if (!loading.signal.aborted) lost(); });

  const pointer = { x: -10, y: -10 };
  const target = { x: -10, y: -10 };
  const velocity = { x: 0, y: 0 };
  const push = { x: 0, y: 0 };
  let last = { x: 0, y: 0, time: 0 };
  const onMove = (e: PointerEvent) => {
    if (e.pointerType === "touch") return;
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

  const resize = () => {
    const width = Math.max(1, Math.round(canvas.clientWidth * pixels));
    const height = Math.max(1, Math.round(canvas.clientHeight * pixels));
    if (canvas.width === width && canvas.height === height && shown) return;
    canvas.width = width;
    canvas.height = height;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, width, height);
    gl.bindFramebuffer(gl.FRAMEBUFFER, buffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
    gl.viewport(0, 0, width, height);
  };

  const draw = (now: number) => {
    frame = requestAnimationFrame(draw);
    const gap = now - lastDraw;
    if (covered && gap < 32) return;
    lastDraw = now;
    // Slower devices get fewer beads and pixels until it runs smoothly
    if (!covered && shown > 10 && gap < 250) {
      slow = gap > 30 ? slow + 1 : Math.max(0, slow - 1);
      if (slow > 25 && pixels > 0.75) { pixels *= 0.8; share = Math.max(0.4, share * 0.8); slow = 0; }
    }
    resize();
    shown++;

    for (const axis of ["x", "y"] as const) {
      pointer[axis] += (target[axis] - pointer[axis]) * 0.41;
      velocity[axis] += (push[axis] - velocity[axis]) * 0.41;
      push[axis] *= 0.92;
    }

    const { width, height } = canvas;
    const time = now / 1000;
    const wide = width / height;
    // Once clear, it settles beside the headline on wide screens and above it on tall ones
    const settle = clarity * clarity * (3 - 2 * clarity);
    const shiftX = wide > 1.1 ? 0.24 * settle : 0;
    const shiftY = wide > 1.1 ? 0.12 * settle : 0.26 * settle;
    const scale = Math.min(0.84, wide * 0.92);
    // Seen from the side and slightly in front, where a brain is easiest to recognise
    const yaw = 1.12 + Math.sin(time * 0.22) * 0.38 + (1 - settle) * 0.9;
    const pitch = 0.2 + Math.sin(time * 0.17) * 0.06;
    const [cy, sy, cp, sp] = [Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch)];

    gl.bindFramebuffer(gl.FRAMEBUFFER, buffer);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    if (total) {
      const count = Math.floor(total * share);
      gl.enable(gl.DEPTH_TEST);
      gl.useProgram(bead.program);
      gl.bindVertexArray(beads);
      gl.uniformMatrix3fv(beadAt.turn, false, [cy, sp * sy, -cp * sy, 0, cp, sp, sy, -sp * cy, cp * cy]);
      gl.uniform2f(beadAt.size, width, height);
      gl.uniform2f(beadAt.shift, shiftX, shiftY);
      gl.uniform1f(beadAt.time, time);
      gl.uniform1f(beadAt.clarity, clarity);
      gl.uniform1f(beadAt.scale, scale);
      gl.uniform1f(beadAt.bead, 0.0108 / Math.sqrt(share));
      gl.uniform1f(beadAt.core, 0);
      gl.drawArrays(gl.POINTS, 0, count);
      // Dark beads underneath close the gaps
      gl.uniform1f(beadAt.core, 1);
      gl.drawArrays(gl.POINTS, 0, count);
      gl.disable(gl.DEPTH_TEST);
    }

    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.useProgram(screen.program);
    gl.bindVertexArray(empty);
    gl.uniform2f(screenAt.size, width, height);
    gl.uniform2f(screenAt.shift, shiftX, shiftY);
    gl.uniform2f(screenAt.pointer, pointer.x, pointer.y);
    gl.uniform2f(screenAt.velocity, velocity.x, velocity.y);
    gl.uniform1f(screenAt.time, time % 1000);
    gl.uniform1f(screenAt.clarity, clarity);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  function stop() {
    cancelAnimationFrame(frame);
    loading.abort();
    window.removeEventListener("pointermove", onMove);
    canvas.removeEventListener("webglcontextlost", lost);
  }
  function lost() {
    stop();
    onLost();
  }

  window.addEventListener("pointermove", onMove, { passive: true });
  canvas.addEventListener("webglcontextlost", lost);
  frame = requestAnimationFrame(draw);

  return {
    setClarity: (value) => { clarity = value; },
    setCovered: (value) => { covered = value; },
    destroy: () => {
      stop();
      // Browsers allow only a few live scenes, so free this one once its canvas has left the page
      window.setTimeout(() => { if (!canvas.isConnected) gl.getExtension("WEBGL_lose_context")?.loseContext(); });
    },
  };
}
