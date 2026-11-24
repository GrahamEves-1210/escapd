// The torn photograph. A snapshot of the player's own room (an old print, cut from her photo the way
// journal/Snapshot.tsx prints one) was torn into three or four pieces, and the pieces were hidden in
// different places in the room. Each piece is an item, drawn as itself: its part of the print, its torn
// edges. Laid on the table and turned the right way up, two pieces whose torn edges are each other's
// snap together; every tear is its own irregular line (from the print's seed), so an edge fits only its
// partner and the shapes are the clue.
//
// Whole, the print tells the player two things no piece does alone:
//   front  somebody's ink mark (a ring, a cross) on one thing in the room: the thing the writing is for
//          (the lock, the clock, the book), among the things round it in the print;
//   back   the writing, written across the tears (a code, a time, a page): it reads only joined, in order.
//          It is the print's card, which the engine shows only when the last edge is joined.
//
//   noir         a snapshot torn up out of somebody's wallet
//   crime scene  a photograph the killer tore up and scattered
//   paranormal   a photograph the presence tore and hid round the room
//
// In the engine: each torn edge is a combine rule on its two pieces that marks the edge joined on both
// (`joined_<k>`, held items' state); an auto rule, once every edge is joined, takes the pieces and hands
// over the whole print (an item with its card). The app knows which pieces are joined from that state.
import type { ArchetypeId } from "../archetypes.ts";
import { boxToRect, type Box1000 } from "../../geometry.ts";
import type { InventoryObject } from "../taxonomy.ts";
import type { CardDef, CardLook, Condition, Effect, ItemDef, Mode, MotifId, Rect, Rule, SlotKind, SlotValue, StepDef, TornLook, Trigger } from "../types.ts";

// ---------------------------------------------------------------------------
// The tear: pure geometry, shared by the planner, the validator and the app
// ---------------------------------------------------------------------------
export interface Pt { x: number; y: number }

export interface TornPiece {
  /** Its outline on the print (fractions 0..1 of the print, x right, y down), closed, clockwise. */
  outline: Pt[];
  /** Where on the print it is, in words ("left", "top right corner"): its name and its label. */
  where: string;
  centre: Pt;
  area: number;
}

export interface TornEdge {
  /** The two pieces it lies between. */
  a: number;
  b: number;
  /** The tear itself, end to end on the print's border. */
  path: Pt[];
}

export interface TornPrint {
  layout: TornLayout;
  pieces: TornPiece[];
  /** A tree: pieces - 1 edges, every piece joined to the rest through them. */
  edges: TornEdge[];
  /** Where the back's writing is centred (front coordinates), and whether the first tear runs down ("v") or across ("h") it. */
  writing: { x: number; y: number; across: "v" | "h" };
}

export const TORN_LAYOUTS = { 3: ["strip", "band", "corner"], 4: ["cornered", "banded"] } as const;
export type TornLayout = typeof TORN_LAYOUTS[3][number] | typeof TORN_LAYOUTS[4][number];
/** How many pieces a print may be torn into. */
export const TORN_SIZES = [3, 4] as const;
/** The key an edge's joined flag is kept under, on both its pieces' item state. */
export const joinedKey = (edge: number) => `joined_${edge}`;

