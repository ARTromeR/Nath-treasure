import * as cfg from "./config.js";
import { createSong } from "./music.js";
import { STRIDE, CHARS, THEMES, lily, petal, paper, greens, ribbon, letterPoints, rng } from "./geometry.js";

const $ = id => document.getElementById(id);
const Q = new URLSearchParams(location.search);
const text = (k, d, n) => (Q.get(k) ?? d).slice(0, n);
const NAME = text("para", cfg.RECIPIENT_NAME, 40), OPENING = text("inicio", cfg.OPENING_TEXT, 90), CLOSING = text("cierre", cfg.CLOSING_TEXT, 90);
const themeKey = Q.get("tema") ?? cfg.ACCENT_THEME;
const THEME = Object.hasOwn(THEMES, themeKey) ? THEMES[themeKey] : THEMES.pink;
const FROZEN = Q.has("t") ? Number(Q.get("t")) || 0 : null; // ?t=6 congela un instante
const CALM = matchMedia("(prefers-reduced-motion: reduce)").matches;

const { sin, cos, PI, min, max, pow, tan } = Math;
const clamp = x => min(1, max(0, x)), lerp = (a, b, t) => a + (b - a) * t;
const ramp = (t, a, b) => clamp((t - a) / (b - a)), ease = x => x * x * (3 - 2 * x), out = x => 1 - pow(1 - x, 3);

// p: centro, s: radio, tilt: inclinación hacia la cámara, lean: hacia los lados, at: segundo en que florece
const FLOWERS = [
  { p: [0, 4.55, 1.5], s: 1.95, tilt: .80, lean: 0, spin: .52, at: -9 },
  { p: [-1.95, 5.85, -.2], s: 1.70, tilt: .62, lean: .34, spin: 1.1, at: 4.2 },
  { p: [2.00, 5.75, -.2], s: 1.70, tilt: .62, lean: -.36, spin: 2.0, at: 5.1 },
  { p: [-2.35, 3.85, 1.5], s: 1.58, tilt: .82, lean: .42, spin: 2.9, at: 6.0 },
  { p: [2.40, 3.75, 1.5], s: 1.58, tilt: .82, lean: -.44, spin: 3.7, at: 6.9 },
  { p: [.05, 6.75, -1.0], s: 1.65, tilt: .50, lean: .04, spin: 4.4, at: 7.8 },
  { p: [.05, 2.85, 2.3], s: 1.55, tilt: .95, lean: 0, spin: 5.2, at: 8.7 },
];
const BUDS = [ // capullos sin abrir
  { p: [-1.05, 7.15, -.7], s: 1.35, tilt: .15, lean: .22, b: .02 }, { p: [1.25, 7.25, -.7], s: 1.45, tilt: .15, lean: -.24, b: .05 },
  { p: [-3.05, 5.15, 0], s: 1.25, tilt: .2, lean: .62, b: .04 }, { p: [3.10, 5.05, 0], s: 1.2, tilt: .2, lean: -.66, b: .02 },
];
const TYPE_AT = 11, TYPE_CPS = 9, TYPED = TYPE_AT + CLOSING.length / TYPE_CPS;

// ---------- textos ----------
for (const s of OPENING.match(/[^.]+\.*|\.+/g) ?? []) { // si no cabe en una línea, se parte entre frases
  const e = document.createElement("span"); e.style.display = "inline-block"; e.textContent = s.trim(); $("open").append(e, " ");
}
$("name").textContent = NAME;
$("name").style.fontSize = min(19, 128 / (max(1, [...NAME].length) * .68)) + "px";

// ---------- WebGL ----------
const canvas = $("c");
const gl = canvas.getContext("webgl2", { antialias: false, alpha: false, powerPreference: "high-performance" });
if (!gl) { $("open").style.cssText = "opacity:1;top:45%"; $("typed").textContent = CLOSING; $("close").style.top = "52%"; $("gate").remove(); throw new Error("WebGL2 no disponible"); }

