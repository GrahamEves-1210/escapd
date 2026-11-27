// Moved (puzzles/moved.ts): one of the player's own things moved a little out of its place, over something;
// put back on its clean patch, what it covered is there. Its geometry, plans in every mode, solves, the
// rooms that can't host it, the validator and the author.
import { assert, assertEquals, assertFalse } from "jsr:@std/assert@1";
import { boxToRect, type Box1000 } from "../geometry.ts";
import { applyAuthor, authorBrief, parseAuthor } from "./author.ts";
import { applyAction, initialState } from "./engine.ts";
import { featuredKinds, GADGETS, PLAYABLE, planRoom, type PlanResult } from "./planner.ts";
import {
  MOVED_CONTROL, MOVED_SHIFT, movedBox, movedCanHide, movedLookOk, movedProblems, movedSpot, movedVariant, movesFor,
} from "./puzzles/moved.ts";
import { simulate } from "./simulate.ts";
import { FULL_15, obj, planProblems, seededRandomInt } from "./test_fixtures.ts";
import type { InventoryObject } from "./taxonomy.ts";
import { MODES, type Mode, type ObjectDef, type Rect, type RoomDefinitionV2, type RoomSecretV2 } from "./types.ts";
import { validateDefinition } from "./validate.ts";

type Ok = Extract<PlanResult, { ok: true }>;

const at = (type: InventoryObject["type"], photo: number, box: Box1000, extra: Partial<InventoryObject> = {}) => obj(type, photo, { box, ...extra });

/** A study: a vase on the desk, a picture on the wall, a clock, a stack of books; plenty besides to plan with. */
const STUDY: InventoryObject[] = [
  at("door", 0, [80, 680, 960, 960], { salience: 0.7 }),
  at("desk", 0, [600, 40, 960, 620], { salience: 0.9 }),
  at("vase", 0, [430, 150, 590, 230], { salience: 0.6, features: ["can_lift"] }),
  at("framed_picture", 1, [150, 300, 400, 520], { salience: 0.7, features: ["wall_mounted"] }),
  at("bookshelf", 1, [80, 640, 920, 960], { salience: 0.8 }),
  at("dresser", 1, [560, 40, 950, 460], { salience: 0.8 }),
  at("wall_clock", 2, [100, 120, 250, 250], { salience: 0.6 }),
  at("cabinet", 2, [300, 500, 950, 950], { salience: 0.8 }),
  at("chest", 3, [600, 80, 900, 500], { salience: 0.6 }),
  at("rug", 3, [880, 100, 1000, 900], { salience: 0.4, fully_visible: false }),
  at("book_stack", 4, [500, 420, 620, 560], { salience: 0.5 }),
  at("nightstand", 4, [620, 380, 950, 640], { salience: 0.7 }),
  at("cushion", 4, [400, 60, 520, 260], { salience: 0.4 }),
];
/** Nothing here can be moved convincingly: too big, cut by the photo's edge, crowded, or not a thing anyone moves. */
const FIXED: InventoryObject[] = [
  at("door", 0, [80, 680, 960, 960], { salience: 0.7 }),
  at("desk", 0, [600, 40, 960, 620], { salience: 0.9 }),
  at("vase", 0, [430, 0, 590, 80], { salience: 0.6, fully_visible: false }),
  at("framed_picture", 1, [50, 100, 700, 900], { salience: 0.7, features: ["wall_mounted"] }),
  at("bookshelf", 1, [80, 640, 920, 960], { salience: 0.8 }),
  at("dresser", 2, [560, 40, 950, 460], { salience: 0.8 }),
  at("cabinet", 2, [300, 500, 950, 950], { salience: 0.8 }),
  at("chest", 3, [600, 80, 900, 500], { salience: 0.6 }),
  at("rug", 3, [880, 100, 1000, 900], { salience: 0.4, fully_visible: false }),
  at("cushion", 4, [400, 60, 520, 260], { salience: 0.4 }),
  at("nightstand", 4, [620, 380, 950, 640], { salience: 0.7 }),
  at("wardrobe", 4, [50, 650, 950, 980], { salience: 0.8 }),
];

const movedIn = (def: RoomDefinitionV2) => def.objects.find((o) => o.archetype === "Moved");

/** A room with a moved thing, planned with only that switch on. */
function withMoved(mode: Mode, want?: (o: ObjectDef) => boolean, rooms = [STUDY, FULL_15]): Ok {
  for (const inv of rooms) for (let i = 0; i < 60; i++) {
    const r = planRoom(inv, { mode, seed: `moved-${mode}-${i}`, randomInt: seededRandomInt(i), gadgets: ["moved"] });
    const m = r.ok ? movedIn(r.definition) : undefined;
    if (r.ok && m && (!want || want(m))) return r;
  }
  throw new Error(`no ${mode} room with a moved thing`);
}