/** mulberry32 on an integer seed: the tear is the same on every device. */
function stream(seed: number): () => number {
  let a = (seed ^ 0x9e3779b9) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// The print's border, walked clockwise from its top left corner: s in [0, 4).
const onBorder = (s: number): Pt => {
  const t = ((s % 4) + 4) % 4;
  if (t < 1) return { x: t, y: 0 };
  if (t < 2) return { x: 1, y: t - 1 };
  if (t < 3) return { x: 3 - t, y: 1 };
  return { x: 0, y: 4 - t };
};
const ahead = (a: number, b: number) => (((b - a) % 4) + 4) % 4;
const r4 = (v: number) => Math.round(Math.min(0.998, Math.max(0.002, v)) * 10000) / 10000;

type V = Pt & { s?: number };

/** A tear between two points of the border: jagged, wandering either side of the straight line, pinned at its ends. */
function tearBetween(a: Pt, b: Pt, rnd: () => number): Pt[] {
  const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy);
  const nx = -dy / len, ny = dx / len;
  const n = 15 + Math.floor(rnd() * 6);
  const amp = (0.024 + rnd() * 0.014) * Math.min(1, len / 0.5);
  const f1 = 1 + rnd() * 1.3, f2 = 3 + rnd() * 2.5, p1 = rnd(), p2 = rnd();
  const out: Pt[] = [];
  for (let i = 1; i < n; i++) {
    const t = (i + (rnd() - 0.5) * 0.5) / n;
    const taper = Math.pow(Math.sin(Math.PI * t), 0.7);
    // The long wander of the tear, and its teeth: paper fibres pulled out one way, then the other.
    const off = amp * taper * (0.62 * Math.sin(2 * Math.PI * (f1 * t + p1)) + 0.38 * Math.sin(2 * Math.PI * (f2 * t + p2))) +
      (i % 2 ? 1 : -1) * (0.003 + rnd() * 0.006) * taper;
    out.push({ x: r4(a.x + dx * t + nx * off), y: r4(a.y + dy * t + ny * off) });
  }
  return out;
}

/** Puts a border point into a piece's outline where it falls on the border; the new vertex, or null when it isn't this piece's. */
function insertAt(poly: V[], s: number): V | null {
  for (let i = 0; i < poly.length; i++) {
    const u = poly[i], v = poly[(i + 1) % poly.length];
    if (u.s === undefined || v.s === undefined) continue;
    const span = ahead(u.s, v.s) || 4, d = ahead(u.s, s);
    if (d > 0 && d < span) {
      const p = onBorder(s);
      const at: V = { x: Math.round(p.x * 10000) / 10000, y: Math.round(p.y * 10000) / 10000, s };
      poly.splice(i + 1, 0, at);
      return at;
    }
  }
  return null;
}

/** The outline from vertex `from` to vertex `to`, going forward (both included). */
const walk = (poly: V[], from: V, to: V): V[] => {
  const out: V[] = [];
  for (let i = poly.indexOf(from); ; i = (i + 1) % poly.length) {
    out.push(poly[i]);
    if (poly[i] === to) return out;
  }
};

const shoelace = (pts: Pt[]) => pts.reduce((a, p, i) => { const q = pts[(i + 1) % pts.length]; return a + p.x * q.y - q.x * p.y; }, 0) / 2;

function centroid(pts: Pt[]): Pt {
  let cx = 0, cy = 0, a = 0;
  pts.forEach((p, i) => {
    const q = pts[(i + 1) % pts.length];
    const c = p.x * q.y - q.x * p.y;
    a += c; cx += (p.x + q.x) * c; cy += (p.y + q.y) * c;
  });
  return a ? { x: cx / (3 * a), y: cy / (3 * a) } : pts[0];
}

/** A corner torn off: its two border points, `d1` along the top or bottom from the corner, `d2` down or up the side. */
function corner(which: "tl" | "tr" | "br" | "bl", d1: number, d2: number): [number, number] {
  switch (which) {
    case "tl": return [4 - d2, d1];
    case "tr": return [1 - d1, 1 + d2];
    case "br": return [2 - d2, 2 + d1];
    case "bl": return [3 - d1, 3 + d2];
  }
}

const cache = new Map<string, TornPrint>();

/**
 * How a print with this seed was torn into `of` pieces: each piece's outline, the tear between each two that
 * meet, and where the back's writing crosses the first tear. Pure and deterministic.
 */