function program(vs, fs) {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(type); gl.shaderSource(s, "#version 300 es\nprecision highp float;\n" + src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s));
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  const u = {}; for (let i = 0, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i < n; i++) { const a = gl.getActiveUniform(p, i).name; u[a] = gl.getUniformLocation(p, a); }
  return { p, u };
}

const VS = `
layout(location=0) in vec3 a; layout(location=1) in vec3 b; layout(location=2) in vec3 col; layout(location=3) in vec2 meta;
uniform mat3 uR, uV; uniform vec3 uT, uC; uniform float uS, uD, uF, uAsp, uPx, uB, uW, uTime, uGlyph; uniform bool uSolid;
uniform highp sampler2D uTgt; uniform float uMorph; uniform int uOff, uTotal, uN; uniform vec3 uC1, uC2;
out vec3 vC; flat out float vG; out float vA;
void main(){
  float k = clamp((uB*(1.+uW)-meta.y)/uW,0.,1.); k = 1.-pow(1.-k,3.);
  vec3 w = uR*(mix(a,b,k)*uS)+uT;
  w.x += .012*sin(uTime*1.1+w.y*1.3)*max(w.y,0.); w.z += .008*sin(uTime*.9+w.x)*max(w.y,0.);
  float size = uGlyph, fade = 1.; vec3 c = col;
  if (uMorph > 0.) { // cada letra vuela a su lugar en la carta; las que sobran se desvanecen
    int id = int((uint(uOff+gl_VertexID)*7919u) % uint(uTotal));
    float r = fract(float(id)*.61803), r2 = fract(float(id)*.7548), m = smoothstep(0.,1.,clamp(uMorph*1.7-r*.7,0.,1.));
    bool used = id < uN; vec4 T = texelFetch(uTgt, ivec2(id%128, id/128), 0);
    vec3 to = used ? T.xyz : vec3((r-.5)*11., r2*15.-5., (fract(r*7.3)-.5)*6.);
    to.xy += .012*sin(uTime*1.3+to.yx*2.);
    float a1 = 6.283*r2+uMorph*3., arc = sin(3.1416*m);
    w = mix(w,to,m)+arc*vec3(cos(a1)*1.6,(r-.4)*2.2,sin(a1)*1.8);
    size = mix(uGlyph,used?.092:.07,m);
    c = mix(col, T.w < 0. ? uC1*.45 : mix(uC1,uC2,T.w), used ? m : 0.);
    fade = used ? 1. : 1.-smoothstep(.35,1.,m);
  }
  vec3 q = uV*(w-uC); q.z -= uD;
  float z = -q.z, zz = uSolid ? z : z-.05;
  gl_Position = vec4(q.x*uF/uAsp, q.y*uF, (zz*1.0040-.4008)/zz*z, z);
  gl_PointSize = clamp(size*uPx/z, 1.5, 160.);
  vC = c; vG = meta.x; vA = smoothstep(0.,.25,k)*fade;
}`;
const scene = program(VS, `
in vec3 vC; flat in float vG; in float vA; uniform sampler2D uTex; uniform bool uSolid; uniform float uGain, uSoft, uAlpha; out vec4 o;
void main(){
  if(uSolid){ if(vA*uAlpha<.5) discard; o=vec4(vC*vC*.34*uGain,1); return; }
  float m;
  if(uSoft>0.) m = .16*smoothstep(1.,.1,length(gl_PointCoord*2.-1.));
  else m = min(1., texture(uTex,(vec2(mod(vG,8.),floor(vG/8.))+gl_PointCoord)/vec2(8,4)).r*1.7);
  o = vec4(vC*uGain, m*vA*uAlpha);
}`);
const FSQ = `out vec2 v; void main(){ v=vec2((gl_VertexID<<1)&2,gl_VertexID&2); gl_Position=vec4(v*2.-1.,0,1); }`;
const blur = program(FSQ, `in vec2 v; uniform sampler2D uTex; uniform vec2 uDir; out vec4 o;
void main(){ vec3 s=texture(uTex,v).rgb*.227; s+=(texture(uTex,v+uDir*1.385).rgb+texture(uTex,v-uDir*1.385).rgb)*.316; s+=(texture(uTex,v+uDir*3.231).rgb+texture(uTex,v-uDir*3.231).rgb)*.0703; o=vec4(s,1); }`);
const final = program(FSQ, `in vec2 v; uniform sampler2D uTex,uB1,uB2; uniform float uGlow; uniform vec3 uAura; uniform vec2 uMid; uniform float uAsp,uRad; out vec4 o;
void main(){
  vec3 c=texture(uTex,v).rgb, g=texture(uB1,v).rgb*.55+texture(uB2,v).rgb*.85;
  vec2 d=(v-uMid)*vec2(uAsp,1)/uRad; float a=exp(-dot(d,d)*1.5);
  c = c + g*uGlow + uAura*a*(.24+.30*uGlow);
  float n=fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453);
  o=vec4(1.-exp(-c*1.75)+(n-.5)/200.,1);
}`);

