// Geometría del ramo. Cada punto es una letra con una posición inicial (a) y una final (b).
// Formato por vértice: a.xyz, b.xyz, rgb, glifo, orden de aparición (0..1).
export const STRIDE = 11;
export const CHARS = "abcdefghijklmnopqrstuvwxyz.:+*o'";
const FLOWER_WORDS = "liriolilypetalamorflor", PAPER_WORDS = "wrappaperfoldtissue", RIBBON_WORDS = "silkribbonbowtied", LEAF_WORDS = "leafstemgreen";
const { sin, cos, PI, abs, min, max, sqrt, pow, floor, round } = Math;
const lerp = (a, b, t) => a + (b - a) * t;
const mix = (a, b, t) => a.map((x, i) => lerp(x, b[i], t));
const rad = d => d * PI / 180;
const clamp = x => min(1, max(0, x));

export function rng(seed) { // mulberry32: mismo ramo en cada visita
  return () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}

export const THEMES = {
  pink:  { shadow: [.36, .01, .17], core: [1, .03, .38], mid: [1, .13, .48], outer: [1, .36, .62], rim: [1, .82, .90], aura: [.40, .02, .24] },
  red:   { shadow: [.28, .00, .02], core: [.95, .03, .10], mid: [1, .10, .17], outer: [1, .22, .27], rim: [1, .70, .68], aura: [.36, .01, .05] },
  white: { shadow: [.30, .22, .25], core: [1, .80, .84], mid: [1, .90, .91], outer: [.98, .95, .95], rim: [1, 1, 1], aura: [.24, .15, .20] },
};

class Mesh {
  constructor() { this.v = []; this.i = []; }
  point(a, b, col, word, k, ord) {
    this.v.push(...a, ...b, ...col, CHARS.indexOf(word[((k % word.length) + word.length) % word.length]), ord);
  }
  // Malla nu×nv; las letras van en los vértices y los triángulos forman el fondo oscuro que oculta lo de atrás.
  grid(nu, nv, f) {
    const base = this.v.length / STRIDE;
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) f(i / (nu - 1) * 2 - 1, j / (nv - 1), i, j);
    for (let j = 0; j < nv - 1; j++) for (let i = 0; i < nu - 1; i++) {
      const p = base + j * nu + i; this.i.push(p, p + 1, p + nu, p + 1, p + nu + 1, p + nu);
    }
  }
}

function profile(len, p0, p1, r0, v) { // integra la dirección del pétalo desde la base
  const a = rad(p0), k = rad(p1 - p0);
  return abs(k) < 1e-4 ? [r0 + len * v * sin(a), len * v * cos(a)]
    : [r0 + len * (cos(a) - cos(a + k * v)) / k, len * (sin(a + k * v) - sin(a)) / k];
}

