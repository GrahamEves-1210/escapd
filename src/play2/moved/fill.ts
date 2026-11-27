// The moved thing's pixels (puzzles/moved.ts), worked out once per room on the device from the player's own
// photo: pure TypeScript over RGBA bytes, so it runs the same in the app and in Jest. Given a crop of the
// photo round where the thing really stands and where it was put (bake.ts reads it):
//
//   piece  the thing itself, lifted out of the photo along its outline (or a soft rounded box), its edge
//          feathered a pixel: what is drawn where it was put, and what the player drags home.
//   patch  where it stood with the thing painted out: each row of the hole stretched across from the
//          surface either side of it (a shelf's edge and its wood run on through), a picture's wall from
//          whichever way across is shorter, a little of a smooth membrane fill under both; then the surface's
//          own texture mirrored in from beside the hole, so the fill has the photo's grain and the wood its
//          lines, never a smear. Over it the clean patch: a standing thing's footprint in the dust (an oval
//          under a round thing, a rounded rectangle under a box or a stack of books), or the paler shape on
//          the wall where a picture always hung, with its nail (a poster: its four pin holes). Lighter than
//          what's round it, with a fine darker edge where the dust stopped. Outside the hole every pixel is
//          the photo's own; only the alpha falls off, so the patch has no edge.
import { pushPullFill } from "@/game/inpaint";

export interface Pt {
  x: number;
  y: number;
}
/** A rectangle in the crop's pixels. */
export interface PxRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** What a footprint is under a thing: round things stand on an oval, boxy ones on a rounded rectangle. */
export type Footing = "round" | "square";
/** How a thing with no outline is cut out of its box. */
export type Cut = "soft" | "square" | "round";
/** What a hung thing leaves on the wall besides its paler shape. */
export type Fixing = "nail" | "pins" | "none";

export interface MovedFillInput {
  /** The crop, RGBA, row by row (unpremultiplied). */
  data: Uint8Array;
  width: number;
  height: number;
  /** The thing's box in the crop. */
  box: PxRect;
  /** Its outline in the crop (closed), when it has one worth using; else it is cut by `cut`. */
  outline?: Pt[] | null;
  /**
   * With no outline: a picture, a box or a stack of books is cut along its box (corners barely rounded), a
   * clock's face as the oval in it, anything else as a soft rounded box.
   */
  cut?: Cut;
  variant: "stood" | "hung";
  footing?: Footing;
  fixing?: Fixing;
  /** Seeds the fallback grain, so a room's patch is the same every time. */
  seed: number;
  /** Where it was put, from where it stands (crop pixels): it takes on the light there (relit). */
  shift?: { dx: number; dy: number };
}

export interface MovedFill {
  /** The patch: the whole crop, RGBA, opaque over the hole, clear past its feather. */
  patch: Uint8Array;
  /** The thing, cut out: its own pixels, alpha its outline (feathered), in `rect` of the crop. */
  piece: { data: Uint8Array; rect: PxRect };
  /** The same, relit where it was put (`shift`); the piece itself when it wasn't given. */
  lit: Uint8Array;
  /** Where it stands on its shelf (crop pixels): the middle and the bottom of its foot, and how wide that is. */
  foot: { x: number; y: number; w: number };
  /** The clean patch, for tests: how much each pixel of the crop is inside it (0..1). */
  clean: Float32Array;
  /** The light where it was put over the light where it stands, per channel, at its left and right edges. */
  relight: { left: [number, number, number]; right: [number, number, number] };
}

/** How the patch is made: all fractions of the thing's own box unless they say otherwise. */
export const MOVED_FILL = {
  /** The hole: the thing grown by this (its edge, its rim of light) ... */
  grow: 0.035,
  growHung: 0.075,
  /** ... and at least this many pixels. */
  growMin: 2,
  /** A standing thing's own shadow on its shelf goes too: the hole reaches this far below its foot. */
  shadowBelow: 0.05,
  /** The membrane fill's share of the base under the stretched rows. */
  membrane: 0.15,
  /** The surface's texture mirrored in, at this strength. */
  detail: 0.9,
  /** Fallback grain, at most this (0..255). */
  maxGrain: 12,
  /** The clean patch: this much lighter (of the way to white), a little richer in colour. */
  lighter: { stood: 0.11, hung: 0.07 },
  richer: 1.12,
  /** The fine edge where the dust stopped: this much darker. */
  edge: { stood: 0.2, hung: 0.12 },
  /** A footprint's depth on the shelf, as a share of its width (a shelf seen a little from above). */
  depth: 0.26,
  /** A soft rounded box (no outline): inset and corner radius, of the box's smaller side. */
  inset: 0.04,
  corner: 0.18,
} as const;