function upload(m) {
  const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(m.v), gl.STATIC_DRAW);
  [[3, 0], [3, 3], [3, 6], [2, 9]].forEach(([n, o], i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, STRIDE * 4, o * 4); });
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(m.i), gl.STATIC_DRAW);
  gl.bindVertexArray(null);
  return { vao, n: m.v.length / STRIDE, ni: m.i.length };
}

const atlas = gl.createTexture();
{
  const c = document.createElement("canvas"), S = 64; c.width = 8 * S; c.height = 4 * S;
  const x = c.getContext("2d"); x.fillStyle = "#000"; x.fillRect(0, 0, c.width, c.height); x.fillStyle = "#fff";
  x.font = `700 ${S * .92}px ui-monospace,Menlo,"DejaVu Sans Mono",Consolas,monospace`; x.textAlign = "center"; x.textBaseline = "alphabetic";
  [...CHARS].forEach((g, i) => x.fillText(g, (i % 8 + .5) * S, (Math.floor(i / 8) + .70) * S));
  gl.bindTexture(gl.TEXTURE_2D, atlas); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
  gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
}

const G = { lily: upload(lily(THEME)), petal: upload(petal(THEME)), paper: upload(paper()), greens: upload(greens(FLOWERS)), ribbon: upload(ribbon()) };

// Las letras del ramo se numeran seguidas (7 lirios, capullos, verdes, lazo y papel) para repartirlas en la carta.
const LILIES = FLOWERS.length + BUDS.length, OFF = { greens: G.lily.n * LILIES };
OFF.ribbon = OFF.greens + G.greens.n; OFF.paper = OFF.ribbon + G.ribbon.n;
const TOTAL = OFF.paper + G.paper.n, spots = letterPoints(cfg.LETTER_TITLE);
{
  const rows = Math.ceil(TOTAL / 128), d = new Float32Array(rows * 128 * 4); d.set(spots.slice(0, TOTAL).flat());
  gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, 128, rows, 0, gl.RGBA, gl.FLOAT, d);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.activeTexture(gl.TEXTURE0);
}
let wi = 0;
for (const text of cfg.LETTER_TEXT) {
  const p = document.createElement("p");
  for (const w of text.split(" ")) { const s = document.createElement("span"); s.textContent = w; s.style.setProperty("--i", wi++); p.append(s, " "); }
  $("letter").append(p);
}
$("hint").textContent = cfg.HOLD_HINT;