export function tearPrint(seed: number, of: number): TornPrint {
  const n = of === 4 ? 4 : 3;
  const key = `${seed}:${n}`;
  const known = cache.get(key);
  if (known) return known;
  const rnd = stream(Math.floor(seed) || 1);
  const between = (lo: number, hi: number) => lo + rnd() * (hi - lo);
  const layouts = TORN_LAYOUTS[n];
  const layout = layouts[Math.floor(rnd() * layouts.length)] as TornLayout;
  const d = () => between(0.3, 0.38);
  // The tears as border-point pairs, the first one the main tear.
  let chords: [number, number][];
  const down = (x0: number, x1: number): [number, number] => [x0, 3 - x1];
  const across = (y0: number, y1: number): [number, number] => [4 - y0, 1 + y1];
  const pair = rnd() < 0.5 ? (["tl", "br"] as const) : (["tr", "bl"] as const);
  switch (layout) {
    case "strip": chords = [down(between(0.31, 0.38), between(0.3, 0.39)), down(between(0.62, 0.69), between(0.61, 0.7))]; break;
    case "band": chords = [across(between(0.3, 0.37), between(0.3, 0.38)), across(between(0.63, 0.7), between(0.62, 0.7))]; break;
    case "corner": chords = [across(between(0.47, 0.55), between(0.46, 0.55)), corner((["tl", "tr", "br", "bl"] as const)[Math.floor(rnd() * 4)], d(), d())]; break;
    case "cornered": chords = [down(between(0.46, 0.54), between(0.46, 0.54)), corner(pair[0], d(), d()), corner(pair[1], d(), d())]; break;
    default: chords = [across(between(0.46, 0.54), between(0.46, 0.54)), corner(pair[0], d(), d()), corner(pair[1], d(), d())]; break;
  }
  let pieces: V[][] = [[0, 1, 2, 3].map((s) => ({ ...onBorder(s), s }))];
  const tears: { path: Pt[]; inner: V[] }[] = [];
  for (const [s1, s2] of chords) {
    const inner = tearBetween(onBorder(s1), onBorder(s2), rnd) as V[];
    const at = pieces.findIndex((p) => {
      const trial = [...p];
      return insertAt(trial, s1) !== null && insertAt(trial, s2) !== null;
    });
    const poly = [...pieces[at]];
    const v1 = insertAt(poly, s1)!, v2 = insertAt(poly, s2)!;
    const a = [...walk(poly, v1, v2), ...[...inner].reverse()];
    const b = [...walk(poly, v2, v1), ...inner];
    pieces = [...pieces.slice(0, at), a, ...pieces.slice(at + 1), b];
    tears.push({ path: [{ x: v1.x, y: v1.y }, ...inner.map(({ x, y }) => ({ x, y })), { x: v2.x, y: v2.y }], inner });
  }
  const edges: TornEdge[] = tears.map((t) => {
    const mid = t.inner[Math.floor(t.inner.length / 2)];
    const [a, b] = pieces.map((p, i) => (p.includes(mid) ? i : -1)).filter((i) => i >= 0);
    return { a, b, path: t.path };
  });
  const words = (c: Pt, area: number): string => {
    const h = c.x < 0.36 ? "left" : c.x > 0.64 ? "right" : "";
    const v = c.y < 0.36 ? "top" : c.y > 0.64 ? "bottom" : "";
    if (area < 0.12 && h && v) return `${v} ${h} corner`;
    return h && v ? (area < 0.3 ? `${v} ${h}` : Math.abs(c.x - 0.5) > Math.abs(c.y - 0.5) ? h : v) : h || v || "middle";
  };
  const out: TornPiece[] = pieces.map((p) => {
    const outline = p.map(({ x, y }) => ({ x, y }));
    const area = Math.abs(shoelace(outline));
    const c = centroid(outline);
    return { outline, where: words(c, area), centre: { x: r4(c.x), y: r4(c.y) }, area };
  });
  // (Never two pieces called the same: the second is told apart by its number.)
  out.forEach((p, i) => { if (out.findIndex((q) => q.where === p.where) !== i) p.where = `${p.where} ${i + 1}`; });
  const main = tears[0].path;
  const vertical = layout === "strip" || layout === "cornered";
  const writing = { x: 0.5, y: vertical ? 0.5 : r4(main.reduce((a, p) => a + p.y, 0) / main.length), across: vertical ? "v" as const : "h" as const };
  const print: TornPrint = { layout, pieces: out, edges, writing };
  cache.set(key, print);
  return print;
}

