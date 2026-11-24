// The torn photograph's table (TornSheet.tsx), as numbers: where the pieces lie when it opens, and when a
// piece let go has met its partner. A piece's place is where the print's top left corner would be if the
// piece lay where it belongs in it (`x`, `y`, table points), and how many quarter turns it lies from the
// right way up (`r`): two pieces fit when both are the right way up and their prints' corners all but meet.
import { tornGroups, type TornPrint } from "@/engine/v2";

export interface Placed { x: number; y: number; r: number }

/** How near (a share of the print's width) two pieces' places must be to snap together. */
export const SNAP = 0.085;

/** A small deterministic stream from the print's seed (the scatter is the same each time the table opens). */
function stream(seed: number) {
  let a = (seed * 2654435761) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Where a point of the print (print points) lies once its piece is turned `r` quarters about its own middle `c`. */
function turned(px: number, py: number, cx: number, cy: number, r: number): { x: number; y: number } {
  const dx = px - cx, dy = py - cy;
  switch (((r % 4) + 4) % 4) {
    case 1: return { x: cx - dy, y: cy + dx };
    case 2: return { x: cx - dx, y: cy - dy };
    case 3: return { x: cx + dy, y: cy - dx };
    default: return { x: px, y: py };
  }
}

/** The box a group of pieces covers as it lies (print points, from the print's corner), each loose piece turned its way. */
export function extentOf(print: TornPrint, group: readonly number[], turns: readonly number[], W: number, H: number) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const i of group) {
    const c = print.pieces[i].centre;
    for (const p of print.pieces[i].outline) {
      const q = turned(p.x * W, p.y * H, c.x * W, c.y * H, turns[i] ?? 0);
      x0 = Math.min(x0, q.x); y0 = Math.min(y0, q.y); x1 = Math.max(x1, q.x); y1 = Math.max(y1, q.y);
    }
  }
  return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0 };
}

/**
 * Where the pieces lie as the table opens: each group of joined pieces as one, laid in rows across the table so
 * none lies on another and none hangs off it, each loose piece turned some way (never all the right way up:
 * turning them is half of it).
 */
export function scatter(print: TornPrint, groups: number[][], seed: number, table: { w: number; h: number }, W: number, H: number): Placed[] {
  const rnd = stream(seed);
  const out: Placed[] = print.pieces.map(() => ({ x: 0, y: 0, r: 0 }));
  const order = groups.map((g, i) => [rnd(), i] as const).sort((a, b) => a[0] - b[0]).map(([, i]) => groups[i]);
  // A long strip lies along its length, the right way or upside down (stood on its side it would cover the rest).
  const long = (i: number) => {
    const e = extentOf(print, [i], [], W, H);
    return Math.max(e.w, e.h) > 1.5 * Math.min(e.w, e.h);
  };
  for (const g of order) {
    const r = g.length > 1 ? 0 : long(g[0]) ? 2 * Math.floor(rnd() * 2) : Math.floor(rnd() * 4);
    for (const i of g) out[i].r = r;
  }
  const loose = order.filter((g) => g.length === 1).map((g) => g[0]);
  if (loose.length && loose.every((i) => out[i].r === 0)) {
    const i = loose[Math.floor(rnd() * loose.length)];
    out[i].r = long(i) ? 2 : 1 + Math.floor(rnd() * 3);
  }
  const turns = out.map((p) => p.r);
  const ext = order.map((g) => extentOf(print, g, turns, W, H));
  // Shelves, tallest first: as many groups to a row as fit across, each row in no telling order.
  const margin = 14, gap = 18;
  const rows: number[][] = [];
  let used = Infinity;
  ext.map((e, k) => k).sort((a, b) => ext[b].h - ext[a].h).forEach((k) => {
    const e = ext[k];
    if (used + gap + e.w > table.w - 2 * margin) {
      rows.push([k]);
      used = e.w;
    } else {
      rows[rows.length - 1].push(k);
      used += gap + e.w;
    }
  });
  const shuffle = <T>(xs: T[]) => {
    for (let i = xs.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [xs[i], xs[j]] = [xs[j], xs[i]];
    }
  };
  rows.forEach(shuffle);
  shuffle(rows);
  const rowH = rows.map((r) => Math.max(...r.map((k) => ext[k].h)));
  const freeY = Math.max(0, table.h - 2 * margin - rowH.reduce((a, h) => a + h, 0));
  let y = margin + freeY / (rows.length + 1) * 0.8;
  rows.forEach((r, ri) => {
    const width = r.reduce((a, k) => a + ext[k].w, 0);
    const freeX = Math.max(0, table.w - 2 * margin - width);
    let x = margin + freeX / (r.length + 1);
    for (const k of r) {
      const e = ext[k];
      // A little out of line, never off the table.
      const jx = (rnd() - 0.5) * Math.min(24, freeX / (r.length + 1));
      const jy = (rnd() - 0.5) * Math.min(20, rowH[ri] - e.h + freeY / (rows.length + 1) * 0.5);
      const left = Math.min(table.w - margin - e.w, Math.max(margin, x + jx));
      const top = Math.min(table.h - margin - e.h, Math.max(margin, y + (rowH[ri] - e.h) / 2 + jy));
      for (const i of order[k]) {
        out[i].x = left - e.x0;
        out[i].y = top - e.y0;
      }
      x += e.w + freeX / (r.length + 1);
    }
    y += rowH[ri] + freeY / (rows.length + 1);
  });
  return out;
}

