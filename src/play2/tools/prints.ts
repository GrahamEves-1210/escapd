// A fingerprint, drawn from its code (the shared core's puzzles/prints.ts: "loop right scar 4821"): ridges
// as the level lines of a field over the fingertip, so the same code is the same print stroke for stroke,
// on a ten-print card, on a calling card, and coming up under the brush.
//
//   arch:  ridges run across, rising into a hill in the middle, leaning to its flow's side;
//   loop:  ridges come in from one side, turn round a core and go back out the side they came from
//          (the flow: the side the loop opens to);
//   whorl: ridges turn round and round a centre, a spiral winding the flow's way.
// Around the pattern the ridges arch over the dome of the tip and lie flat at its foot. The mark is the
// thing that singles one finger out: a scar, a pale line across the ridges; a break, a round gap where they
// stop short; an edge, a corner of the tip that isn't there. Ridges end now and then where real ones do.
//
// Pure (no renderer): paths are SVG path data in the print's own box, w wide and h = w * ASPECT tall, for
// react-native-svg and Skia (Skia.Path.MakeFromSVGString) alike.
import { type ObjectType, parsePrint, type Print, PRINT_FLOWS, PRINT_MARKS, PRINT_PATTERNS } from "@/engine/v2";

export { parsePrint, type Print };
/** A fingertip is taller than it is wide. */
export const ASPECT = 1.28;
/** Ridges across the tip's width. */
const RIDGES = 19;

export interface PrintArt {
  w: number;
  h: number;
  /** The ridges (stroked, round caps). */
  ridges: string;
  /** How thick a ridge is drawn. */
  stroke: number;
  /** The fingertip's outline (closed; what the ridges are clipped to). */
  outline: string;
  /** A scar: a pale line across the ridges (stroked `scarWidth` wide, in the ground's colour). */
  scar?: string;
  scarWidth?: number;
  /** A break: a round gap in the ridges. */
  pit?: { x: number; y: number; r: number };
  /** Where the mark is (for a screen reader's label and the dust's fall), in the box. */
  mark: { x: number; y: number };
}

/** Seeded [0, 1) (mulberry32). */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** The tip in unit space (x -1..1 across, y -ASPECT..ASPECT down): a dome over a squarer foot, a corner cut for "edge". */
function shape(p: Print) {
  const r = seeded(p.seed * 7 + 3);
  const side = r() < 0.5 ? -1 : 1;
  // A missing edge: a chord off one top corner, at a slant.
  const cut = p.mark === "edge" ? { side, at: 0.6 + r() * 0.1, tilt: 0.6 + r() * 0.45 } : null;
  const inside = (x: number, y: number) => {
    const top = y < 0;
    const a = 0.94, b = top ? ASPECT * 0.97 : ASPECT * 0.9, n = top ? 2.15 : 3.2;
    if (Math.abs(x / a) ** n + Math.abs(y / b) ** n > 1) return false;
    // The cut: past the line through (side * at, -0.25) leaning up and out.
    if (cut && (x * cut.side - cut.at) + (-y - 0.15) * cut.tilt > 0) return false;
    return true;
  };
  return { inside, cut };
}