// Mantener presionado: hold sube de 0 a 1; al llegar, cambia entre ramo y carta. morph anima el cambio.
const HOLD_MS = 1100, READY_AT = 10.8; // antes de ese segundo aún no han abierto todas las flores
const letter = { open: Q.has("carta"), morph: Q.has("carta") ? 1 : 0, hold: 0, press: null };
function toggleLetter(open) {
  letter.open = open; letter.press = null;
  drag.vy = 0; drag.ty = Math.round(drag.ty / (2 * PI)) * 2 * PI; drag.tp = 0; // vuelve al frente
  zoom.tz = 1; zoom.tx = zoom.ty = 0;
}
function updateLetter(t, dt) {
  const held = letter.press && t > READY_AT ? performance.now() - letter.press.t : 0;
  letter.hold += (clamp((held - 200) / (HOLD_MS - 200)) - letter.hold) * .3;
  if (held > HOLD_MS) toggleLetter(!letter.open);
  const step = CALM ? 1 : dt / 3.2;
  letter.morph = letter.open ? min(1, letter.morph + step) : max(0, letter.morph - step);
  $("letter").classList.toggle("on", letter.open && letter.morph > .85);
  $("hint").classList.toggle("on", t > TYPED + 4 && !letter.open && !letter.morph && !letter.press);
}

// ---------- destinos de render ----------
let W, H, DPR, quality = 1, main, half, quarter;
function target(w, h, depth) {
  const t = gl.createTexture(), f = gl.createFramebuffer(); gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
  let d = null;
  if (depth) { d = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, d); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, d); }
  return { t, f, w, h, free() { gl.deleteTexture(t); gl.deleteFramebuffer(f); if (d) gl.deleteRenderbuffer(d); } };
}
function resize() {
  DPR = min(devicePixelRatio || 1, 2) * quality;
  const w = max(1, Math.round(canvas.clientWidth * DPR)), h = max(1, Math.round(canvas.clientHeight * DPR));
  if (w === W && h === H) return;
  W = canvas.width = w; H = canvas.height = h;
  for (const x of [main, ...(half ?? []), ...(quarter ?? [])]) x?.free();
  main = target(W, H, true);
  const div = k => [0, 1].map(() => target(max(1, Math.ceil(W / k)), max(1, Math.ceil(H / k))));
  half = div(4); quarter = div(12);
}

// ---------- cámara y gestos ----------
const rotX = a => [1, 0, 0, 0, cos(a), sin(a), 0, -sin(a), cos(a)], rotY = a => [cos(a), 0, -sin(a), 0, 1, 0, sin(a), 0, cos(a)], rotZ = a => [cos(a), sin(a), 0, -sin(a), cos(a), 0, 0, 0, 1];
const mul = (A, B) => { const o = []; for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) o.push(A[r] * B[c * 3] + A[r + 3] * B[c * 3 + 1] + A[r + 6] * B[c * 3 + 2]); return o; };
const I3 = [1, 0, 0, 0, 1, 0, 0, 0, 1], F = 1 / tan(.26);
const drag = { yaw: 0, pitch: 0, ty: 0, tp: 0, vy: 0, on: false };
// Zoom: z es el aumento y x, y el desplazamiento; t* son los valores a los que se acerca con suavidad.
const zoom = { z: 1, x: 0, y: 0, tz: 1, tx: 0, ty: 0 }, MAX_ZOOM = 4;
function pan(x, y) { // cuanto más cerca, más se puede desplazar; en 1x vuelve al centro
  const k = 1 - 1 / zoom.tz;
  zoom.tx = max(-5 * k, min(5 * k, x)); zoom.ty = max(-7 * k, min(7 * k, y));
}
const unit = () => 2 * cam.base / zoom.tz / F / canvas.clientHeight; // unidades de la escena por píxel
function zoomAt(z, x, y) { // mantiene fijo el punto que está bajo los dedos o el cursor
  const dx = x - canvas.clientWidth / 2, dy = canvas.clientHeight / 2 - y, before = unit();
  zoom.tz = max(1, min(MAX_ZOOM, z));
  const d = before - unit(); pan(zoom.tx + dx * d, zoom.ty + dy * d);
}