/** Whether the edges join every piece into one print (a tree over `of` pieces). */
export function tornTree(print: Pick<TornPrint, "pieces" | "edges">): boolean {
  const n = print.pieces.length;
  if (print.edges.length !== n - 1) return false;
  const root = Array.from({ length: n }, (_, i) => i);
  const find = (i: number): number => (root[i] === i ? i : (root[i] = find(root[i])));
  for (const e of print.edges) {
    const [a, b] = [find(e.a), find(e.b)];
    if (a === b) return false;
    root[a] = b;
  }
  return true;
}

/**
 * The groups the joined edges make (each a list of piece indices), from which edges are joined. The app
 * lays each group as one; the print is whole when there is one group.
 */
export function tornGroups(of: number, joined: readonly number[], print: Pick<TornPrint, "edges">): number[][] {
  const root = Array.from({ length: of }, (_, i) => i);
  const find = (i: number): number => (root[i] === i ? i : (root[i] = find(root[i])));
  for (const k of joined) {
    const e = print.edges[k];
    if (e) root[find(e.a)] = find(e.b);
  }
  const groups = new Map<number, number[]>();
  for (let i = 0; i < of; i++) groups.set(find(i), [...(groups.get(find(i)) ?? []), i]);
  return [...groups.values()];
}

// ---------------------------------------------------------------------------
// The words (only what is literally written; the app draws the rest)
// ---------------------------------------------------------------------------
export const TORN_COPY: Record<Mode, { piece: string; print: string; card: string; why: string; nudge: string }> = {
  noir: {
    piece: "Torn snapshot",
    print: "Taped snapshot",
    card: "Wallet snapshot",
    why: "Somebody tore the snapshot out of a wallet into pieces and hid them apart, so the back reads only with every piece in place.",
    nudge: "Somebody tore a snapshot out of a wallet and didn't want it found whole.",
  },
  crime_scene: {
    piece: "Torn photograph",
    print: "Taped photograph",
    card: "Torn-up photograph",
    why: "The killer tore the photograph up and scattered the pieces; put back together, it shows what they wanted gone.",
    nudge: "Somebody tore a photograph to pieces and scattered them round the room.",
  },
  paranormal: {
    piece: "Torn photograph",
    print: "Mended photograph",
    card: "Old photograph",
    why: "The presence tore the photograph and hid the pieces round the room; whole again, it shows what it wants found.",
    nudge: "Something in this room tore a photograph and hid the pieces.",
  },
};

/** The word a torn piece's name and its print's card title keep (author.ts checks rewrites by it). */
export const TORN_WORD = /\b(photo|photograph|snapshot|print|picture)\b/i;

// ---------------------------------------------------------------------------
// Planning
// ---------------------------------------------------------------------------
/** What the planner's builder lends the torn photograph (planner.ts Builder, structurally). */
interface TornBound {
  id: string;
  inv: InventoryObject;
  archetype: ArchetypeId | null;
  threads: number[];
}
export interface TornHost {
  mode: Mode;
  pool: TornBound[];
  exit: TornBound;
  consumers: TornBound[];
  slots: Record<string, SlotValue>;
  meta: Map<string, { after?: string }>;
  items: ItemDef[];
  cards: CardDef[];
  rules: Rule[];
  steps: StepDef[];
  rng: () => number;
  item(kind: ItemDef["kind"], name: string, extra?: Partial<ItemDef>): string;
  plainCard(title: string, text: string, look?: CardLook): string;
  phrase(s: string): string;
  deliver(item: string, budget: number, thread: number, depth: number): string | null;
  contain(payload: { item: string }, thread: number): string | null;
  step(motif: MotifId, thread: number | null, object: string | undefined, requires: string[], hints: [string, string, string], optional?: boolean, title?: string): string;
  rule(trigger: Trigger, when: Condition[], effects: Effect[], step?: string): void;
  give(p: { item: string }): Effect[];
}

