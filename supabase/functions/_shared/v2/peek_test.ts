// The peek (puzzles/peek.ts): something wedged in a gap only seen at an angle (behind a hung picture, behind
// a shelf's books, under a sofa or a bed, down a cabinet's side), found once the app says it has been seen.
// Plans, solves, its hosts and story per mode, validation, the author, and the rooms that can't host it.
import { assert, assertEquals, assertFalse } from "jsr:@std/assert@1";
import { hostableArchetypes } from "./archetypes.ts";
import { applyAuthor, authorBrief, caseChain, parseAuthor } from "./author.ts";
import { applyAction, initialState } from "./engine.ts";
import { featuredKinds, GADGETS, PLAYABLE, planRoom, type PlanResult } from "./planner.ts";
import { PEEK_CONTROL, PEEK_PLACES, peekFrom, peekProblems, peekVariant, peekWhere, type PeekVariant } from "./puzzles/peek.ts";
import { simulate } from "./simulate.ts";
import { BEDROOM_WITH_DOOR, FULL_15, obj, planProblems, seededRandomInt } from "./test_fixtures.ts";
import type { InventoryObject } from "./taxonomy.ts";
import { MODES, type Mode, type PlayState, type RoomDefinitionV2, type RoomSecretV2 } from "./types.ts";
import { validateDefinition } from "./validate.ts";

type Ok = Extract<PlanResult, { ok: true }>;

/** A sitting room with a gap of every kind: a picture on the wall, a bookcase, a sofa, a dresser. */
const SITTING: InventoryObject[] = [
  obj("door", 0), obj("desk", 0, { salience: 0.9 }), obj("framed_picture", 0, { salience: 0.6 }), obj("sofa", 1, { salience: 0.8 }),
  obj("bookshelf", 1, { salience: 0.8 }), obj("dresser", 2, { salience: 0.8 }), obj("cushion", 2, { salience: 0.4 }),
  obj("rug", 3, { salience: 0.4 }), obj("wall_clock", 3, { salience: 0.6 }), obj("chest", 4, { salience: 0.6 }), obj("desk_lamp", 4, { salience: 0.5 }),
];
/** Nothing here has a gap to look into: no picture hung, no bookcase, nothing to look under or down the side of. */
const FLUSH: InventoryObject[] = [
  obj("door", 0), obj("desk", 0, { salience: 0.9 }), obj("chest", 1, { salience: 0.8 }), obj("rug", 1, { salience: 0.4 }),
  obj("cushion", 2, { salience: 0.4 }), obj("wall_clock", 2, { salience: 0.6 }), obj("radio", 3, { salience: 0.5 }),
  obj("trunk", 3, { salience: 0.6 }), obj("desk_lamp", 4, { salience: 0.5 }),
];
const ROOMS = [SITTING, FULL_15, BEDROOM_WITH_DOOR];

const peekOf = (def: RoomDefinitionV2) => def.objects.find((o) => o.archetype === "Peek");
/** planProblems, less its substring check on word codes ("CASH" holds ASH, "CLOAKROOM" OAK): those turn up with every switch off too. */
const problems = (r: PlanResult, mode: Mode) => planProblems(r, mode).filter((p) => !/^card text leaks/.test(p));

/** A room with a peek, planned with only that switch on. */
function withPeek(mode: Mode, rooms = ROOMS, from = 0): Ok {
  for (const inv of rooms) for (let i = from; i < from + 80; i++) {
    const r = planRoom(inv, { mode, seed: `peek-${mode}-${i}`, randomInt: seededRandomInt(i), gadgets: ["peek"] });
    if (r.ok && peekOf(r.definition)) return r;
  }
  throw new Error(`no ${mode} room with a peek`);
}

function parts(r: Ok) {
  const { definition: def, secret } = r;
  const gap = peekOf(def)!;
  const rule = secret.rules.find((x) => x.trigger.on === "control" && x.trigger.target === gap.id)!;
  const step = secret.steps.find((s) => s.id === rule.step)!;
  return { def, secret, gap, rule, step };
}