/** The edges joined so far, from the pieces' state (`joined_<k>` on either piece). */
export function joinedEdges(print: TornPrint, pieceIds: readonly (string | undefined)[], items: Record<string, Record<string, unknown>>): number[] {
  return print.edges.flatMap((e, k) => {
    const key = `joined_${k}`;
    const on = [pieceIds[e.a], pieceIds[e.b]].some((id) => id && items[id]?.[key] === true);
    return on ? [k] : [];
  });
}

/**
 * Whether the group just let go (`moved`, piece indices) has met a partner: a piece of it and a piece outside
 * it share a tear, both lie the right way up, and their places all but meet. The first such tear, or null.
 */
export function snapFor(print: TornPrint, moved: readonly number[], at: readonly Placed[], present: ReadonlySet<number>, W: number): { edge: number; a: number; b: number } | null {
  const inside = new Set(moved);
  for (const [k, e] of print.edges.entries()) {
    const [a, b] = inside.has(e.a) && !inside.has(e.b) ? [e.a, e.b] : inside.has(e.b) && !inside.has(e.a) ? [e.b, e.a] : [-1, -1];
    if (a < 0 || !present.has(b)) continue;
    const pa = at[a], pb = at[b];
    if (((pa.r % 4) + 4) % 4 !== 0 || ((pb.r % 4) + 4) % 4 !== 0) continue;
    if (Math.hypot(pa.x - pb.x, pa.y - pb.y) <= SNAP * W) return { edge: k, a, b };
  }
  return null;
}

/** The groups among the pieces in hand, from the joined edges. */
export function groupsOf(print: TornPrint, joined: readonly number[], present: ReadonlySet<number>): number[][] {
  return tornGroups(print.pieces.length, joined, print).map((g) => g.filter((i) => present.has(i))).filter((g) => g.length);
}

/** A partner for a piece, for the screen reader's "place it": the first tear from its group to a piece in hand outside it. */
export function partnerOf(print: TornPrint, group: readonly number[], present: ReadonlySet<number>): { edge: number; a: number; b: number } | null {
  const inside = new Set(group);
  for (const [k, e] of print.edges.entries()) {
    if (inside.has(e.a) && !inside.has(e.b) && present.has(e.b)) return { edge: k, a: e.a, b: e.b };
    if (inside.has(e.b) && !inside.has(e.a) && present.has(e.a)) return { edge: k, a: e.b, b: e.a };
  }
  return null;
}