// Lirio: 3 tépalos externos angostos + 3 internos anchos que se curvan hacia atrás, 6 estambres y un pistilo.
export function lily(T, step = .040) {
  const m = new Mesh(), R = rng(11);
  const put = (th, r, y, x) => [r * cos(th) - x * sin(th), y, r * sin(th) + x * cos(th)];
  for (let q = 0; q < 6; q++) {
    const inner = q % 2, th = q / 6 * 2 * PI + (R() - .5) * .14, W = inner ? .37 : .27, len = lerp(1.24, 1.36, R()) * (inner ? 1 : .98);
    const p1 = 118 + R() * 26, ph = R() * 6.28, twist = (R() - .5) * .16;
    const width = v => W * pow(sin(PI * min(1, .05 + .95 * pow(v, .88))), .72);
    const surf = (u, v) => {
      const w = width(v), [r, y] = profile(len, 22, p1, .05, v), phi = rad(lerp(22, p1, v));
      const k = .30 * u * u * w + .035 * u * u * sin(v * 17 + ph + u) * sin(PI * v) - (inner ? 0 : .025); // canal central y borde ondulado
      return put(th, r - cos(phi) * k, y + sin(phi) * k, u * w + twist * v * v);
    };
    const nu = round(2 * W / step) | 1, nv = round(len / (step * .9));
    m.grid(nu, nv, (u, v, i, j) => {
      const e = .02, A0 = surf(u, max(0, v - e)), A1 = surf(u, min(1, v + e)), B0 = surf(u - e, min(.97, v)), B1 = surf(u + e, min(.97, v));
      const A = A1.map((x, k) => x - A0[k]), B = B1.map((x, k) => x - B0[k]);
      const N = [A[1] * B[2] - A[2] * B[1], A[2] * B[0] - A[0] * B[2], A[0] * B[1] - A[1] * B[0]];
      const lam = abs(N[0] * -.25 + N[1] * .75 + N[2] * .6) / (Math.hypot(...N) + 1e-9);
      const [cr, cy] = profile(len * .92, 13, -13, .03, v); // capullo cerrado
      let col = mix(mix(T.core, T.mid, v), T.outer, pow(abs(u), 1.8) * .55);
      col = mix(col, T.rim, pow(abs(u), 5) * .8 + .25 * pow(v, 6));
      col = mix([.50, .62, .20], col, clamp(v * 6 - .15));               // garganta verdosa
      let sh = lerp(.30, 1.05, lam) * lerp(.35, 1, clamp(v * 2.6));
      if (abs(u) < .5 / nu * 2) sh *= .62;                                // nervadura
      if (v > .13 && v < .58 && abs(u) < .75 && R() < .13) { col = T.shadow; sh = 1.1; } // pecas
      m.point(put(th, cr * (1 - .25 * u * u), cy, u * width(v) * .42), surf(u, v), col.map(x => x * clamp(sh)), FLOWER_WORDS, i + j * 3 + q * 5, 0);
    });
  }
  const rod = (th, len, p0, p1, rr, n, colAt) => m.grid(5, n, (u, v, i, j) => {
    const [r, y] = profile(len, p0, p1, .03, v), a = u * PI, c = profile(len * .7, 3, 3, .01, v), k = typeof rr === "function" ? rr(v) : rr;
    m.point(put(th, c[0], c[1], 0), put(th, r + k * cos(a), y, k * sin(a)), colAt(v, a), FLOWER_WORDS, i + j, 0);
  });
  for (let q = 0; q < 6; q++) {
    const th = (q + .5) / 6 * 2 * PI + (R() - .5) * .2, len = lerp(.80, .92, R()), p1 = 44 + R() * 14;
    rod(th, len, 8, p1, .012, 26, v => mix([.45, .60, .30], [.95, .85, .80], v));
    const [tr, ty] = profile(len, 8, p1, .03, 1), [cr, cy] = profile(len * .7, 3, 3, .01, 1);
    m.grid(7, 9, (u, v, i, j) => { // antera atravesada en la punta
      const a = u * PI, k = .036 * sin(PI * lerp(.12, .88, v)), x = (v - .5) * .24, b = lerp(.6, 1.1, .5 + .5 * cos(a));
      m.point(put(th, cr, cy, 0), put(th, tr + k * cos(a), ty + k * sin(a) + .03, x), [.92 * b, .36 * b, .08 * b], FLOWER_WORDS, i + j, 0);
    });
  }
  rod(1.2, 1.06, 4, 20, v => .017 + .036 * pow(v, 14), 32, v => mix([.50, .68, .32], [.80, .92, .62], v));
  return m;
}

export function petal(T) { // pétalo suelto que cae
  const m = new Mesh();
  m.grid(8, 9, (u, v, i, j) => {
    const w = sin(PI * (.12 + .80 * v)) * .5, p = [u * w, (v - .5) * 1.1, .32 * (u * u * .6 + (v - .5) ** 2 * 1.6)];
    m.point(p, p, mix(T.core, T.outer, v * .7).map(x => x * lerp(.55, .95, v)), FLOWER_WORDS, i + j * 5, 0);
  });
  return m;
}

const scatter = (p, R, s) => [p[0] + (R() - .5) * s, p[1] + (R() - .5) * s, p[2] + (R() - .5) * s];

