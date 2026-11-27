// The moved thing (shared core puzzles/moved.ts) on the player's own photo: the pixel work (moved/fill.ts),
// and where the player screen shows it (moved/useMoved.ts).
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { fireEvent, render, screen } from "@testing-library/react-native";
import type { ObjectDef } from "@/engine/v2";
import { cloneFill, ellipse, movedFill, polygonCoverage, roundedRect } from "../moved/fill";
import { MovedHandle, onLying, useMovedDrag, type StageMoved } from "../moved/MovedLayer";
import { movedObject, shownAt, stageMoved } from "../moved/useMoved";

/** A wall (a soft gradient, a little grain, optional vertical stripes), with a dark thing painted on it. */
function scene(w: number, h: number, thing: { x: number; y: number; w: number; h: number }, stripes = false) {
  const data = new Uint8Array(w * h * 4);
  let s = 7;
  const rnd = () => ((s = (s * 1103515245 + 12345) >>> 0) / 4294967296);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const inThing = x >= thing.x && x < thing.x + thing.w && y >= thing.y && y < thing.y + thing.h;
      const wall = 120 + 30 * (x / w) + (stripes && Math.floor(x / 6) % 2 ? 14 : 0) + (rnd() - 0.5) * 4;
      const v = inThing ? 30 : wall;
      data[i] = v; data[i + 1] = inThing ? 60 : v * 0.9; data[i + 2] = inThing ? 40 : v * 0.8; data[i + 3] = 255;
    }
  }
  return data;
}
const px = (d: Uint8Array, w: number, x: number, y: number) => [d[(y * w + x) * 4], d[(y * w + x) * 4 + 1], d[(y * w + x) * 4 + 2], d[(y * w + x) * 4 + 3]];