/** The ridge field at a point, its level lines the ridges: the pattern near its core, arches over the dome. */
function fieldOf(p: Print) {
  const r = seeded(p.seed);
  const f = p.flow === "right" ? 1 : -1;
  const s = 2 / RIDGES;
  // The core sits a little above the middle, off to the side its pattern leans from.
  const cx = (r() - 0.5) * 0.16 - f * (p.pattern === "loop" ? 0.16 : 0), cy = -0.12 + (r() - 0.5) * 0.14;
  const wob = [r() * 6.28, r() * 6.28, r() * 6.28];
  const wobble = (x: number, y: number) =>
    0.03 * Math.sin(1.7 * x + 2.3 * y + wob[0]) + 0.02 * Math.sin(3.1 * x - 1.3 * y + wob[1]) + 0.01 * Math.sin(5.3 * y + 0.7 * x + wob[2]);
  // Arches over everything: flat at the foot, rising over the middle and domed over the top (gently, so the
  // ridges keep their spacing).
  const lean = p.pattern === "arch" ? f * 0.24 : 0;
  const hill = p.pattern === "arch" ? 0.5 : 0.28;
  const arch = (x: number, y: number) =>
    y - hill * Math.exp(-((x - lean * smooth(1.3, -0.4, y)) ** 2) / (p.pattern === "arch" ? 0.32 : 0.6)) * smooth(1.5, -1.3, y) + 0.22 * x * x * smooth(0.6, -1.4, y);
  // A loop: distance to a ray from the core out to the open side, slanting down: hairpins round the core,
  // their legs running out to that side.
  const dx = f, dy = 0.32, dl = Math.hypot(dx, dy);
  const ux = dx / dl, uy = dy / dl;
  const ray = (x: number, y: number) => {
    const px = x - cx, py = y - cy;
    const t = Math.max(0, px * ux + py * uy);
    return Math.hypot(px - t * ux, py - t * uy);
  };
  // A whorl: an elliptical spiral, one ridge further out per turn. (`ref`: the angle to unwrap against.)
  const spiral = (x: number, y: number, ref: number) => {
    const px = x - cx, py = (y - cy) / 1.15;
    let th = Math.atan2(py, px) * f;
    while (th - ref > Math.PI) th -= 2 * Math.PI;
    while (th - ref < -Math.PI) th += 2 * Math.PI;
    return Math.hypot(px, py) + (s * th) / (2 * Math.PI);
  };
  const radius = (x: number, y: number) => Math.hypot(x - cx, (y - cy) / 1.15);
  // How far the pattern reaches: about five ridges round its core.
  const reach = p.pattern === "whorl" ? 5.4 * s : 4.6 * s;
  const base = arch(cx, cy);
  const at = (x: number, y: number, ref: number) => {
    if (p.pattern === "arch") return arch(x, y) + wobble(x, y);
    const d = p.pattern === "loop" ? ray(x, y) : radius(x, y);
    const w = smooth(reach + 2.2 * s, reach - 0.4 * s, d);
    const core = p.pattern === "loop" ? d : spiral(x, y, ref);
    // Outside it the arches: rising away from the core above it, lying flat below, so the pattern's outer
    // ridges become the arches over it and a delta forms where the two meet.
    // (Its seam runs out with the loop's legs, sloping down to the open side.)
    const z = p.pattern === "loop" ? f * (x - cx) : 0;
    const g = arch(x, y) - base - (uy / ux) * f * 0.5 * (z + Math.sqrt(z * z + 0.01));
    return w * core + (1 - w) * Math.sqrt(g * g + 0.003) + wobble(x, y);
  };
  const angle = (x: number, y: number) => Math.atan2((y - cy) / 1.15, x - cx) * f;
  return { at, angle, s, cx, cy };
}

const cache = new Map<string, PrintArt>();