// ---------------------------------------------------------------------------
// Coverage: shapes rasterised, anti-aliased (exact across, three samples down each pixel)
// ---------------------------------------------------------------------------
/** How much of each pixel (0..1) a closed polygon covers. */
export function polygonCoverage(width: number, height: number, poly: readonly Pt[]): Float32Array {
  const cov = new Float32Array(width * height);
  const n = poly.length;
  if (n < 3) return cov;
  const SUB = 3;
  const xs: number[] = [];
  for (let y = 0; y < height; y++) {
    for (let s = 0; s < SUB; s++) {
      const yy = y + (s + 0.5) / SUB;
      xs.length = 0;
      for (let i = 0; i < n; i++) {
        const a = poly[i], b = poly[(i + 1) % n];
        if ((a.y <= yy && b.y > yy) || (b.y <= yy && a.y > yy)) xs.push(a.x + ((yy - a.y) / (b.y - a.y)) * (b.x - a.x));
      }
      xs.sort((p, q) => p - q);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const x0 = Math.max(0, xs[k]), x1 = Math.min(width, xs[k + 1]);
        if (x1 <= x0) continue;
        const i0 = Math.floor(x0), i1 = Math.min(width - 1, Math.floor(x1 - 1e-9));
        const row = y * width;
        if (i0 === i1) {
          cov[row + i0] += (x1 - x0) / SUB;
          continue;
        }
        cov[row + i0] += (i0 + 1 - x0) / SUB;
        for (let i = i0 + 1; i < i1; i++) cov[row + i] += 1 / SUB;
        cov[row + i1] += (x1 - i1) / SUB;
      }
    }
  }
  for (let i = 0; i < cov.length; i++) if (cov[i] > 1) cov[i] = 1;
  return cov;
}

/** A rounded rectangle as a polygon (corners of `r`). */
export function roundedRect(r: PxRect, radius: number, steps = 6): Pt[] {
  const k = Math.max(0, Math.min(radius, r.w / 2, r.h / 2));
  const out: Pt[] = [];
  const corners: [number, number, number][] = [
    [r.x + r.w - k, r.y + k, -Math.PI / 2], [r.x + r.w - k, r.y + r.h - k, 0], [r.x + k, r.y + r.h - k, Math.PI / 2], [r.x + k, r.y + k, Math.PI],
  ];
  for (const [cx, cy, a0] of corners) {
    for (let i = 0; i <= steps; i++) {
      const a = a0 + (i / steps) * (Math.PI / 2);
      out.push({ x: cx + Math.cos(a) * k, y: cy + Math.sin(a) * k });
    }
  }
  return out;
}

/** An ellipse as a polygon. */
export function ellipse(cx: number, cy: number, rx: number, ry: number, steps = 40): Pt[] {
  return Array.from({ length: steps }, (_, i) => {
    const a = (i / steps) * Math.PI * 2;
    return { x: cx + Math.cos(a) * rx, y: cy + Math.sin(a) * ry };
  });
}

/** Coverage grown by `r` pixels (a square max filter, run across then down). */
export function grow(cov: Float32Array, width: number, height: number, r: number): Float32Array {
  const k = Math.max(0, Math.round(r));
  if (!k) return new Float32Array(cov);
  const tmp = new Float32Array(cov.length);
  const out = new Float32Array(cov.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let m = 0;
      for (let d = -k; d <= k; d++) {
        const xx = x + d;
        if (xx >= 0 && xx < width && cov[y * width + xx] > m) m = cov[y * width + xx];
      }
      tmp[y * width + x] = m;
    }
  }
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let m = 0;
      for (let d = -k; d <= k; d++) {
        const yy = y + d;
        if (yy >= 0 && yy < height && tmp[yy * width + x] > m) m = tmp[yy * width + x];
      }
      out[y * width + x] = m;
    }
  }
  return out;
}

/** A box blur of radius `r` over a single channel (edges clamped to what's there). */
function blur1(src: Float32Array, width: number, height: number, r: number): Float32Array {
  if (r <= 0) return new Float32Array(src);
  const tmp = new Float32Array(src.length), out = new Float32Array(src.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let s = 0, c = 0;
      for (let d = -r; d <= r; d++) {
        const xx = x + d;
        if (xx >= 0 && xx < width) { s += src[y * width + xx]; c++; }
      }
      tmp[y * width + x] = s / c;
    }
  }
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let s = 0, c = 0;
      for (let d = -r; d <= r; d++) {
        const yy = y + d;
        if (yy >= 0 && yy < height) { s += tmp[yy * width + x]; c++; }
      }
      out[y * width + x] = s / c;
    }
  }
  return out;
}

/**
 * The photo blurred over its known pixels only (a normalised box blur of radius `r`): RGB floats, 0 where
 * nothing known is near. What a hole's edge colour is read from, and what its neighbours' texture is.
 */