const inside = (r: Rect, outer: Rect, eps = 1e-6) => r.x >= outer.x - eps && r.y >= outer.y - eps && r.x + r.w <= outer.x + outer.w + eps && r.y + r.h <= outer.y + outer.h + eps;
const overlapArea = (a: Rect, b: Rect) =>
  Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));

Deno.test("moved: only things that can be moved convincingly, a little, along their shelf or onto the next nail", () => {
  assertEquals(movedVariant({ type: "vase", features: [] }), "stood");
  assertEquals(movedVariant({ type: "framed_picture", features: ["wall_mounted"] }), "hung");
  assertEquals(movedVariant({ type: "framed_picture", features: [] }), "stood", "a frame on a desk stands");
  assertEquals(movedVariant({ type: "wall_clock", features: ["has_hands"] }), null, "a clock perception didn't see hung");
  assertEquals(movedVariant({ type: "wardrobe", features: ["has_doors"] }), null);
  assertEquals(movedVariant({ type: "cushion", features: ["can_lift"] }), null, "a cushion has no dust to keep its place");

  const vase: Rect = { x: 0.3, y: 0.4, w: 0.1, h: 0.18 };
  const ways = movesFor(vase, "stood", []);
  assertEquals(ways.length, 2, "either way along the shelf");
  for (const w of ways) {
    assert(movedLookOk(vase, "stood", w));
    assertEquals([w.dy, w.rot], [0, 0], "on the same shelf, upright");
    const along = Math.abs(w.dx) / vase.w;
    assert(along >= MOVED_SHIFT.stood.along[0] && along <= MOVED_SHIFT.stood.along[1], `${along}`);
    // What it covered lies where it was put, clear of its own patch, in the photo.
    const spot = movedSpot(vase, w, "stood");
    const shown = movedBox(vase, w);
    assert(inside(spot, shown), "under where it was put");
    assertEquals(overlapArea(spot, vase), 0, "never on its own patch");
    assert(spot.y + spot.h <= shown.y + shown.h && spot.y + spot.h > shown.y + shown.h * 0.8, "lying by its foot");
  }
  // Something beside it on one side: it went the other way. Both sides crowded, or something in front: it can't have moved.
  const books: Rect = { x: 0.41, y: 0.38, w: 0.12, h: 0.2 };
  assertEquals(movesFor(vase, "stood", [books]).map((w) => Math.sign(w.dx)), [-1]);
  assertEquals(movesFor(vase, "stood", [books, { x: 0.17, y: 0.4, w: 0.12, h: 0.2 }]), []);
  assertEquals(movesFor(vase, "stood", [{ x: 0.32, y: 0.5, w: 0.05, h: 0.06 }]), [], "a mug in front of it would be painted out with it");
  // The desk it stands on is no obstacle.
  assertEquals(movesFor(vase, "stood", [{ x: 0.05, y: 0.35, w: 0.7, h: 0.6 }]).length, 2);
  // Too big, too small, or at the photo's edge (where it was put would be out of the photo).
  assertEquals(movesFor({ x: 0.2, y: 0.2, w: 0.5, h: 0.5 }, "stood", []), []);
  assertEquals(movesFor({ x: 0.3, y: 0.3, w: 0.03, h: 0.05 }, "stood", []), []);
  assertEquals(movesFor({ x: 0.01, y: 0.4, w: 0.1, h: 0.18 }, "stood", []), []);
  assertEquals(movesFor({ x: 0.04, y: 0.4, w: 0.1, h: 0.18 }, "stood", []).map((w) => Math.sign(w.dx)), [1], "only the way with room");

  const picture: Rect = { x: 0.3, y: 0.15, w: 0.2, h: 0.24 };
  for (const t of [{ along: 0, down: 0, rot: 0 }, { along: 1, down: 1, rot: 0.99 }, { along: 0.5, down: 0.5, rot: 0.6 }]) {
    for (const w of movesFor(picture, "hung", [], t)) {
      assert(movedLookOk(picture, "hung", w), JSON.stringify(w));
      assert(w.dy > 0, "on a lower nail");
      assert(Math.abs(w.rot) >= MOVED_SHIFT.hung.rot[0] && Math.abs(w.rot) <= MOVED_SHIFT.hung.rot[1], `${w.rot}`);
      const spot = movedSpot(picture, w, "hung");
      assert(inside(spot, movedBox(picture, w)));
      assertEquals(overlapArea(spot, picture), 0);
    }
  }
  // Looks the planner never makes are refused.
  assertFalse(movedLookOk(vase, "stood", { dx: 0.2, dy: 0, rot: 0 }), "carried off");
  assertFalse(movedLookOk(vase, "stood", { dx: 0.01, dy: 0, rot: 0 }), "too little to see");
  assertFalse(movedLookOk(vase, "stood", { dx: 0.055, dy: 0.02, rot: 0 }), "floating");
  assertFalse(movedLookOk(picture, "hung", { dx: 0.1, dy: 0.01, rot: 20 }), "hanging askew");
  assertFalse(movedLookOk(vase, "stood", undefined));
});