const touches = new Map();
let tap = null;
const pinch = () => { const [a, b] = [...touches.values()]; return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) || 1 }; };
canvas.addEventListener("pointerdown", e => {
  canvas.setPointerCapture(e.pointerId); touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
  drag.on = true; drag.vy = 0;
  letter.press = touches.size === 1 ? { t: performance.now(), x: e.clientX, y: e.clientY } : null;
  if (touches.size > 1) { tap = null; return; }
  const near = tap && e.timeStamp - tap.t < 320 && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) < 30;
  if (near) { zoomAt(zoom.tz > 1.2 ? 1 : 2.4, e.clientX, e.clientY); tap = null; } // doble toque
  else tap = { t: e.timeStamp, x: e.clientX, y: e.clientY };
});
canvas.addEventListener("pointermove", e => {
  const p = touches.get(e.pointerId); if (!p) return;
  if (letter.press && Math.hypot(e.clientX - letter.press.x, e.clientY - letter.press.y) > 14) letter.press = null;
  if (touches.size === 2) {
    const a = pinch(); p.x = e.clientX; p.y = e.clientY; const b = pinch();
    pan(zoom.tx - (b.x - a.x) * unit(), zoom.ty + (b.y - a.y) * unit());
    zoomAt(zoom.tz * b.d / a.d, b.x, b.y);
    return;
  }
  const mx = e.clientX - p.x, my = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
  if (touches.size > 2) return;
  const dx = mx * .008 / zoom.tz; drag.ty += dx; drag.vy = lerp(drag.vy, dx, .5);
  if (zoom.tz > 1.05) pan(zoom.tx, zoom.ty + my * unit()); // de cerca, arriba y abajo recorre el ramo
  else drag.tp = max(-.22, min(.4, drag.tp + my * .004));
});
for (const k of ["pointerup", "pointercancel"]) canvas.addEventListener(k, e => {
  letter.press = null; touches.delete(e.pointerId); drag.on = touches.size > 0;
  if (!drag.on) song?.retry();
});
canvas.addEventListener("contextmenu", e => e.preventDefault()); // Android lo abre al mantener presionado
canvas.addEventListener("wheel", e => { // el gesto de pellizco del trackpad llega como ctrl + rueda
  e.preventDefault();
  const px = e.deltaY * (e.deltaMode === 1 ? 16 : 1);
  zoomAt(zoom.tz * Math.exp(-max(-120, min(120, px)) * (e.ctrlKey ? .01 : .0018)), e.clientX, e.clientY);
}, { passive: false });
let gesture = 1; // pellizco del trackpad en Safari de Mac
document.addEventListener("gesturestart", e => { e.preventDefault(); gesture = zoom.tz; });
document.addEventListener("gesturechange", e => { e.preventDefault(); if (!touches.size) zoomAt(gesture * e.scale, e.clientX, e.clientY); });
addEventListener("keydown", e => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const k = { "+": 1.25, "=": 1.25, "-": .8, "0": 0 }[e.key];
  if (k !== undefined) zoomAt(k ? zoom.tz * k : 1, canvas.clientWidth / 2, canvas.clientHeight / 2);
});

let cam = { base: 1 };
function camera(t) {
  const asp = W / H, D = max(canvas.clientHeight < 480 ? 7.7 : 6.9, 4.8 / asp) * F; // encuadre: alto 13.8 o ancho 9.3
  const z = ease(ramp(t, .7, 3.4)), near = max(2.0, 2.05 / asp) * F;
  const calm = CALM || FROZEN !== null ? 0 : 1;
  const yaw = drag.yaw + calm * .09 * sin(t * .45) * z, pitch = .20 + .16 * (1 - z) + drag.pitch;
  const V = mul(rotX(pitch), rotY(yaw)), base = near * pow(D / near, z), C = [0, lerp(4.15, 2.15, z), lerp(1.0, 0, z)];
  for (const k of ["z", "x", "y"]) zoom[k] += (zoom["t" + k] - zoom[k]) * .22;
  cam = { asp, V, base, D: base / zoom.z, C: C.map((c, i) => c + V[i * 3] * zoom.x + V[i * 3 + 1] * zoom.y) };
}
function project([x, y, z]) {
  const { V, C, D, asp } = cam, a = [x - C[0], y - C[1], z - C[2]], r = i => V[i] * a[0] + V[i + 3] * a[1] + V[i + 6] * a[2], d = D - r(2);
  return [(r(0) * F / asp / d * .5 + .5) * W / DPR, (.5 - r(1) * F / d * .5) * H / DPR, F / d * H / DPR / 2]; // x, y, px por unidad
}