function knownBlur(data: Uint8Array, known: Uint8Array, width: number, height: number, r: number): Float32Array {
  const n = width * height;
  const out = new Float32Array(n * 3);
  const chan = new Float32Array(n);
  const wt = new Float32Array(n);
  for (let i = 0; i < n; i++) wt[i] = known[i];
  const w = blur1(wt, width, height, r);
  for (let c = 0; c < 3; c++) {
    for (let i = 0; i < n; i++) chan[i] = known[i] ? data[i * 4 + c] : 0;
    const b = blur1(chan, width, height, r);
    for (let i = 0; i < n; i++) out[i * 3 + c] = w[i] > 1e-6 ? b[i] / w[i] : 0;
  }
  return out;
}

/** mulberry32: a room's grain is the same every time. */
function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clampByte = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : Math.round(v));

// ---------------------------------------------------------------------------
// The fill
// ---------------------------------------------------------------------------
/** The thing's own coverage in the crop: its outline, or a soft rounded box when it has none. */
export function thingCoverage(input: Pick<MovedFillInput, "width" | "height" | "box" | "outline" | "cut">): Float32Array {
  const { width, height, box } = input;
  if (input.outline && input.outline.length >= 3) return polygonCoverage(width, height, input.outline);
  const s = Math.min(box.w, box.h);
  // (The room's box is a little bigger than the thing: a picture's is cut a hair inside it.)
  if (input.cut === "square") {
    const k = s * 0.012;
    return polygonCoverage(width, height, roundedRect({ x: box.x + k, y: box.y + k, w: box.w - 2 * k, h: box.h - 2 * k }, s * 0.03, 2));
  }
  if (input.cut === "round") return polygonCoverage(width, height, ellipse(box.x + box.w / 2, box.y + box.h / 2, box.w * 0.485, box.h * 0.485, 64));
  const inset = s * MOVED_FILL.inset;
  const r = { x: box.x + inset, y: box.y + inset, w: box.w - 2 * inset, h: box.h - 2 * inset };
  // Softened: a rounded box with no outline is cut with a feathered edge (a pixel or two of it).
  return blur1(polygonCoverage(width, height, roundedRect(r, s * MOVED_FILL.corner)), width, height, Math.max(1, Math.round(s * 0.012)));
}

/** The foot of a standing thing: the bottom of its shape, its middle and its width there (crop pixels). */
export function footOf(cov: Float32Array, width: number, height: number, box: PxRect): { x: number; y: number; w: number } {
  let bottom = -1;
  for (let y = height - 1; y >= 0 && bottom < 0; y--) {
    for (let x = 0; x < width; x++) if (cov[y * width + x] > 0.5) { bottom = y; break; }
  }
  if (bottom < 0) return { x: box.x + box.w / 2, y: box.y + box.h, w: box.w * 0.8 };
  const band = Math.max(2, Math.round(box.h * 0.07));
  let xl = width, xr = -1;
  for (let y = Math.max(0, bottom - band); y <= bottom; y++) {
    for (let x = 0; x < width; x++) {
      if (cov[y * width + x] > 0.5) { if (x < xl) xl = x; if (x > xr) xr = x; }
    }
  }
  return { x: (xl + xr + 1) / 2, y: bottom + 1, w: Math.max(2, xr - xl + 1) };
}

/** Runs a worker made of steps to its end, at once. */
function run<T>(steps: Generator<void, T>): T {
  for (;;) {
    const r = steps.next();
    if (r.done) return r.value;
  }
}

/** The thing painted out of the crop, its clean patch over it, and the thing itself cut out. */
export function movedFill(input: MovedFillInput): MovedFill {
  return run(movedSteps(input));
}

/**
 * The same, a step at a time, `pause` awaited between steps (on the device: the JS thread's idle moments), so
 * the work never holds up a frame for long.
 */
export async function movedFillAsync(input: MovedFillInput, pause: () => Promise<void>): Promise<MovedFill> {
  const steps = movedSteps(input);
  for (;;) {
    const r = steps.next();
    if (r.done) return r.value;
    await pause();
  }
}