describe("moved: the pixels", () => {
  it("rasterises shapes by how much of each pixel they cover", () => {
    const sq = polygonCoverage(10, 10, [{ x: 2, y: 2 }, { x: 6, y: 2 }, { x: 6, y: 6 }, { x: 2, y: 6 }]);
    expect(sq.reduce((a, b) => a + b, 0)).toBeCloseTo(16, 1);
    const half = polygonCoverage(4, 4, [{ x: 0.5, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 4 }, { x: 0.5, y: 4 }]);
    expect(half[0]).toBeCloseTo(0.5, 2);
    const oval = polygonCoverage(40, 40, ellipse(20, 20, 10, 5, 64));
    expect(oval.reduce((a, b) => a + b, 0)).toBeCloseTo(Math.PI * 50, -1);
    const rr = polygonCoverage(40, 40, roundedRect({ x: 5, y: 5, w: 30, h: 20 }, 4));
    expect(rr.reduce((a, b) => a + b, 0)).toBeLessThan(600);
    expect(rr.reduce((a, b) => a + b, 0)).toBeGreaterThan(580);
  });

  it("paints a hung thing out of its wall: no trace of it, the wall's paler shape where it hung, opaque only there", () => {
    const W = 120, H = 90, box = { x: 40, y: 25, w: 30, h: 36 };
    const data = scene(W, H, box);
    const r = movedFill({ data, width: W, height: H, box, variant: "hung", cut: "square", fixing: "none", seed: 1, shift: { dx: -18, dy: 3 } });
    // Nothing of the dark thing is left where it hung; it is the wall, a little paler (it was never faded).
    const mid = px(r.patch, W, 55, 43);
    const wallBeside = px(data, W, 30, 43);
    expect(mid[0]).toBeGreaterThan(100);
    expect(mid[0]).toBeGreaterThanOrEqual(wallBeside[0]);
    expect(mid[0] - wallBeside[0]).toBeLessThan(40);
    expect(mid[3]).toBe(255);
    // Well away from it the patch is clear (the photo shows through), and untouched.
    expect(px(r.patch, W, 5, 5)[3]).toBe(0);
    expect(px(r.patch, W, 5, 5).slice(0, 3)).toEqual(px(data, W, 5, 5).slice(0, 3));
    // The thing itself, cut out: opaque in its middle, its own colours.
    const pr = r.piece.rect;
    const c = ((Math.round(box.y + box.h / 2) - pr.y) * pr.w + (Math.round(box.x + box.w / 2) - pr.x)) * 4;
    expect(r.piece.data[c]).toBe(30);
    expect(r.piece.data[c + 3]).toBeGreaterThan(240);
    expect(r.clean.reduce((a, b) => a + b, 0)).toBeGreaterThan(box.w * box.h * 0.8);
  });

  it("leaves a standing thing's footprint under its foot, lighter than the shelf round it", () => {
    const W = 120, H = 90, box = { x: 50, y: 20, w: 20, h: 50 };
    const data = scene(W, H, box);
    const r = movedFill({ data, width: W, height: H, box, variant: "stood", footing: "square", seed: 2, shift: { dx: 12, dy: 0 } });
    expect(Math.abs(r.foot.y - (box.y + box.h))).toBeLessThanOrEqual(3);
    let inside = 0, n = 0;
    for (let i = 0; i < W * H; i++) if (r.clean[i] > 0.9) { n++; const y = Math.floor(i / W); expect(y).toBeLessThanOrEqual(box.y + box.h); expect(y).toBeGreaterThan(box.y + box.h * 0.7); inside++; }
    expect(n).toBeGreaterThan(10);
    expect(inside).toBe(n);
    // In the light where it was put (further right, brighter), the piece is relit a little brighter.
    expect(r.relight.right[0]).toBeGreaterThan(1);
    const pr = r.piece.rect;
    const c = ((35 - pr.y) * pr.w + (60 - pr.x)) * 4;
    expect(r.lit[c]).toBeGreaterThanOrEqual(r.piece.data[c]);
  });

  it("clones a patterned wall in from beside the hole, so its stripes run on through it", () => {
    const W = 140, H = 80, box = { x: 50, y: 20, w: 24, h: 30 };
    const data = scene(W, H, box, true);
    const hole = new Uint8Array(W * H);
    for (let y = box.y - 2; y < box.y + box.h + 2; y++) for (let x = box.x - 2; x < box.x + box.w + 2; x++) hole[y * W + x] = 1;
    const out = cloneFill(data, W, H, hole, "hung")!;
    expect(out).not.toBeNull();
    // Across a row of the hole, the stripes alternate as they do on the wall.
    const row = 35;
    const lum = (x: number) => out[(row * W + x) * 4];
    const steps: number[] = [];
    for (let x = box.x; x < box.x + box.w - 6; x += 6) steps.push(Math.abs(lum(x + 6) - lum(x)));
    expect(Math.max(...steps)).toBeGreaterThan(8);
    expect(lum(60)).toBeGreaterThan(100);
  });
});