Deno.test("peek: the gap is one that thing really has, and each mode hides things where its story would", () => {
  const hung = { type: "framed_picture" as const, features: ["wall_mounted" as const] };
  assertEquals(peekVariant(hung, "noir"), "frame");
  assertEquals(peekVariant({ type: "framed_picture", features: [] }, "noir"), null, "a picture perception didn't see hung");
  assertEquals(peekVariant(hung, "crime_scene"), null, "nothing falls behind a hung picture");
  assertEquals(peekVariant({ type: "sofa", features: [] }, "crime_scene"), "under");
  assertEquals(peekVariant({ type: "bed", features: [] }, "paranormal"), "under");
  assertEquals(peekVariant({ type: "bookshelf", features: [] }, "noir"), "books");
  assertEquals(peekVariant({ type: "dresser", features: ["has_drawers"] }, "crime_scene"), "side");
  // Flat on the wall, small, soft or loose: no gap to look into.
  for (const t of ["poster", "calendar", "cushion", "rug", "chest", "book", "mug", "desk", "chair"] as const) {
    assertFalse(hostableArchetypes({ type: t, features: ["wall_mounted", "can_lift"] }).some((h) => h.archetype === "Peek"), t);
  }
  // Where one looks from: along the wall from the room's middle, down from above, up from below.
  assertEquals(peekFrom("frame", { x: 0.1, y: 0.2, w: 0.2, h: 0.2 }), "right");
  assertEquals(peekFrom("side", { x: 0.6, y: 0.2, w: 0.3, h: 0.5 }), "left");
  assertEquals(peekFrom("books", { x: 0.1, y: 0.2, w: 0.2, h: 0.2 }), "above");
  assertEquals(peekFrom("under", { x: 0.7, y: 0.5, w: 0.3, h: 0.3 }), "below");
  assertEquals(peekWhere("under", "bed"), "under the bed");
  assertEquals(peekWhere("books", "bookshelf"), "behind the books on the bookshelf");
  for (const mode of MODES) {
    const r = withPeek(mode);
    const { gap, step, def } = parts(r);
    assertEquals(problems(r, mode), [], mode);
    assert(PEEK_PLACES[mode].includes(gap.variant as PeekVariant), `${mode}: ${gap.variant}`);
    assertEquals(gap.controls.map((c) => c.id), [PEEK_CONTROL]);
    assertEquals(gap.initial, { [PEEK_CONTROL]: false });
    assertEquals(def.objects.filter((o) => o.archetype === "Peek").length, 1);
    assert(featuredKinds(def).includes("peek"));
    // Its story: a stash, something that slid, an offering; never a digit or a slot.
    const why = { noir: /stash/, crime_scene: /dropped and slid/, paranormal: /offering/ }[mode];
    if (!step.optional) assert(why.test(step.why ?? ""), `${mode}: ${step.why}`);
    assertFalse(/\d|\{\{/.test(step.why ?? ""));
    // The last rung says how to look (tilt, or drag where there's no tilt); the first only points at a kind of place.
    assert(/tilt the phone/.test(step.hints[2]) && /drag/.test(step.hints[2]), step.hints[2]);
    assertFalse(step.hints[0].includes(gap.label), step.hints[0]);
  }
});

Deno.test("peek: nothing is found until it has been seen; then it's there to take, and the room proves out", () => {
  for (const mode of MODES) {
    const r = withPeek(mode);
    const { def, secret, gap, rule } = parts(r);
    assert(r.report.ok, r.report.errors.join("; "));
    // What lies in the gap is public (the app draws it there from the start), and it is what the rule gives.
    const gives = rule.effects.flatMap((e) => (e.do === "grant" ? [e.item] : e.do === "show_card" ? [e.card] : []));
    assert(gap.holds, `${mode}: the gap holds nothing the app can draw`);
    assert(gives.length > 0 && gives.every((id) => gap.holds!.items.includes(id) || gap.holds!.cards.includes(id) ||
      def.items.some((i) => i.card === id)), `${mode}: ${gives.join(",")}`);
    // Looking at it, or "seen" set false, finds nothing.
    const s0: PlayState = initialState(def);
    const look = applyAction(def, secret, s0, { type: "inspect", object: gap.id });
    assertFalse(look.result.effects.some((e) => e.do === "grant" || e.do === "show_card"));
    assertFalse(applyAction(def, secret, s0, { type: "set_control", target: gap.id, control: PEEK_CONTROL, value: false }).result.effects.some((e) => e.do === "grant" || e.do === "show_card"));
    // Seen: it is found.
    const seen = applyAction(def, secret, s0, { type: "set_control", target: gap.id, control: PEEK_CONTROL, value: true });
    assert(seen.result.effects.some((e) => e.do === "grant" || e.do === "show_card"), mode);
    // Seen again: nothing more.
    const again = applyAction(def, secret, applyAction(def, secret, seen.state, { type: "set_control", target: gap.id, control: PEEK_CONTROL, value: false }).state,
      { type: "set_control", target: gap.id, control: PEEK_CONTROL, value: true });
    assertFalse(again.result.effects.some((e) => e.do === "grant" || e.do === "show_card"));
    // The winning path looks into the gap, and plays through.
    assert(r.report.path.some((a) => a.type === "set_control" && a.target === gap.id && a.value === true));
    let s = initialState(def);
    for (const a of r.report.path) s = applyAction(def, secret, s, a).state;
    assert(s.completed, mode);
  }
});

Deno.test("peek: a torch is never behind a hung picture (the gap is a finger's width); everything else fits a gap", () => {
  let frames = 0;
  for (const mode of ["noir", "paranormal"] as const) for (const inv of ROOMS) for (let i = 0; i < 30; i++) {
    const r = planRoom(inv, { mode, seed: `bulk-${mode}-${i}`, randomInt: seededRandomInt(i), gadgets: ["peek"] });
    if (!r.ok) continue;
    const gap = peekOf(r.definition);
    if (gap?.variant !== "frame") continue;
    frames++;
    const rule = r.secret.rules.find((x) => x.trigger.on === "control" && x.trigger.target === gap.id)!;
    for (const e of rule.effects) if (e.do === "grant") assert(r.definition.items.find((it) => it.id === e.item)?.kind !== "tool", `${mode} ${i}: a torch behind the frame`);
  }
  assert(frames > 0, "no picture was ever a peek");
});

Deno.test("peek: a room with no gap plans without it, the switch stays off until PLAYABLE, and it's never an empty herring", () => {
  for (const mode of MODES) for (let i = 0; i < 10; i++) {
    const r = planRoom(FLUSH, { mode, seed: `flush-${i}`, randomInt: seededRandomInt(i), gadgets: ["peek"] });
    assertEquals(problems(r, mode), [], `${mode} ${i}`);
    assert(r.ok && !peekOf(r.definition));
    // The very room it would be with the switch off.
    const plain = planRoom(FLUSH, { mode, seed: `flush-${i}`, randomInt: seededRandomInt(i), gadgets: [] });
    assert(plain.ok);
    assertEquals(r.definition, plain.definition);
    assertEquals(r.secret, plain.secret);
    // A crime scene's only gap behind a hung picture is no gap for it.
    const pic = planRoom([...FLUSH, obj("framed_picture", 2, { salience: 0.9 })], { mode: "crime_scene", seed: `pic-${i}`, randomInt: seededRandomInt(i), gadgets: ["peek"] });
    assert(pic.ok && !peekOf(pic.definition));
    // Switched off: the same rooms never have one, not even as scenery to tap.
    for (const inv of ROOMS) {
      const off = planRoom(inv, { mode, seed: `off-${i}`, randomInt: seededRandomInt(i), gadgets: [] });
      assert(off.ok && !peekOf(off.definition), `${mode} ${i}`);
    }
  }
  assert((GADGETS as readonly string[]).includes("peek"));
  if (!(PLAYABLE as readonly string[]).includes("peek")) {
    for (const mode of MODES) for (const inv of ROOMS) for (let i = 0; i < 6; i++) {
      const r = planRoom(inv, { mode, seed: `default-${i}`, randomInt: seededRandomInt(i) });
      assert(r.ok && !peekOf(r.definition), `${mode} ${i}`);
    }
  }
  // A sofa (a thing that could only be looked under) doesn't make a too-small room plannable.
  const tiny = [obj("door", 0), obj("desk", 0), obj("pillow", 1), obj("sofa", 1), obj("bed", 2), obj("armchair", 2)];
  const t = planRoom(tiny, { mode: "noir", seed: "tiny", randomInt: seededRandomInt(1), gadgets: ["peek"] });
  assert(!t.ok && t.reason === "too_few_objects");
});

Deno.test("peek: rooms with it prove out across seeds and modes, beside the switches already on too", () => {
  let n = 0, all = 0;
  for (const mode of MODES) for (const inv of ROOMS) for (let i = 0; i < 8; i++) {
    const r = planRoom(inv, { mode, seed: `many-${i}`, randomInt: seededRandomInt(200 + i), gadgets: ["peek"] });
    assertEquals(problems(r, mode), [], `${mode} ${i}`);
    if (r.ok && peekOf(r.definition)) {
      n++;
      assert(simulate(r.definition, r.secret).ok);
    }
    // (Beside the switches the app plays now: the rooms it would plan once this one is on.)
    const every = planRoom(inv, { mode, seed: `every-${i}`, randomInt: seededRandomInt(300 + i), gadgets: [...PLAYABLE, "peek"] });
    assertEquals(problems(every, mode), [], `${mode} ${i} every`);
    if (every.ok && peekOf(every.definition)) all++;
  }
  // Only some rooms look for a gap (puzzles/peek.ts PEEK_CHANCE; its share is distribution_test's): a few here.
  assert(n >= 6 && n <= 40, `${n} of 72 rooms had a peek`);
  assert(all >= 2, `${all} of 72 rooms had a peek beside the other switches`);
  // A player whose last case had one meets it less often.
  let fresh = 0, recent = 0;
  for (let i = 0; i < 80; i++) {
    const opts = { mode: "noir" as const, seed: `recent-${i}`, randomInt: seededRandomInt(i), gadgets: ["peek" as const] };
    if (peekOf((planRoom(SITTING, opts) as Ok).definition)) fresh++;
    const again = planRoom(SITTING, { ...opts, recent: [["peek"]] });
    if (again.ok && peekOf(again.definition)) recent++;
  }
  assert(recent < fresh, `recent ${recent}, fresh ${fresh}`);
});

Deno.test("peek: validation refuses a tampered peek", () => {
  const r = withPeek("noir");
  const { def, secret, gap, rule } = parts(r);
  const bad = (d: RoomDefinitionV2, s: RoomSecretV2) => validateDefinition(d, s).filter((e) => /peek/.test(e));
  assertEquals(bad(def, secret), []);
  assertEquals(peekProblems(def, secret), []);
  const seenAlready = { ...def, objects: def.objects.map((o) => (o.id === gap.id ? { ...o, initial: { [PEEK_CONTROL]: true } } : o)) };
  assert(bad(seenAlready, secret).length > 0);
  const locked = { ...def, objects: def.objects.map((o) => (o.id === gap.id ? { ...o, initial: { ...o.initial, locked: true } } : o)) };
  assert(bad(locked, secret).length > 0);
  const empty = { ...secret, rules: secret.rules.filter((x) => x !== rule) };
  assert(bad(def, empty).length > 0, "a peek that hides nothing");
  const waits = { ...secret, rules: secret.rules.map((x) => (x === rule ? { ...x, when: [...x.when, { if: "solved" as const, step: secret.steps[0].id }] } : x)) };
  assert(bad(def, waits).length > 0, "a find that waits on more than being seen");
  const twice = { ...def, objects: [...def.objects, { ...gap, id: `${gap.id}_2` }] };
  assert(peekProblems(twice).length > 0, "two peeks");
});

Deno.test("peek: the author is told where the gap is and keeps the room solvable", () => {
  const r = withPeek("paranormal");
  const { def, secret, gap } = parts(r);
  const brief = authorBrief(def, secret);
  assert(brief.includes(`${gap.id} = `) && brief.includes(peekWhere(gap.variant, gap.label)), "the brief doesn't say where the gap is");
  assert(caseChain(def, secret).includes(`look ${peekWhere(gap.variant, gap.label)}`));
  const answer = {
    bible: { story: "An offering, pushed into the dark.", cast: "Ada: left it.", clues: "Ada's." },
    objective: def.objective, brief: def.brief, intro: "The room is as you left it.", ending: "Done.",
    objects: def.objects.map((o) => ({ id: o.id, name: o.label })),
    items: def.items.map((i) => ({ id: i.id, name: i.name })),
    cards: def.cards.map((c) => ({ id: c.id, title: c.title, text: c.text })),
    steps: secret.steps.map((s) => ({ id: s.id, title: s.title, hints: s.hints })),
    beats: [], options: [],
  };
  const out = applyAuthor(def, secret, parseAuthor(answer, def, secret));
  assertEquals(peekOf(out.definition)?.holds, gap.holds);
  assert(simulate(out.definition, out.secret).ok);
});