function* movedSteps(input: MovedFillInput): Generator<void, MovedFill> {
  const { data, width, height, box, variant } = input;
  const n = width * height;
  const F = MOVED_FILL;
  const thing = thingCoverage(input);
  yield;

  // The hole: the thing grown a little (its edge, its rim of light), and a standing thing's shadow under its foot.
  // (A picture casts its shadow on the wall a little way out from its edge: that goes too.)
  let holeCov = grow(thing, width, height, Math.max(F.growMin, Math.min(box.w, box.h) * (variant === "hung" ? F.growHung : F.grow)));
  const at = footOf(thing, width, height, box);
  // (With no outline the foot is the box's own width: a round thing's is narrower than that.)
  const outlined = !!input.outline && input.outline.length >= 3;
  const foot = { ...at, w: outlined ? at.w : at.w * (input.footing === "square" ? 0.92 : 0.62) };
  if (variant === "stood") {
    const below = Math.max(2, Math.round(box.h * F.shadowBelow));
    const shifted = new Float32Array(n);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        let m = holeCov[y * width + x];
        for (let d = 1; d <= below && y - d >= 0; d++) m = Math.max(m, holeCov[(y - d) * width + x]);
        shifted[y * width + x] = m;
      }
    }
    // Its shadow on the shelf spreads past its foot either side: that goes too.
    const depth = Math.max(3, Math.min(foot.w * F.depth, box.h * 0.3));
    const pool = polygonCoverage(width, height, ellipse(foot.x, foot.y - depth * 0.3, foot.w * 0.85, Math.max(3, depth * 0.95)));
    for (let i = 0; i < n; i++) if (pool[i] > shifted[i]) shifted[i] = pool[i];
    holeCov = shifted;
  }
  const hole = new Uint8Array(n);
  for (let i = 0; i < n; i++) hole[i] = holeCov[i] > 0.02 ? 1 : 0;
  yield;
  // The hole as a smooth membrane fills it (push-pull): what both fills below start from.
  const membrane = pushPullFill(data, width, height, hole);
  yield;

  // The surface cloned in from beside the hole (along its shelf; a wall's from beside, above or below), at the
  // shift where it best meets the hole's edge, and blended into the edge; where nothing beside it fits, each
  // row stretched across from its two sides with the surface's texture mirrored in (below).
  const cloned = yield* cloneSteps(data, width, height, hole, variant, membrane);
  yield;
  const out = cloned ?? stretchFill(data, width, height, hole, holeCov, variant, input.seed, membrane);
  yield;
  return finish(input, out, thing, hole, foot);
}

/**
 * The hole filled from a copy of the photo shifted beside it: the shift whose copy best matches the ring round
 * the hole (and isn't busier inside than that ring: never books cloned onto a bare wall), then the difference
 * along the ring spread smoothly over the hole, so the copy meets the photo without a seam (a cheap Poisson
 * blend). Null when no shift has the room or none fits well enough.
 */
export function cloneFill(data: Uint8Array, width: number, height: number, hole: Uint8Array, variant: "stood" | "hung"): Uint8Array | null {
  return run(cloneSteps(data, width, height, hole, variant, pushPullFill(data, width, height, hole)));
}