describe("moved: where the player screen shows it", () => {
  const vase: ObjectDef = {
    id: "vase", photo_index: 0, box: { x: 0.3, y: 0.4, w: 0.1, h: 0.18 }, label: "vase", type: "vase", archetype: "Moved", variant: "stood",
    controls: [{ id: "home", domain: { kind: "bool" } }], initial: { home: false }, moved: { dx: 0.06, dy: 0, rot: 0 },
    outline: [{ x: 0.31, y: 0.41 }, { x: 0.39, y: 0.41 }, { x: 0.35, y: 0.57 }],
  };
  const desk: ObjectDef = { id: "desk", photo_index: 0, box: { x: 0, y: 0.6, w: 1, h: 0.4 }, label: "desk", type: "desk", archetype: null, controls: [], initial: {} };
  const def = { objects: [desk, vase] };

  it("shows it where it was put until it's home, its outline with it", () => {
    expect(movedObject(def)?.id).toBe("vase");
    expect(movedObject({ objects: [desk] })).toBeNull();
    const away = shownAt(vase, false);
    expect(away.box.x).toBeCloseTo(0.36);
    expect(away.outline![0].x).toBeCloseTo(0.37);
    expect(shownAt(vase, true).box).toBe(vase.box);
    expect(shownAt(desk, false).box).toBe(desk.box);
  });

  it("tells the Stage what lies uncovered, and only once it's home", () => {
    const contents = { vase: [{ kind: "card" as const, card: { id: "card_1", title: "Train ticket", text: "Platform 4" } }] };
    const before = stageMoved(def, { objects: { vase: { home: false } } }, {}, 0)!;
    expect(before.home).toBe(false);
    expect(before.lying).toEqual([]);
    expect(stageMoved(def, { objects: {} }, {}, 1)).toBeNull();
    const after = { ...stageMoved(def, { objects: { vase: { home: true } } }, contents, 0)!, onHome: () => {}, onOpen: () => {} } as StageMoved;
    expect(after.home).toBe(true);
    expect(after.lying).toEqual([{ kind: "card", id: "card_1", title: "Train ticket" }]);
    // It lies beside where the vase stands, by its foot.
    expect(after.spot.x).toBeGreaterThanOrEqual(vase.box.x + vase.box.w - 1e-9);
    expect(onLying(after, after.spot.x + after.spot.w / 2, after.spot.y + after.spot.h / 2)).toBe(true);
    expect(onLying({ ...before, onHome: () => {}, onOpen: () => {} }, after.spot.x + after.spot.w / 2, after.spot.y + after.spot.h / 2)).toBe(false);
  });
});

describe("moved: a screen reader", () => {
  // Rendered on its own: the handle over the photo, with the drag it shares with the art.
  function Handle({ moved }: { moved: StageMoved }) {
    const drag = useMovedDrag(moved, 390, 520);
    return <MovedHandle moved={moved} photo={{ source: { uri: "file:///room.jpg" } }} drag={drag} w={390} h={520} />;
  }
  const base = (over: Partial<StageMoved>, calls: string[]): StageMoved => ({
    id: "vase", label: "vase", type: "vase", variant: "stood", box: { x: 0.3, y: 0.4, w: 0.1, h: 0.18 }, look: { dx: 0.06, dy: 0, rot: 0 },
    home: false, spot: { x: 0.41, y: 0.55, w: 0.04, h: 0.02 }, lying: [], onHome: () => calls.push("home"), onOpen: () => calls.push("open"), ...over,
  });

  it("hears that it's out of place only in its label, and can put it back", async () => {
    const calls: string[] = [];
    await render(<GestureHandlerRootView><Handle moved={base({}, calls)} /></GestureHandlerRootView>);
    const el = screen.getByTestId("v2-moved-vase");
    expect(el.props.accessibilityLabel).toBe("vase, out of place");
    expect(el.props.accessibilityActions).toEqual(expect.arrayContaining([{ name: "putBack", label: "Put it back" }]));
    await fireEvent(el, "accessibilityAction", { nativeEvent: { actionName: "putBack" } });
    await fireEvent(el, "accessibilityAction", { nativeEvent: { actionName: "activate" } });
    expect(calls).toEqual(["home", "open"]);
  });

  it("once it's home, hears only its name, and what it uncovered is a button of its own", async () => {
    const calls: string[] = [];
    await render(<GestureHandlerRootView><Handle moved={base({ home: true, lying: [{ kind: "card", id: "card_1", title: "train ticket" }] }, calls)} /></GestureHandlerRootView>);
    expect(screen.getByTestId("v2-moved-vase").props.accessibilityLabel).toBe("vase");
    const note = screen.getByTestId("v2-moved-lying-card_1");
    expect(note.props.accessibilityLabel).toBe("Train ticket");
    await fireEvent(note, "accessibilityTap");
    expect(calls).toEqual(["open"]);
  });
});