// Puntos de destino de la carta: un corazón y el título, en rejilla. Devuelve [x, y, z, brillo] por punto.
export function letterPoints(lines) {
  const out = [], K = 40, W = 8.2, H = 6.4, c = document.createElement("canvas"); c.width = W * K; c.height = H * K;
  const g = c.getContext("2d", { willReadFrequently: true });
  g.fillStyle = "#fff"; g.textAlign = "center"; g.textBaseline = "alphabetic";
  const font = s => { g.font = `800 ${s}px ui-rounded,"Arial Rounded MT Bold","Trebuchet MS",system-ui,sans-serif`; };
  font(100);
  const size = min(...lines.map(l => 100 * (W - .3) * K / g.measureText(l).width), 2.05 * K); font(size);
  lines.forEach((l, i) => g.fillText(l, c.width / 2, (3.75 + i * 1.95) * K));
  const px = g.getImageData(0, 0, c.width, c.height).data, step = .068;
  for (let y = 0; y < H; y += step) for (let x = 0; x < W; x += step) {
    const X = x - W / 2, hx = X / 1.05, hy = (1.05 - y) / 1.0 + .1; // corazón arriba
    const heart = pow(hx * hx + hy * hy - .62, 3) - hx * hx * hy * hy * hy < 0;
    if (!heart && px[(floor(y * K) * c.width + floor(x * K)) * 4 + 3] < 110) continue;
    const tone = heart ? .12 + .25 * clamp(hy) : lerp(.95, .30, clamp((y - 2.2) / 3.8));
    out.push([X, 7.9 - y, .9, tone], [X, 7.9 - y, .62, -1]); // cara y fondo, para que tenga volumen al girar
  }
  return out;
}

export const paperRadius = y => y < 0 ? .62 + .10 * -y : .62 + 2.75 * pow(clamp(y / 5.2), .78) - .25 * pow(clamp((y - 4.2) / 2.6), 2);

export function paper() {
  const m = new Mesh(), R = rng(21), nth = 150;
  for (let i = 0; i < nth; i++) {
    const th = i / nth * 2 * PI, back = .5 - .5 * sin(th); // sin(th)=1 es el frente
    const topY = lerp(3.1, 6.5, pow(back, .75)) + .16 * sin(th * 9);
    const pleat = .5 + .5 * cos(th * 25);
    for (let j = 0, n = round(topY / .115); j < n; j++) {
      const v = j / n, y = v * topY;
      if (R() > lerp(1, .50, pow(v, .8)) * lerp(.72, 1, pleat)) continue;
      const r = paperRadius(y) * (1 + .035 * cos(th * 25) * v);
      const p = [r * cos(th), y, r * sin(th) * .82];
      const b = lerp(.34, 1.25, pleat * .6 + .4 * pow(v, 3)) * lerp(1, .5, back) * lerp(.8, 1.1, R());
      m.point(scatter(p, R, 2.4), p, [b, b * .90, b * .92], PAPER_WORDS, i + j, v * .8 + R() * .2);
    }
    for (let j = 1; j < 30; j++) { // falda bajo el lazo
      const y = -j * .105, r = paperRadius(y) * (1 + .03 * cos(th * 25));
      if (R() < .12) continue;
      const b = lerp(.20, .80, pleat) * lerp(1, .6, back) * lerp(.7, 1.1, R()), p = [r * cos(th), y, r * sin(th) * .82];
      m.point(scatter(p, R, 1.6), p, [b, b * .88, b * .90], PAPER_WORDS, i * 3 + j, R() * .5 + j / 60);
    }
  }
  return m;
}