function* cloneSteps(data: Uint8Array, width: number, height: number, hole: Uint8Array, variant: "stood" | "hung", membrane: Uint8Array): Generator<void, Uint8Array | null> {
  const n = width * height;
  let hx0 = width, hy0 = height, hx1 = -1, hy1 = -1;
  for (let i = 0; i < n; i++) {
    if (!hole[i]) continue;
    const x = i % width, y = (i - x) / width;
    if (x < hx0) hx0 = x; if (x > hx1) hx1 = x; if (y < hy0) hy0 = y; if (y > hy1) hy1 = y;
  }
  if (hx1 < 0) return null;
  const hw = hx1 - hx0 + 1, hh = hy1 - hy0 + 1;
  const RING = 3;
  const grown = grow(new Float32Array(hole), width, height, RING);
  const ring: number[] = [], inside: number[] = [];
  for (let i = 0; i < n; i++) {
    if (hole[i]) inside.push(i);
    else if (grown[i] > 0) ring.push(i);
  }
  const lum = (i: number) => 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
  let rs = 0, rq = 0;
  for (const i of ring) { const l = lum(i); rs += l; rq += l * l; }
  const ringStd = Math.sqrt(Math.max(0, rq / ring.length - (rs / ring.length) ** 2));
  // What the surface round the hole runs to, darkest to lightest: a copy with much outside that (the rim of a
  // clock, a book's spine, a lamp's foot) would bring a piece of something else into the hole.
  const sorted = ring.map(lum).sort((a, b) => a - b);
  const lo = sorted[Math.floor(sorted.length * 0.02)] - 12, hi = sorted[Math.floor(sorted.length * 0.98)] + 12;
  // The hole as a smooth membrane would fill it: a copy that strays from that in its broad shapes (the soft
  // shadow round a clock, the dark of a doorway) is something else's; its fine texture is the wall's own.
  const mlum = (i: number) => 0.299 * membrane[i * 4] + 0.587 * membrane[i * 4 + 1] + 0.114 * membrane[i * 4 + 2];
  const offsets: [number, number][] = [];
  const spread = (span: number) => {
    const G = Math.max(4, Math.round(span * 0.7)), step = Math.max(1, Math.round(G / 20));
    const out: number[] = [];
    for (let g = 0; g <= G; g += step) out.push(span + 1 + g, -(span + 1 + g));
    return out;
  };
  for (const ox of spread(hw)) offsets.push([ox, 0]);
  if (variant === "hung") for (const oy of spread(hh)) offsets.push([0, oy]);
  let best: { ox: number; oy: number; score: number } | null = null;
  let tried = 0;
  for (const [ox, oy] of offsets) {
    if (++tried % 8 === 0) yield;
    if (hx0 - RING + ox < 0 || hx1 + RING + ox >= width || hy0 - RING + oy < 0 || hy1 + RING + oy >= height) continue;
    const d = oy * width + ox;
    let ok = true, ssd = 0, ss = 0, sq = 0, odd = 0, away = 0, na = 0;
    for (const i of ring) {
      if (hole[i + d]) { ok = false; break; }
      const a = lum(i), b = lum(i + d);
      ssd += (a - b) * (a - b);
    }
    if (!ok) continue;
    for (let k = 0; k < inside.length; k += 2) {
      const i = inside[k];
      if (hole[i + d]) { ok = false; break; }
      const l = lum(i + d);
      ss += l; sq += l * l;
      if (l < lo || l > hi) odd++;
      if (i % 3 === 0) { const e = l - mlum(i); away += e * e; na++; }
    }
    // (Something else in it, a clock's rim, a lamp's foot: never.)
    const ni = Math.ceil(inside.length / 2);
    if (!ok || odd > ni * 0.01) continue;
    const srcStd = Math.sqrt(Math.max(0, sq / ni - (ss / ni) ** 2));
    const busy = Math.max(0, srcStd - 1.5 * ringStd - 4);
    const score = ssd / ring.length + 0.5 * (na ? away / na : 0) + 0.6 * busy * busy + 0.01 * Math.hypot(ox, oy) + 4000 * Math.max(0, odd / ni - 0.002);
    if (!best || score < best.score) best = { ox, oy, score };
  }
  // Too unlike every shift (the edge of something big, a pattern that doesn't repeat): stretched instead.
  if (!best || best.score > 900) return null;
  const d = best.oy * width + best.ox;
  // The difference along the ring, spread over the hole from the ring alone.
  const diff = new Uint8Array(n * 4);
  const only = new Uint8Array(n).fill(1);
  for (const i of ring) {
    only[i] = 0;
    for (let c = 0; c < 3; c++) diff[i * 4 + c] = clampByte(128 + (data[i * 4 + c] - data[(i + d) * 4 + c]) / 2);
    diff[i * 4 + 3] = 255;
  }
  yield;
  const spreadDiff = pushPullFill(diff, width, height, only);
  const out = new Uint8Array(data);
  for (const i of inside) {
    for (let c = 0; c < 3; c++) out[i * 4 + c] = clampByte(data[(i + d) * 4 + c] + 2 * (spreadDiff[i * 4 + c] - 128));
  }
  return out;
}