// ---------- pétalos que caen ----------
const R = rng(99), FALL = Array.from({ length: 34 }, (_, i) => ({ x: (R() - .5) * 13, z: lerp(-5, 5.5, R()), v: lerp(.35, .8, R()), o: R() * 16, s: lerp(.2, .36, R()), p: R() * 6.28, k: lerp(.5, 1.3, R()), soft: i % 3 === 0 }));

function draw(g, o, solid) {
  const u = scene.u;
  gl.uniformMatrix3fv(u.uR, false, o.R ?? I3); gl.uniform3fv(u.uT, o.T ?? [0, 0, 0]); gl.uniform1f(u.uS, o.S ?? 1);
  gl.uniform1f(u.uB, o.B ?? 1); gl.uniform1f(u.uW, o.W ?? .35); gl.uniform1f(u.uGlyph, o.G ?? .13); gl.uniform1f(u.uGain, o.gain ?? 1); gl.uniform1f(u.uSoft, o.soft ? 1 : 0); gl.uniform1f(u.uAlpha, o.A ?? 1); gl.uniform1f(u.uMorph, o.off === undefined ? 0 : letter.morph); gl.uniform1i(u.uOff, o.off ?? 0);
  gl.bindVertexArray(g.vao);
  if (solid) gl.drawElements(gl.TRIANGLES, g.ni, gl.UNSIGNED_INT, 0); else gl.drawArrays(gl.POINTS, 0, g.n);
}

function pass(prog, dst, tex, set) {
  gl.useProgram(prog.p); gl.bindFramebuffer(gl.FRAMEBUFFER, dst?.f ?? null); gl.viewport(0, 0, dst?.w ?? W, dst?.h ?? H);
  tex.forEach((t, i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); }); set(prog.u);
  gl.drawArrays(gl.TRIANGLES, 0, 3); gl.activeTexture(gl.TEXTURE0);
}
const emptyVAO = gl.createVertexArray();

