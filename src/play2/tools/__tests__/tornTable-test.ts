// The torn photograph's table as numbers: the pieces open on the table, apart, never all the right way up; a
// tear joins only its own two pieces, and only the right way up and close.
import { tearPrint } from "@/engine/v2";
import { extentOf, groupsOf, scatter, snapFor } from "../tornTable";

const TABLES = [
  { w: 390, h: 774, W: 257 },
  { w: 375, h: 597, W: 247 },
];

describe("tornTable", () => {
  it("lays every piece on the table, apart, and turns at least one", () => {
    for (let seed = 1; seed < 400; seed += 7) {
      for (const of of [3, 4]) {
        const print = tearPrint(seed, of);
        const all = new Set(print.pieces.map((_, i) => i));
        for (const t of TABLES) {
          const H = Math.round(t.W / 0.8);
          const groups = groupsOf(print, [], all);
          const at = scatter(print, groups, seed, t, t.W, H);
          const turns = at.map((p) => p.r);
          expect(turns.some((r) => r % 4 !== 0)).toBe(true);
          const boxes = groups.map((g) => {
            const e = extentOf(print, g, turns, t.W, H);
            return { x0: at[g[0]].x + e.x0, y0: at[g[0]].y + e.y0, x1: at[g[0]].x + e.x1, y1: at[g[0]].y + e.y1 };
          });
          for (const b of boxes) {
            expect(b.x0).toBeGreaterThanOrEqual(-0.5);
            expect(b.x1).toBeLessThanOrEqual(t.w + 0.5);
            expect(b.y0).toBeGreaterThanOrEqual(-0.5);
          }
          // Apart: no two boxes overlap by more than a sliver.
          for (let i = 0; i < boxes.length; i++) {
            for (let j = i + 1; j < boxes.length; j++) {
              const [a, b] = [boxes[i], boxes[j]];
              const ox = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0), oy = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
              expect(ox <= 2 || oy <= 2).toBe(true);
            }
          }
        }
      }
    }
  });

  it("joins a tear only between its two pieces, the right way up and close", () => {
    const print = tearPrint(4242, 4);
    const all = new Set(print.pieces.map((_, i) => i));
    const W = 257;
    const e = print.edges[0];
    const at = print.pieces.map((_, i) => ({ x: i * 300, y: 0, r: 0 }));
    at[e.a] = { x: 10, y: 10, r: 0 };
    at[e.b] = { x: 14, y: 7, r: 0 };
    expect(snapFor(print, [e.a], at, all, W)).toEqual({ edge: 0, a: e.a, b: e.b });
    // Turned, it doesn't fit.
    expect(snapFor(print, [e.a], at.map((p, i) => (i === e.a ? { ...p, r: 2 } : p)), all, W)).toBeNull();
    // Too far, it doesn't either.
    expect(snapFor(print, [e.a], at.map((p, i) => (i === e.a ? { ...p, x: 80 } : p)), all, W)).toBeNull();
    // Two pieces with no tear between them never join, however close.
    const strangers: [number, number][] = [];
    for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) if (!print.edges.some((x) => (x.a === i && x.b === j) || (x.a === j && x.b === i))) strangers.push([i, j]);
    for (const [i, j] of strangers) {
      const near = print.pieces.map((_, k) => ({ x: k === i || k === j ? 10 : 900 + k * 300, y: 0, r: 0 }));
      expect(snapFor(print, [i], near, new Set([i, j]), W)).toBeNull();
    }
  });
});