/** The fallback fill: each row stretched across the hole (a picture's wall, the shorter way), its texture mirrored in. */
function stretchFill(data: Uint8Array, width: number, height: number, hole: Uint8Array, holeCov: Float32Array, variant: "stood" | "hung", seed: number, membrane: Uint8Array): Uint8Array {
  const n = width * height;
  const F = MOVED_FILL;
  const known = new Uint8Array(n);
  for (let i = 0; i < n; i++) known[i] = hole[i] ? 0 : 1;
  const edge = knownBlur(data, known, width, height, 2);
  const base = new Float32Array(n * 3);
  const rowL = new Int32Array(n).fill(-1), rowR = new Int32Array(n).fill(-1);
  const colT = new Int32Array(n).fill(-1), colB = new Int32Array(n).fill(-1);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width;) {
      if (!hole[y * width + x]) { x++; continue; }
      let b = x;
      while (b + 1 < width && hole[y * width + b + 1]) b++;
      for (let k = x; k <= b; k++) { rowL[y * width + k] = x - 1; rowR[y * width + k] = b + 1 < width ? b + 1 : -1; }
      x = b + 1;
    }
  }
  for (let x = 0; x < width; x++) {
    for (let y = 0; y < height;) {
      if (!hole[y * width + x]) { y++; continue; }
      let b = y;
      while (b + 1 < height && hole[(b + 1) * width + x]) b++;
      for (let k = y; k <= b; k++) { colT[k * width + x] = y - 1; colB[k * width + x] = b + 1 < height ? b + 1 : -1; }
      y = b + 1;
    }
  }
  for (let i = 0; i < n; i++) {
    if (!hole[i]) continue;
    const x = i % width, y = (i - x) / width;
    let r = 0, g = 0, bl = 0, wsum = 0;
    const L = rowL[i], R = rowR[i];
    if (L >= 0 && R >= 0) {
      const t = (x - L) / (R - L);
      const a = (y * width + L) * 3, c = (y * width + R) * 3;
      // A standing thing's hole is crossed along its shelf; a picture's, whichever way is shorter.
      const wr = variant === "stood" ? 1 : 1 / ((R - L) * (R - L));
      r += wr * (edge[a] * (1 - t) + edge[c] * t); g += wr * (edge[a + 1] * (1 - t) + edge[c + 1] * t); bl += wr * (edge[a + 2] * (1 - t) + edge[c + 2] * t);
      wsum += wr;
    }
    const T = colT[i], B = colB[i];
    if (variant === "hung" && T >= 0 && B >= 0) {
      const t = (y - T) / (B - T);
      const a = (T * width + x) * 3, c = (B * width + x) * 3;
      const wc = 1 / ((B - T) * (B - T));
      r += wc * (edge[a] * (1 - t) + edge[c] * t); g += wc * (edge[a + 1] * (1 - t) + edge[c + 1] * t); bl += wc * (edge[a + 2] * (1 - t) + edge[c + 2] * t);
      wsum += wc;
    }
    const m = F.membrane;
    if (wsum > 0) {
      base[i * 3] = (1 - m) * (r / wsum) + m * membrane[i * 4];
      base[i * 3 + 1] = (1 - m) * (g / wsum) + m * membrane[i * 4 + 1];
      base[i * 3 + 2] = (1 - m) * (bl / wsum) + m * membrane[i * 4 + 2];
    } else {
      base[i * 3] = membrane[i * 4]; base[i * 3 + 1] = membrane[i * 4 + 1]; base[i * 3 + 2] = membrane[i * 4 + 2];
    }
  }
  // Rows smoothed into each other (a standing thing's), or the whole a touch (a picture's), so no streak shows.
  for (let pass = 0; pass < 2; pass++) {
    const prev = new Float32Array(base);
    for (let i = 0; i < n; i++) {
      if (!hole[i]) continue;
      const x = i % width, y = (i - x) / width;
      for (let c = 0; c < 3; c++) {
        let s = 2 * prev[i * 3 + c], k = 2;
        const add = (j: number) => { if (hole[j]) { s += prev[j * 3 + c]; k++; } else { s += data[j * 4 + c]; k++; } };
        if (y > 0) add(i - width);
        if (y < height - 1) add(i + width);
        if (variant === "hung") { if (x > 0) add(i - 1); if (x < width - 1) add(i + 1); }
        base[i * 3 + c] = s / k;
      }
    }
  }

  // The texture: the surface beside the hole mirrored in across its edge (along a shelf's row; a wall's
  // shorter way), as detail over the base; where nothing is there to mirror, grain as fine as the photo's.
  const smooth = knownBlur(data, known, width, height, 2);
  const detailAt = (j: number, c: number) => data[j * 4 + c] - smooth[j * 3 + c];
  let ss = 0, sn = 0;
  const ring = grow(holeCov, width, height, 6);
  for (let i = 0; i < n; i++) {
    if (hole[i] || ring[i] <= 0.02) continue;
    const d = 0.299 * detailAt(i, 0) + 0.587 * detailAt(i, 1) + 0.114 * detailAt(i, 2);
    ss += d * d; sn++;
  }
  const sigma = Math.min(F.maxGrain, sn > 20 ? Math.sqrt(ss / sn) : 3);
  const rnd = random(seed);
  const out = new Uint8Array(data);
  for (let i = 0; i < n; i++) {
    if (!hole[i]) continue;
    const x = i % width, y = (i - x) / width;
    const L = rowL[i], R = rowR[i], T = colT[i], B = colB[i];
    const across = L >= 0 && R >= 0 ? R - L : Infinity, down = T >= 0 && B >= 0 ? B - T : Infinity;
    const useRows = variant === "stood" || across <= down;
    let srcA = -1, srcB = -1, t = 0.5;
    if (useRows && L >= 0) {
      const ax = L - (x - L - 1), bx = R >= 0 ? R + (R - x - 1) : -1;
      srcA = ax >= 0 && known[y * width + ax] ? y * width + ax : -1;
      srcB = bx >= 0 && bx < width && known[y * width + bx] ? y * width + bx : -1;
      t = R >= 0 ? (x - L) / (R - L) : 0;
    } else if (!useRows && T >= 0) {
      const ay = T - (y - T - 1), by = B >= 0 ? B + (B - y - 1) : -1;
      srcA = ay >= 0 && known[ay * width + x] ? ay * width + x : -1;
      srcB = by >= 0 && by < height && known[by * width + x] ? by * width + x : -1;
      t = B >= 0 ? (y - T) / (B - T) : 0;
    }
    // Each half of the hole from its own side only (never mirrored in from as far again as the hole is wide,
    // where something else may stand), the two crossfaded across the middle.
    const k = Math.min(1, Math.max(0, (t - 0.4) / 0.2));
    const wa = srcA >= 0 ? 1 - k : 0, wb = srcB >= 0 ? k : 0;
    // A random grain, the same on each channel as film grain is, where there's nothing to mirror.
    let grain = 0;
    if (wa + wb < 1e-6) {
      const u = Math.max(rnd(), 1e-7), v = rnd();
      grain = Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v) * sigma;
    }
    for (let c = 0; c < 3; c++) {
      const d = wa + wb > 1e-6 ? (wa * (srcA >= 0 ? detailAt(srcA, c) : 0) + wb * (srcB >= 0 ? detailAt(srcB, c) : 0)) / (wa + wb) : grain;
      out[i * 4 + c] = clampByte(base[i * 3 + c] + F.detail * d);
    }
  }
  return out;
}