/** Values a torn print's back can carry: one or two short ones, each a thing written down (never a sentence or a cipher). */
const CARRIES: SlotKind[] = ["digits", "code", "freq", "page", "phone", "time", "letters", "symbols"];
export function tornCarries(host: Pick<TornHost, "slots" | "meta">, slots: string[]): boolean {
  return slots.length >= 1 && slots.length <= 2 && slots.every((s) => CARRIES.includes(host.slots[s]?.kind) && !host.meta.get(s)?.after);
}

/** The steps that find something in a container (another thread's, or this one's), each a place a piece could lie too. */
function placesForPieces(host: TornHost, thread: number): Rule[] {
  const consumers = new Set(host.consumers.map((c) => c.id));
  const carrying = new Set(host.items.filter((i) => i.torn).map((i) => i.id));
  const found: Rule[] = [];
  for (const r of host.rules) {
    const st = r.step ? host.steps.find((s) => s.id === r.step) : undefined;
    if (!st || st.optional || st.thread === null || (st.motif !== "contain" && st.motif !== "contain_lock") || !st.object) continue;
    if (consumers.has(st.object) || st.object === host.exit.id) continue;
    if (!r.effects.some((e) => e.do === "grant" || e.do === "show_card")) continue;
    if (r.effects.some((e) => e.do === "grant" && carrying.has(e.item))) continue;
    if (found.some((f) => host.steps.find((s) => s.id === f.step)?.object === st.object)) continue;
    found.push(r);
  }
  // Other threads' finds first (a braid: one thread's photograph is pieced together from another's drawers).
  const other = (r: Rule) => host.steps.find((s) => s.id === r.step)?.thread !== thread;
  return found.map((r) => [other(r) ? 0 : 1, host.rng(), r] as const).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(([, , r]) => r);
}

/** The part of the photo the print shows: the marked thing and the nearest things round it on its photo. */
export function tornFrame(mark: Rect, around: Rect[]): Rect {
  const cx = mark.x + mark.w / 2, cy = mark.y + mark.h / 2;
  let x0 = mark.x, y0 = mark.y, x1 = mark.x + mark.w, y1 = mark.y + mark.h;
  const near = [...around].sort((a, b) => Math.hypot(a.x + a.w / 2 - cx, a.y + a.h / 2 - cy) - Math.hypot(b.x + b.w / 2 - cx, b.y + b.h / 2 - cy));
  let taken = 0;
  for (const r of near) {
    if (taken >= 2) break;
    const nx0 = Math.min(x0, r.x), ny0 = Math.min(y0, r.y), nx1 = Math.max(x1, r.x + r.w), ny1 = Math.max(y1, r.y + r.h);
    if (nx1 - nx0 > 0.72 || ny1 - ny0 > 0.72) continue;
    [x0, y0, x1, y1] = [nx0, ny0, nx1, ny1];
    taken++;
  }
  // A margin round them, and never so tight the room round the thing is lost.
  const pad = 0.05;
  let w = Math.max(0.34, x1 - x0 + 2 * pad), h = Math.max(0.34, y1 - y0 + 2 * pad);
  w = Math.min(1, w); h = Math.min(1, h);
  const mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
  const x = Math.min(1 - w, Math.max(0, mx - w / 2)), y = Math.min(1 - h, Math.max(0, my - h / 2));
  const r3 = (v: number) => Math.round(v * 1000) / 1000;
  return { x: r3(x), y: r3(y), w: r3(Math.min(w, 1 - x)), h: r3(Math.min(h, 1 - y)) };
}

/**
 * A torn photograph whose back carries `slots`: three or four pieces found in different places (this thread's
 * own finds, and things other finds turn up beside what they hold), joined on the table edge to edge. The
 * front's ink marks the thing the writing is for. Returns the step that joins it, or null (the caller rolls
 * back): no room for the pieces, or values a photo's back doesn't carry.
 */