function render(t) {
  const swell = ease(ramp(t, 10.2, 11.6)) * (1 - .55 * ease(ramp(t, 12.2, 14.2))) + (t > 14 && !CALM ? .10 * sin((t - 14) * 1.3) : 0) + .55 * letter.hold + .5 * sin(PI * letter.morph);
  const items = [], shake = CALM ? 0 : letter.hold * .035;
  FLOWERS.forEach((f, i) => {
    const b = i ? out(ramp(t, f.at, f.at + 2)) : lerp(.35, 1, out(ramp(t, -.2, 1.8)));
    if (!b) return;
    const S = f.s * lerp(.25, 1, b);
    items.push([G.lily, { off: i * G.lily.n, R: mul(rotZ(f.lean), mul(rotX(f.tilt), rotY(f.spin + (1 - b) * .7))), T: [f.p[0] + shake * sin(t * 47 + i), f.p[1] - .45 * f.s + shake * sin(t * 53 + i * 2), f.p[2]], S, B: b / 2, W: 1, G: .050 * f.s, gain: 1 + .30 * swell, A: ramp(b, 0, .12) }]);
  });
  const bud = out(ramp(t, 2.2, 3.8));
  if (bud) BUDS.forEach((f, i) => items.push([G.lily, { off: (FLOWERS.length + i) * G.lily.n, R: mul(rotZ(f.lean), rotX(f.tilt)), T: [f.p[0], f.p[1] - .9 * f.s, f.p[2]], S: f.s * bud, B: .02 + f.b, W: 1, G: .042 * f.s, gain: .8 + .2 * swell }]));
  const g = ramp(t, 1.0, 2.9), p = ramp(t, 1.3, 3.3), r = ramp(t, 2.6, 4.3);
  if (g) items.push([G.greens, { off: OFF.greens, B: g, G: .10, gain: 1 + .15 * swell }]);
  if (r) items.push([G.ribbon, { off: OFF.ribbon, B: r, G: .098, W: .3, gain: .85 + .2 * swell }]);
  const petals = FALL.map(q => {
    const y = 9.5 - ((t * q.v + q.o) % 16), sw = sin(t * q.k + q.p);
    return [G.petal, { R: mul(rotY(t * q.k * .7 + q.p), rotX(t * q.k + q.p)), T: [q.x + sw * .5, y, q.z], S: q.s, G: q.soft ? .26 : .045, soft: q.soft, gain: q.soft ? .6 : .85 }];
  });

  gl.bindFramebuffer(gl.FRAMEBUFFER, main.f); gl.viewport(0, 0, W, H);
  gl.depthMask(true); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.disable(gl.BLEND);
  gl.useProgram(scene.p); gl.bindTexture(gl.TEXTURE_2D, atlas); const u = scene.u;
  gl.uniformMatrix3fv(u.uV, false, cam.V); gl.uniform3fv(u.uC, cam.C); gl.uniform1f(u.uD, cam.D); gl.uniform1f(u.uF, F); gl.uniform1f(u.uAsp, cam.asp);
  gl.uniform1f(u.uPx, F * H / 2); gl.uniform1f(u.uTime, CALM ? 0 : t);
  gl.uniform1i(u.uTgt, 3); gl.uniform1i(u.uTotal, TOTAL); gl.uniform1i(u.uN, min(TOTAL, spots.length)); gl.uniform3fv(u.uC1, THEME.core); gl.uniform3fv(u.uC2, THEME.rim);
  gl.uniform1i(u.uSolid, 1);
  if (!letter.morph) for (const [m, o] of items) draw(m, o, true); // al volar ya no hay pétalos sólidos que tapen
  for (const [m, o] of petals) if (!o.soft) draw(m, o, true);
  gl.uniform1i(u.uSolid, 0); gl.depthMask(false); gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  if (p) draw(G.paper, { off: OFF.paper, B: p, G: .125, W: .4, A: .95, gain: 1 + .3 * swell });
  for (const [m, o] of items) draw(m, o);
  for (const [m, o] of petals) draw(m, o);

  gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST); gl.bindVertexArray(emptyVAO);
  let src = main;
  for (const set of [half, quarter]) for (let k = 0; k < 2; k++) {
    pass(blur, set[1], [src.t], u => gl.uniform2f(u.uDir, 1 / set[0].w, 0));
    pass(blur, set[0], [set[1].t], u => gl.uniform2f(u.uDir, 0, 1 / set[0].h)); src = set[0];
  }
  const m = project([0, 4.6, 0]);
  pass(final, null, [main.t, half[0].t, quarter[0].t], u => {
    gl.uniform1i(u.uTex, 0); gl.uniform1i(u.uB1, 1); gl.uniform1i(u.uB2, 2); gl.uniform1f(u.uGlow, .36 + .42 * swell); gl.uniform3fv(u.uAura, THEME.aura);
    gl.uniform2f(u.uMid, m[0] * DPR / W, 1 - m[1] * DPR / H); gl.uniform1f(u.uAsp, cam.asp); gl.uniform1f(u.uRad, m[2] * 5.5 * DPR / H);
  });
}