/** The clean patch over the fill, the patch's alpha, and the thing itself cut out (relit). */
function finish(input: MovedFillInput, out: Uint8Array, thing: Float32Array, hole: Uint8Array, foot: { x: number; y: number; w: number }): MovedFill {
  const { data, width, height, box, variant } = input;
  const n = width * height;
  const F = MOVED_FILL;

  // The clean patch: a standing thing's footprint, or a picture's shape on the wall; and a fine edge round it.
  let clean: Float32Array;
  if (variant === "stood") {
    const fw = foot.w;
    const depth = Math.max(3, Math.min(fw * F.depth, box.h * 0.3));
    const cy = foot.y - depth / 2;
    const shape = input.footing === "square"
      ? roundedRect({ x: foot.x - fw * 0.49, y: cy - depth / 2, w: fw * 0.98, h: depth }, depth * 0.3, 3)
      : ellipse(foot.x, cy, fw * 0.49, depth / 2);
    clean = polygonCoverage(width, height, shape);
  } else {
    clean = new Float32Array(thing);
  }
  const rim = grow(clean, width, height, 1);
  for (let i = 0; i < n; i++) {
    const k = clean[i], e = Math.max(0, rim[i] - k) * (hole[i] ? 1 : 0);
    if (k <= 0 && e <= 0) continue;
    const r = out[i * 4], g = out[i * 4 + 1], b = out[i * 4 + 2];
    const l = 0.299 * r + 0.587 * g + 0.114 * b;
    const lit = l + (255 - l) * F.lighter[variant] * k + 2 * k;
    const rich = 1 + (F.richer - 1) * k;
    const dark = 1 - F.edge[variant] * e;
    out[i * 4] = clampByte((lit + (r - l) * rich) * dark);
    out[i * 4 + 1] = clampByte((lit + (g - l) * rich) * dark);
    out[i * 4 + 2] = clampByte((lit + (b - l) * rich) * dark);
  }
  if (variant === "hung" && input.fixing && input.fixing !== "none") fixings(out, width, height, thing, box, input.fixing);

  // The alpha: opaque over the hole, falling off over two pixels past it.
  const soft = blur1(grow(new Float32Array(hole), width, height, 2), width, height, 2);
  for (let i = 0; i < n; i++) out[i * 4 + 3] = clampByte(255 * Math.min(1, soft[i] * 1.6));
  for (let i = 0; i < n; i++) if (hole[i]) out[i * 4 + 3] = 255;

  // The thing itself: its own pixels, alpha its shape, the edge feathered a pixel; and relit, since where it
  // was put the light is not the same (further from the lamp, it's a little darker), so neither it nor the
  // rim of its own background round its edge shows up as a lighter or darker shape where it stands.
  const relight = relightOf(data, out, width, height, box, input.shift ?? { dx: 0, dy: 0 }, hole);
  const alpha = blur1(thing, width, height, 1);
  let x0 = width, y0 = height, x1 = -1, y1 = -1;
  for (let i = 0; i < n; i++) {
    if (alpha[i] <= 0.01) continue;
    const x = i % width, y = (i - x) / width;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  if (x1 < 0) { x0 = Math.floor(box.x); y0 = Math.floor(box.y); x1 = Math.ceil(box.x + box.w) - 1; y1 = Math.ceil(box.y + box.h) - 1; }
  const rect = { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
  const piece = new Uint8Array(rect.w * rect.h * 4);
  const lit = new Uint8Array(rect.w * rect.h * 4);
  for (let y = 0; y < rect.h; y++) {
    for (let x = 0; x < rect.w; x++) {
      const s = (y + rect.y) * width + (x + rect.x), d = (y * rect.w + x) * 4;
      const k = rect.w > 1 ? x / (rect.w - 1) : 0.5;
      for (let c = 0; c < 3; c++) {
        piece[d + c] = data[s * 4 + c];
        lit[d + c] = clampByte(data[s * 4 + c] * (relight.left[c] * (1 - k) + relight.right[c] * k));
      }
      piece[d + 3] = lit[d + 3] = clampByte(255 * Math.min(1, alpha[s] * 1.15));
    }
  }
  return { patch: out, piece: { data: piece, rect }, lit, foot, clean, relight };
}

/**
 * The light round where it was put over the light round where it stands (per channel, left and right of it):
 * the surface round it in the photo, against the surface round where it goes in the room as it will be shown
 * (`after`: its own place painted out).
 */
function relightOf(data: Uint8Array, after: Uint8Array, width: number, height: number, box: PxRect, shift: { dx: number; dy: number }, hole: Uint8Array) {
  const at = { x: box.x + shift.dx, y: box.y + shift.dy, w: box.w, h: box.h };
  const inR = (x: number, y: number, r: PxRect) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;
  const ring = (img: Uint8Array, r: PxRect, skipHole: boolean) => {
    const sums = [[0, 0, 0, 0], [0, 0, 0, 0]];
    const pad = Math.max(3, Math.round(Math.min(r.w, r.h) * 0.12));
    for (let y = Math.max(0, Math.floor(r.y - pad)); y < Math.min(height, Math.ceil(r.y + r.h + pad)); y++) {
      for (let x = Math.max(0, Math.floor(r.x - pad)); x < Math.min(width, Math.ceil(r.x + r.w + pad)); x++) {
        if (inR(x, y, r) || (skipHole && hole[y * width + x])) continue;
        const side = x < r.x + r.w / 2 ? 0 : 1, i = (y * width + x) * 4;
        sums[side][0] += img[i]; sums[side][1] += img[i + 1]; sums[side][2] += img[i + 2]; sums[side][3]++;
      }
    }
    return sums;
  };
  const from = ring(data, box, true), to = ring(after, at, false);
  const MIN = 12;
  const mean = (s: number[]) => (s[3] >= MIN ? [s[0] / s[3], s[1] / s[3], s[2] / s[3]] : null);
  const both = (s: number[][]) => mean([s[0][0] + s[1][0], s[0][1] + s[1][1], s[0][2] + s[1][2], s[0][3] + s[1][3]]);
  const gain = (side: number): [number, number, number] => {
    const a = mean(from[side]) ?? both(from), b = mean(to[side]) ?? both(to);
    if (!a || !b) return [1, 1, 1];
    return [0, 1, 2].map((c) => Math.min(1.25, Math.max(0.8, (b[c] + 4) / (a[c] + 4)))) as [number, number, number];
  };
  return { left: gain(0), right: gain(1) };
}

/** A picture's nail still in the plaster where it hung (a poster's four pin holes), drawn into the patch. */
function fixings(out: Uint8Array, width: number, height: number, thing: Float32Array, box: PxRect, fixing: Fixing) {
  let top = -1, xl = width, xr = -1;
  for (let y = 0; y < height && top < 0; y++) for (let x = 0; x < width; x++) if (thing[y * width + x] > 0.5) { top = y; break; }
  if (top < 0) top = Math.round(box.y);
  for (let x = 0; x < width; x++) if (thing[Math.min(height - 1, top + 2) * width + x] > 0.5) { if (x < xl) xl = x; if (x > xr) xr = x; }
  if (xr < 0) { xl = box.x; xr = box.x + box.w; }
  const dot = (cx: number, cy: number, r: number, rgb: [number, number, number], a: number) => {
    for (let y = Math.floor(cy - r - 1); y <= Math.ceil(cy + r + 1); y++) {
      for (let x = Math.floor(cx - r - 1); x <= Math.ceil(cx + r + 1); x++) {
        if (x < 0 || y < 0 || x >= width || y >= height) continue;
        const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
        const k = a * Math.min(1, Math.max(0, r + 0.5 - d));
        if (k <= 0) continue;
        const i = (y * width + x) * 4;
        for (let c = 0; c < 3; c++) out[i + c] = clampByte(out[i + c] * (1 - k) + rgb[c] * k);
      }
    }
  };
  if (fixing === "nail") {
    const r = Math.max(1.4, box.w * 0.016);
    const cx = (xl + xr + 1) / 2, cy = top + box.h * 0.1;
    // Its little shadow on the wall, the head, and the light catching its rim.
    dot(cx + r * 0.5, cy + r * 0.9, r * 1.25, [20, 16, 14], 0.28);
    dot(cx, cy, r, [44, 38, 34], 0.92);
    dot(cx - r * 0.35, cy - r * 0.35, r * 0.4, [196, 186, 170], 0.55);
  } else {
    const r = Math.max(0.9, box.w * 0.007);
    const inX = box.w * 0.05, inY = box.h * 0.04;
    for (const [px, py] of [[xl + inX, top + inY], [xr - inX, top + inY], [xl + inX, top + box.h - inY], [xr - inX, top + box.h - inY]]) dot(px, py, r, [30, 26, 24], 0.6);
  }
}