export function greens(flowers) {
  const m = new Mesh(), R = rng(5);
  const tube = (P, r, n) => m.grid(7, n, (u, v, i, j) => {
    const c = P(v), a = u * PI, p = [c[0] + r * cos(a), c[1], c[2] + r * sin(a)], b = lerp(.35, .95, .5 + .5 * sin(a + .5));
    m.point([p[0] * .2, p[1] * .2, p[2] * .2], p, [.04 * b, .27 * b, .15 * b], LEAF_WORDS, i + j * 2, v * .7);
  });
  const leaf = (c, s, ord) => {
    const ax = (R() - .5) * 1.3, ay = (R() - .5) * 1.5 + c[0] * .15, k = lerp(.7, 1.15, R());
    m.grid(8, 8, (u, v, i, j) => {
      const w = v * 2 - 1, x0 = u * sqrt(1 - w * w / 2), y0 = w * sqrt(1 - u * u / 2), z0 = .22 * (x0 * x0 + y0 * y0);
      const y1 = y0 * cos(ax) - z0 * sin(ax), z1 = y0 * sin(ax) + z0 * cos(ax);
      const p = [c[0] + s * (x0 * cos(ay) + z1 * sin(ay)), c[1] + s * y1, c[2] + s * (z1 * cos(ay) - x0 * sin(ay))];
      const e = (.40 + .6 * sqrt(clamp(x0 * x0 + y0 * y0))) * k * (abs(x0) < .12 ? 1.25 : 1);
      m.point([c[0] * .92, c[1] * .92, c[2] * .92], p, [.05 * e, .31 * e, .19 * e], LEAF_WORDS, i + j * 3, ord);
    });
  };
  for (const f of flowers) {
    const [x, y, z] = f.p;
    tube(v => [x * v * (.6 + .4 * v), y * v - .1, z * v], .07, 44);
  }
  for (let s = 0; s < 20; s++) { // ramas de eucalipto que siguen la silueta
    const side = s % 2 ? 1 : -1, k = floor(s / 2) / 9, th = PI / 2 + side * lerp(.35, 2.95, k);
    const top = lerp(3.3, 6.6, pow(k, .8)) + (R() - .5) * .3;
    const P = v => { const y = v * top, r = paperRadius(y) * lerp(.55, 1.05, v); return [r * cos(th), y, r * sin(th) * .8]; };
    tube(P, .035, 40);
    for (let q = 0; q < 7; q++) {
      const v = lerp(.58, 1.03, q / 6), c = P(v), o = q % 2 ? 1 : -1;
      leaf([c[0] + o * .20 * abs(sin(th)) + (R() - .5) * .12, c[1] + (R() - .5) * .16, c[2] + (R() - .5) * .2], lerp(.21, .29, R()), clamp(.35 + .6 * v * R()));
    }
  }
  return m;
}

export function ribbon() {
  const m = new Mesh(), Z = .82;
  const shade = (u, v, g) => { const b = g * (abs(u) > .8 ? 1.05 : .74 + .14 * sin(v * 9 + u * 2)); return [b, b * .95, b * .94]; };
  for (const s of [-1, 1]) {
    m.grid(9, 92, (u, v, i, j) => { // lazada en forma de lágrima
      const C = v => { const a = 2 * PI * v, x = 2.05 * (1 - cos(a)) / 2, y = .74 * sin(a) * pow(sin(a / 2), .9); return [x, y]; };
      const vv = lerp(.015, .985, v), c = C(vv), d0 = C(vv - .01), d1 = C(vv + .01), l = Math.hypot(d1[0] - d0[0], d1[1] - d0[1]) + 1e-6;
      const nx = -(d1[1] - d0[1]) / l, ny = (d1[0] - d0[0]) / l, w = .22 * lerp(.5, 1, sin(PI * v)) * u;
      const x = c[0] + nx * w * .8, y = c[1] + ny * w * .8, rot = .17 - (s > 0 ? .32 : 0);
      const p = [s * (x * cos(rot) - y * sin(rot)), x * sin(rot) + y * cos(rot), Z + .22 * sin(PI * v) + (v < .5 ? 1 : -1) * .14 * sin(PI * v) + w * .7];
      m.point([0, 0, Z], p, shade(u, v, lerp(.72, 1, abs(cos(PI * v)))), RIBBON_WORDS, i * 3 + j, v * .8);
    });
    m.grid(9, 78, (u, v, i, j) => { // cola
      const x = s * (.10 + 1.18 * pow(v, .85)) * (s > 0 ? .92 : 1.05), len = s > 0 ? 3.75 : 3.5;
      const p = [x + u * lerp(.13, .24, min(1, v * 3)), -v * len - (v > .97 ? u * s * -.08 : 0) - .04 * u * s, Z + .12 * sin(PI * v * 1.6) + .05];
      m.point([0, 0, Z], p, shade(u, v, lerp(1, .78, v)), RIBBON_WORDS, i * 3 + j, .25 + v * .75);
    });
  }
  m.grid(13, 9, (u, v, i, j) => { // nudo
    const a = u * 1.5, b = (v - .5) * 2.4, p = [.30 * sin(a), .25 * sin(b), Z + .12 + .26 * cos(a) * cos(b)];
    m.point([0, 0, Z], p, shade(u, v, 1), RIBBON_WORDS, i + j * 2, .2);
  });
  return m;
}