function overlay(t) {
  const [, ty] = project([0, 8.05, 0]), [, by] = project([0, -4.05, .8]);
  const o = $("open"), c = $("close"), bouquet = clamp(1 - letter.morph * 5), L = $("letter");
  L.style.transform = `translate(-50%, ${min(project([0, 1.35, .9])[1], canvas.clientHeight - L.offsetHeight - 4)}px)`;
  c.style.opacity = bouquet;
  o.style.opacity = ease(ramp(t, 3.2, 4)) * (1 - ease(ramp(t, 7.4, 8.4))) * bouquet;
  o.style.transform = `translateY(${max(12, ty)}px) translateY(-50%)`;
  c.style.transform = `translateY(${min(canvas.clientHeight - c.offsetHeight - 6, by)}px)`;
  const n = Math.floor(clamp((t - TYPE_AT) / (TYPED - TYPE_AT || 1)) * [...CLOSING].length + 1e-6), done = t >= TYPED + .25;
  const s = [...CLOSING].slice(0, n).join(""); if ($("typed").textContent !== s) $("typed").textContent = s;
  $("caret").hidden = t < TYPE_AT - .4 || done; $("heart").toggleAttribute("hidden", !done);
  $("heart").style.opacity = CALM || (t - TYPED) % 1.1 < .7 ? 1 : .12;
  $("replay").classList.toggle("on", t > TYPED + 1.5);

  const a = ease(ramp(t, 3.7, 4.5)), k = project([.12, -.15, 1.0]), e = project([1.62, -1.62, 1.1]);
  const tag = $("tag"), z = e[2] / 85, sw = CALM ? 0 : sin(t * 1.5) * 2.2 + (1 - out(ramp(t, 3.7, 6))) * 22 * sin(t * 5);
  tag.style.opacity = bouquet * a * ease(clamp(cam.V[8] * 2.5 + .3)); // se oculta al ver el ramo por detrás
  $("card").setAttribute("transform", `translate(${e[0]} ${e[1]}) rotate(${25 + sw}) scale(${z})`);
  $("string").setAttribute("d", `M${k[0]} ${k[1]}Q${lerp(k[0], e[0], .4)} ${lerp(k[1], e[1], .62)} ${e[0]} ${e[1]}`);
}

// Si el equipo no llega a ~35 cuadros por segundo, baja la resolución por pasos.
let last = 0, slow = 0, count = 0;
function adapt(now) {
  const dt = now - last; last = now;
  if (dt > 400) return; // pestaña en segundo plano
  slow += dt;
  if (++count < 40) return;
  if (slow / count > 28 && quality > .5) quality = max(.5, quality * .8);
  slow = count = 0;
}
let t0 = null, started = FROZEN !== null, song = null;
function begin() {
  if (started) return;
  started = true; t0 = null; $("gate").classList.add("gone"); song.hide();
}
if (started) $("gate").remove();
else {
  song = createSong({ box: $("music"), mount: "player", ids: cfg.SONG_IDS, start: cfg.SONG_START, onTouched: begin });
  $("start").addEventListener("click", () => { song.play(); begin(); });
}
const END = TYPED + 2;
let prev = 0;
function frame(now) {
  t0 ??= now;
  const t = FROZEN ?? (started ? (now - t0) / 1000 : 0) + (CALM ? END : 0);
  adapt(now); resize();
  if (!drag.on) { drag.ty += drag.vy; drag.vy *= .95; drag.tp *= .985; } // gira 360° y sigue por inercia
  drag.yaw += (drag.ty - drag.yaw) * .12; drag.pitch += (drag.tp - drag.pitch) * .12;
  updateLetter(t, min(.1, (now - prev) / 1000)); prev = now;
  camera(t); render(t); overlay(t);
  requestAnimationFrame(frame);
}
$("replay").addEventListener("click", () => { t0 = null; letter.open = false; letter.morph = 0; zoom.tz = 1; zoom.tx = zoom.ty = 0; song?.restart(); });
canvas.addEventListener("webglcontextlost", e => e.preventDefault());
canvas.addEventListener("webglcontextrestored", () => location.reload());
requestAnimationFrame(frame);