Deno.test("moved: in every mode a thing is moved over a find, and put back it uncovers it", () => {
  for (const mode of MODES) {
    const r = withMoved(mode);
    assertEquals(planProblems(r, mode), [], mode);
    const { definition: def, secret } = r;
    const m = movedIn(def)!;
    assertEquals(def.objects.filter((o) => o.archetype === "Moved").length, 1);
    assert(m.moved && movedLookOk(m.box, m.variant as "stood" | "hung", m.moved), JSON.stringify(m.moved));
    assertEquals(m.controls.map((c) => c.id), [MOVED_CONTROL]);
    assertEquals(m.initial.home, false);
    // What it covers is public (the player sees it the moment it's home), and it is something small.
    assert(m.holds && (m.holds.items.length + m.holds.cards.length) > 0, "holds what it covers");
    for (const id of m.holds!.items) assert(movedCanHide({ item: id }, def.items), id);
    assert(featuredKinds(def).includes("moved"));
    const step = secret.steps.find((s) => s.motif === "moved")!;
    assertEquals(step.object, m.id);
    assertEquals(step.title, "Put it back");
    assert(step.why && step.why.includes(m.label), step.why);
    assert(/Press and hold/.test(step.hints[2]), step.hints[2]);

    // Looked at, nothing; put back, what it covered.
    const s0 = initialState(def);
    assertEquals(applyAction(def, secret, s0, { type: "inspect", object: m.id }).result.effects.filter((e) => e.do === "grant" || e.do === "show_card").length, 0);
    const home = applyAction(def, secret, s0, { type: "set_control", target: m.id, control: MOVED_CONTROL, value: true });
    const found = home.result.effects.filter((e) => e.do === "grant" || e.do === "show_card");
    assert(found.length > 0, mode);
    assert(found.every((e) => (e.do === "grant" ? m.holds!.items.includes(e.item) : e.do === "show_card" && (m.holds!.cards.includes(e.card) || def.items.some((i) => i.card === e.card)))));
    assert(home.result.effects.some((e) => e.do === "solved"));
    // The proven path puts it back before anything that needs what it covered.
    assert(r.report.ok, r.report.errors.join("; "));
    const path = r.report.path;
    const put = path.findIndex((a) => a.type === "set_control" && a.target === m.id && a.value === true);
    assert(put >= 0, `${mode}: never put back`);
    let s = initialState(def);
    for (const a of path) s = applyAction(def, secret, s, a).state;
    assert(s.completed, mode);
  }
});

Deno.test("moved: both a thing on a shelf and a picture on the wall get moved, and keys and notes are hidden under them", () => {
  const variants = new Set<string>(), finds = new Set<string>();
  for (const mode of MODES) for (let i = 0; i < 160; i++) { // (Most rooms roll no moved thing: MOVED_CHANCE.)
    const r = planRoom(STUDY, { mode, seed: `kinds-${i}`, randomInt: seededRandomInt(i), gadgets: ["moved"] });
    assertEquals(planProblems(r, mode), [], `${mode} ${i}`);
    const m = r.ok ? movedIn(r.definition) : undefined;
    if (!m) continue;
    variants.add(m.variant!);
    if (m.holds?.cards.length) finds.add("card");
    for (const id of m.holds?.items ?? []) finds.add(r.ok ? r.definition.items.find((x) => x.id === id)!.kind : "");
  }
  assert(variants.has("stood") && variants.has("hung"), [...variants].join());
  assert(finds.has("card") && finds.has("key"), [...finds].join());
  // Never the flashlight or a gadget: nothing that big lies under a vase.
  assertFalse(movedCanHide({ item: "t" }, [{ id: "t", name: "UV flashlight", kind: "tool" }]));
  assertFalse(movedCanHide({ item: "d" }, [{ id: "d", name: "Cipher wheel", kind: "decoder" }]));
  assert(movedCanHide({ item: "k" }, [{ id: "k", name: "Small key", kind: "key" }]));
  assert(movedCanHide({ note: ["digits_1"] }, []));
});