/** The print of `code` drawn `w` wide (null: not a print's code). */
export function printArt(code: string, w: number): PrintArt | null {
  const key = `${code}@${Math.round(w)}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const p = parsePrint(code);
  if (!p) return null;
  const art = draw(p, w);
  if (cache.size > 40) cache.clear();
  cache.set(key, art);
  return art;
}

function draw(p: Print, w: number): PrintArt {
  const h = w * ASPECT;
  const { inside, cut } = shape(p);
  const field = fieldOf(p);
  const r = seeded(p.seed * 13 + 5);
  // Unit space (x -1..1, y -ASPECT..ASPECT) to the box.
  const X = (x: number) => ((x + 1) / 2) * w, Y = (y: number) => ((y + ASPECT) / (2 * ASPECT)) * h;
  const N = 84, M = Math.round(N * ASPECT);
  const gx = (i: number) => -1 + (2 * i) / N, gy = (j: number) => -ASPECT + (2 * ASPECT * j) / M;

  // Marching squares over every level at once; segments keyed by the cell edges they join, then chained.
  const s = field.s;
  const segs: [string, string, number, number, number, number][] = [];
  for (let j = 0; j < M; j++) for (let i = 0; i < N; i++) {
    const xs = [gx(i), gx(i + 1), gx(i + 1), gx(i)], ys = [gy(j), gy(j), gy(j + 1), gy(j + 1)];
    if (!xs.some((x, k) => inside(x, ys[k]))) continue;
    const ref = field.angle((xs[0] + xs[2]) / 2, (ys[0] + ys[2]) / 2);
    const v = xs.map((x, k) => field.at(x, ys[k], ref) / s);
    const lo = Math.floor(Math.min(...v)), hi = Math.floor(Math.max(...v));
    for (let L = lo + 1; L <= hi; L++) {
      // Each edge the level crosses: where along it, and its id (shared with the neighbouring cell).
      const ids = [`h${i},${j}`, `v${i + 1},${j}`, `h${i},${j + 1}`, `v${i},${j}`];
      const pts: { id: string; x: number; y: number }[] = [];
      for (let k = 0; k < 4; k++) {
        const a = v[k], b = v[(k + 1) % 4];
        if ((a < L) === (b < L)) continue;
        const t = (L - a) / (b - a);
        pts.push({ id: `${ids[k]}:${L}`, x: xs[k] + (xs[(k + 1) % 4] - xs[k]) * t, y: ys[k] + (ys[(k + 1) % 4] - ys[k]) * t });
      }
      for (let k = 0; k + 1 < pts.length; k += 2) segs.push([pts[k].id, pts[k + 1].id, pts[k].x, pts[k].y, pts[k + 1].x, pts[k + 1].y]);
    }
  }
  // Chain segments into ridges.
  const ends = new Map<string, number[]>();
  segs.forEach((g, n) => { for (const id of [g[0], g[1]]) { const e = ends.get(id); if (e) e.push(n); else ends.set(id, [n]); } });
  const used = new Uint8Array(segs.length);
  const lines: { x: number; y: number }[][] = [];
  for (let n = 0; n < segs.length; n++) {
    if (used[n]) continue;
    used[n] = 1;
    const line = [{ x: segs[n][2], y: segs[n][3] }, { x: segs[n][4], y: segs[n][5] }];
    for (const dir of [1, 0]) {
      let id = dir ? segs[n][1] : segs[n][0];
      for (;;) {
        const next = (ends.get(id) ?? []).find((m) => !used[m]);
        if (next === undefined) break;
        used[next] = 1;
        const g = segs[next];
        const forward = g[0] === id;
        const pt = forward ? { x: g[4], y: g[5] } : { x: g[2], y: g[3] };
        if (dir) line.push(pt); else line.unshift(pt);
        id = forward ? g[1] : g[0];
      }
    }
    lines.push(line);
  }

  // The mark's place: near the pattern, off its very centre.
  const mx = field.cx + (r() - 0.5) * 0.7, my = field.cy + 0.25 + r() * 0.45;
  const scarAngle = (r() - 0.5) * 1.3 + (r() < 0.5 ? 0 : Math.PI / 2) * 0.6;
  const scarLen = 1.0 + r() * 0.3;
  const pitR = 1.9 * s;
  const scarW = 1.25 * s;
  const gap = (x: number, y: number) => {
    if (p.mark === "break") return Math.hypot(x - mx, y - my) < pitR;
    if (p.mark === "scar") {
      const ca = Math.cos(scarAngle), sa = Math.sin(scarAngle);
      const along = (x - mx) * ca + (y - my) * sa, across = -(x - mx) * sa + (y - my) * ca + 0.06 * Math.sin(along * 4);
      return Math.abs(along) < scarLen / 2 && Math.abs(across) < scarW / 2;
    }
    return false;
  };

  // Ridges out to the tip's edge, broken where the mark is and now and then where real ridges end.
  const out: string[] = [];
  const f1 = (v: number) => (Math.round(v * 10) / 10).toString();
  for (const line of lines) {
    let run: string[] = [];
    let since = 0;
    const flush = () => { if (run.length > 1) out.push(`M${run.join("L")}`); run = []; };
    for (let k = 0; k < line.length; k++) {
      const q = line[k];
      const ok = inside(q.x, q.y) && !gap(q.x, q.y);
      since++;
      // A ridge ending: a short gap, rarely (about one per three ridges).
      if (ok && since > 14 && r() < 0.012) { flush(); since = -3; continue; }
      if (!ok || since < 0) { flush(); continue; }
      run.push(`${f1(X(q.x))} ${f1(Y(q.y))}`);
    }
    flush();
  }

  // The outline, traced round the shape.
  const outline: string[] = [];
  for (let k = 0; k <= 96; k++) {
    const t = (k / 96) * Math.PI * 2;
    let lo = 0, hi = 1.6;
    const dx = Math.cos(t), dy = Math.sin(t);
    for (let it = 0; it < 22; it++) { const m = (lo + hi) / 2; if (inside(dx * m, dy * m)) lo = m; else hi = m; }
    outline.push(`${f1(X(dx * lo))} ${f1(Y(dy * lo))}`);
  }
  const art: PrintArt = {
    w, h, ridges: out.join(""), stroke: Math.max(0.7, (w / RIDGES) * 0.42), outline: `M${outline.join("L")}Z`,
    mark: { x: X(mx), y: Y(my) },
  };
  if (p.mark === "scar") {
    const ca = Math.cos(scarAngle), sa = Math.sin(scarAngle), L = scarLen / 2;
    const pts = Array.from({ length: 9 }, (_, k) => {
      const a = -L + (2 * L * k) / 8;
      const off = -0.06 * Math.sin(a * 4);
      return `${f1(X(mx + a * ca - off * sa))} ${f1(Y(my + a * sa + off * ca))}`;
    });
    art.scar = `M${pts.join("L")}`;
    art.scarWidth = (scarW / 2) * w;
  }
  if (p.mark === "break") art.pit = { x: X(mx), y: Y(my), r: (pitR / 2) * w };
  if (p.mark === "edge" && cut) art.mark = { x: X(cut.side * (cut.at + 0.12)), y: Y(-0.75) };
  return art;
}

/** For a screen reader: what the print shows, in plain words (the eye sees it drawn). */
export function printLabel(code: string): string {
  const p = parsePrint(code);
  if (!p) return "a fingerprint";
  const pattern = p.pattern === "loop" ? `a loop opening to the ${p.flow}` : p.pattern === "whorl" ? `a whorl turning ${p.flow === "right" ? "clockwise" : "anticlockwise"}` : `an arch leaning ${p.flow}`;
  const mark = p.mark === "scar" ? "a scar across it" : p.mark === "break" ? "a round break in the ridges" : `the ${seeded(p.seed * 7 + 3)() < 0.5 ? "left" : "right"} top edge missing`;
  return `${pattern}, ${mark}`;
}

/** Codes are the core's (kept here so a test can walk every kind). */
export const KINDS = { patterns: PRINT_PATTERNS, flows: PRINT_FLOWS, marks: PRINT_MARKS };

/** What the surface is, by the room object's type, and which powder shows on it. */
export type Surface = "glass" | "ceramic" | "brass" | "bakelite" | "wood" | "steel";
const SURFACE_OF: Partial<Record<ObjectType, Surface>> = {
  bottle: "glass", mirror: "glass", framed_picture: "glass", vase: "glass", wall_clock: "glass",
  mug: "ceramic", figurine: "ceramic", globe: "ceramic",
  desk_lamp: "brass", floor_lamp: "brass", trophy: "brass", alarm_clock: "brass", door: "brass",
  telephone: "bakelite", radio: "bakelite", typewriter: "bakelite", record_player: "bakelite", keyboard_instrument: "bakelite",
  desk: "wood", table: "wood", side_table: "wood", nightstand: "wood", coffee_table: "wood", dresser: "wood", cabinet: "wood",
  sideboard: "wood", chest: "wood", trunk: "wood", tv_stand: "wood",
  safe: "steel", filing_cabinet: "steel", toolbox: "steel", suitcase: "steel",
};
export const surfaceOf = (type: ObjectType | undefined): Surface => (type && SURFACE_OF[type]) || "wood";
/** Grey powder on a dark surface, black on a light one. */
export const powderFor = (s: Surface): "black" | "grey" => (s === "bakelite" || s === "wood" || s === "steel" ? "grey" : "black");
export const POWDER = { black: "#1B1716", grey: "#DAD6CC" } as const;
/** The lift card: white under black powder, black under grey. */
export const LIFT_CARD = { black: "#F4F1EA", grey: "#191617" } as const;