export function tornReveal(host: TornHost, slots: string[], budget: number, thread: number, depth: number): string | null {
  if (budget < 2 || !tornCarries(host, slots)) return null;
  const copy = TORN_COPY[host.mode];
  // The thing the writing is for: what is waiting on it (a lock, a clock), else the way out.
  const marked = host.consumers[host.consumers.length - 1] ?? host.exit;
  const places = placesForPieces(host, thread);
  const maxOwn = budget - 1;
  const sizes = host.rng() < 0.4 ? [4, 3] : [3, 4];
  const n = sizes.find((k) => k - places.length <= maxOwn);
  if (!n) return null;
  const own = Math.min(n, Math.max(n - places.length, Math.min(maxOwn, 2)));
  if (own > maxOwn || own < 1) return null;
  const riders = places.slice(0, n - own);

  const seed = 1 + Math.floor(host.rng() * 999_999);
  const print = tearPrint(seed, n);
  const box = (b: TornBound) => boxToRect(b.inv.box as Box1000);
  const others = [host.exit, ...host.pool].filter((b) => b.id !== marked.id && b.inv.photo_index === marked.inv.photo_index).map(box);
  const frame = tornFrame(box(marked), others);
  const look: TornLook = {
    seed, of: n, photo: marked.inv.photo_index, frame, mark: marked.id,
    ink: host.mode === "crime_scene" ? (host.rng() < 0.7 ? "cross" : "ring") : host.rng() < 0.8 ? "ring" : "cross",
  };
  const pieces = print.pieces.map((p, i) => host.item("prop", `${copy.piece} (${p.where})`, { archetype: "Torn", variant: "piece", torn: { ...look, piece: i } }));
  // Which piece lies where: in no telling order.
  const order = pieces.map((id) => [host.rng(), id] as const).sort((a, b) => a[0] - b[0]).map(([, id]) => id);
  const requires: string[] = [];
  riders.forEach((r, i) => {
    r.effects.push({ do: "grant", item: order[own + i] });
    requires.push(r.step!);
  });
  // This thread's own finds: the first takes what is left of its budget (a locked drawer, a stopped clock).
  const first = host.deliver(order[0], budget - 1 - (own - 1), thread, depth);
  if (!first) return null;
  requires.push(first);
  for (let i = 1; i < own; i++) {
    const s = host.contain({ item: order[i] }, thread);
    if (!s) return null;
    requires.push(s);
  }

  // The back: only the writing, as written (the wheels' marks before a door's digits, "p." before a page).
  const card = host.plainCard(copy.card, slots.map((s) => host.phrase(s)).join("  "), "photo");
  host.cards.find((c) => c.id === card)!.object = marked.id;
  const whole = host.item("assembled", copy.print, { archetype: "Torn", variant: "print", card, torn: look });
  print.edges.forEach((e, k) => {
    host.rule({ on: "combine", items: [pieces[e.a], pieces[e.b]] }, [], [
      { do: "set_state", target: pieces[e.a], key: joinedKey(k), value: true },
      { do: "set_state", target: pieces[e.b], key: joinedKey(k), value: true },
    ]);
  });
  const name = copy.piece.toLowerCase().replace(/^torn /, "");
  const s = host.step("torn_reveal", thread, undefined, requires, [
    copy.nudge,
    `Each torn edge of the ${name} fits only one other. Turn the pieces the right way up and match the tears; whole, its back reads.`,
    `Tap a piece of the torn ${name}, fit its torn edges together, then turn the ${name} over.`,
  ], false, "Piece it together");
  host.steps.find((x) => x.id === s)!.why = copy.why;
  host.rule({ on: "auto" }, print.edges.map((_, k): Condition => ({ if: "state", target: pieces[print.edges[k].a], key: joinedKey(k), eq: { lit: true } })), [
    ...pieces.map((id): Effect => ({ do: "consume", item: id })),
    ...host.give({ item: whole }),
  ], s);
  return s;
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------
/** What is wrong with a room's torn photographs (empty: nothing). */
export function tornProblems(def: { objects: { id: string; photo_index: number; trace?: unknown }[]; items: ItemDef[]; cards: CardDef[] }, rules?: Rule[]): string[] {
  const out: string[] = [];
  const looks = def.items.filter((i) => i.torn);
  const prints = new Map<number, ItemDef[]>();
  for (const i of looks) {
    const t = i.torn!;
    if (i.archetype !== "Torn" || (i.variant !== "piece" && i.variant !== "print")) out.push(`${i.id}: a torn look is a Torn piece or print`);
    if (!Number.isInteger(t.seed) || !(TORN_SIZES as readonly number[]).includes(t.of)) out.push(`${i.id}: a torn print has a seed and three or four pieces`);
    const f = t.frame;
    if (!f || !(f.x >= 0 && f.y >= 0 && f.w > 0 && f.h > 0 && f.x + f.w <= 1 + 1e-9 && f.y + f.h <= 1 + 1e-9)) out.push(`${i.id}: a torn print's frame is on its photo`);
    const mark = def.objects.find((o) => o.id === t.mark);
    if (!mark || mark.trace || mark.photo_index !== t.photo) out.push(`${i.id}: a torn print's mark is a room object on its photo`);
    if (t.ink !== "ring" && t.ink !== "cross") out.push(`${i.id}: a torn print's ink is a ring or a cross`);
    if ((i.variant === "piece") !== (t.piece !== undefined)) out.push(`${i.id}: a piece says which it is; the whole print doesn't`);
    if (t.piece !== undefined && !(Number.isInteger(t.piece) && t.piece >= 0 && t.piece < t.of)) out.push(`${i.id}: no such piece`);
    if (i.variant === "piece" && i.card) out.push(`${i.id}: a piece is drawn, never described`);
    prints.set(t.seed, [...(prints.get(t.seed) ?? []), i]);
  }
  for (const [seed, all] of prints) {
    const of = all[0].torn!.of;
    const pieces = all.filter((i) => i.variant === "piece");
    const whole = all.filter((i) => i.variant === "print");
    if (pieces.length !== of || new Set(pieces.map((p) => p.torn!.piece)).size !== of) out.push(`print ${seed}: every piece, once`);
    if (whole.length !== 1) { out.push(`print ${seed}: one whole print`); continue; }
    const card = def.cards.find((c) => c.id === whole[0].card);
    if (!card || card.look !== "photo" || card.object !== whole[0].torn!.mark) out.push(`print ${seed}: the whole print is a photograph of what it marks`);
    if (all.some((i) => i.torn!.of !== of || i.torn!.mark !== whole[0].torn!.mark || i.torn!.photo !== whole[0].torn!.photo)) out.push(`print ${seed}: its pieces are of one print`);
    if (!rules) continue;
    const tear = tearPrint(seed, of);
    const byIndex = new Map(pieces.map((p) => [p.torn!.piece!, p.id]));
    // Each tear joins exactly its two pieces, and nothing else joins any.
    const joins = rules.filter((r) => r.trigger.on === "combine" && r.trigger.items.some((x) => pieces.some((p) => p.id === x)));
    tear.edges.forEach((e, k) => {
      const pair = [byIndex.get(e.a), byIndex.get(e.b)];
      const rule = joins.find((r) => r.trigger.on === "combine" && pair.every((x) => (r.trigger as { items: string[] }).items.includes(x!)));
      if (!rule || !pair.every((x) => rule.effects.some((ef) => ef.do === "set_state" && ef.target === x && ef.key === joinedKey(k) && ef.value === true))) {
        out.push(`print ${seed}: tear ${k} joins its two pieces`);
      }
    });
    if (joins.length !== tear.edges.length) out.push(`print ${seed}: only torn edges that meet join`);
    const done = rules.filter((r) => r.trigger.on === "auto" && r.effects.some((e) => e.do === "grant" && e.item === whole[0].id));
    const all_ = done[0]?.when ?? [];
    if (done.length !== 1 || !tear.edges.every((e, k) => all_.some((c) => c.if === "state" && c.key === joinedKey(k) && (c.target === byIndex.get(e.a) || c.target === byIndex.get(e.b)))) ||
      !pieces.every((p) => done[0].effects.some((e) => e.do === "consume" && e.item === p.id))) {
      out.push(`print ${seed}: whole once every tear is joined, the pieces taken`);
    }
  }
  return out;
}