Deno.test("moved: a room with nothing to move plans without it, and by default it stays off until it is PLAYABLE", () => {
  for (const mode of MODES) for (let i = 0; i < 10; i++) {
    const r = planRoom(FIXED, { mode, seed: `fixed-${i}`, randomInt: seededRandomInt(i), gadgets: ["moved"] });
    assertEquals(planProblems(r, mode), [], `${mode} ${i}`);
    assert(r.ok && !movedIn(r.definition) && !r.definition.objects.some((o) => o.moved));
  }
  assert((GADGETS as readonly string[]).includes("moved"));
  if (!(PLAYABLE as readonly string[]).includes("moved")) {
    for (const mode of MODES) for (let i = 0; i < 8; i++) {
      const r = planRoom(STUDY, { mode, seed: `default-${i}`, randomInt: seededRandomInt(i) });
      assert(r.ok && !movedIn(r.definition), `${mode} ${i}`);
    }
  }
  // A thing that could only be moved doesn't make a too-small room plannable.
  const tiny = [obj("door", 0), obj("desk", 0), obj("pillow", 1), obj("bottle", 1), obj("bottle", 2), obj("bottle", 2)];
  const t = planRoom(tiny, { mode: "noir", seed: "tiny", randomInt: seededRandomInt(1), gadgets: ["moved"] });
  assert(!t.ok && t.reason === "too_few_objects");
});

Deno.test("moved: rooms with it prove out across seeds and modes, alongside every other gadget", () => {
  let n = 0;
  for (const mode of MODES) for (const inv of [STUDY, FULL_15]) for (let i = 0; i < 8; i++) {
    const r = planRoom(inv, { mode, seed: `many-${i}`, randomInt: seededRandomInt(200 + i), gadgets: GADGETS });
    assertEquals(planProblems(r, mode), [], `${mode} ${i}`);
    if (r.ok && movedIn(r.definition)) {
      n++;
      assert(simulate(r.definition, r.secret).ok);
    }
  }
  assert(n >= 6, `${n} rooms had a moved thing`);
});

Deno.test("moved: validation refuses a thing moved too far, a second one, a look on anything else, and a missing find", () => {
  const r = withMoved("noir");
  const { definition: def, secret } = r;
  const m = movedIn(def)!;
  const bad = (d: RoomDefinitionV2, s?: RoomSecretV2) => movedProblems(d, s);
  assertEquals(bad(def, secret), []);
  assertEquals(validateDefinition(def, secret), []);
  const set = (patch: Partial<ObjectDef>, id = m.id) => ({ ...def, objects: def.objects.map((o) => (o.id === id ? { ...o, ...patch } : o)) });
  assert(bad(set({ moved: { dx: m.box.w * 3, dy: 0, rot: 0 } })).length > 0, "carried off");
  assert(bad(set({ moved: undefined })).length > 0, "no look");
  const other = def.objects.find((o) => o.archetype !== "Moved" && !o.exit && !o.trace)!;
  assert(bad(set({ moved: m.moved }, other.id)).length > 0, "a look on something else");
  assert(bad(set({ archetype: "Moved", variant: "stood", moved: m.moved }, other.id)).length > 0, "two moved things");
  const noFind = { ...secret, rules: secret.rules.filter((x) => !(x.trigger.on === "control" && x.trigger.target === m.id)) };
  assert(bad(def, noFind).length > 0);
  // The same thing laid out on a photo: the look the planner made is the look the room has.
  const inv = [...STUDY, ...FULL_15].find((o) => boxToRect(o.box).x === m.box.x && boxToRect(o.box).y === m.box.y);
  if (inv) assertEquals(movedVariant(inv), m.variant);
});

Deno.test("moved: the author is told what was moved and keeps it moved", () => {
  const r = withMoved("crime_scene");
  const { definition: def, secret } = r;
  const m = movedIn(def)!;
  const brief = authorBrief(def, secret);
  assert(brief.includes(`${m.id} = `) && /moved it a little out of its place/.test(brief), "told");
  assert(/put the .* back where it belongs/.test(brief), "the case chain says it is put back");
  const answer = {
    bible: { story: "The killer covered something.", cast: "Vic: covered it.", clues: "Vic's." },
    objective: def.objective, brief: def.brief, intro: "The room is as you left it.", ending: "Done.",
    objects: def.objects.map((o) => ({ id: o.id, name: o.id === m.id ? "Blue glass vase" : o.label })),
    items: def.items.map((i) => ({ id: i.id, name: i.name })),
    cards: def.cards.map((c) => ({ id: c.id, title: c.title, text: c.text })),
    steps: secret.steps.map((s) => ({ id: s.id, title: s.title, hints: s.hints })),
    beats: [], options: [],
  };
  const out = applyAuthor(def, secret, parseAuthor(answer, def, secret));
  const after = movedIn(out.definition)!;
  assertEquals(after.moved, m.moved);
  assertEquals(after.holds, m.holds);
  assert(simulate(out.definition, out.secret).ok);
});
