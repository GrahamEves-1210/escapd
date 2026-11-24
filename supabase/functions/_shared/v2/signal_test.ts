// The signal (puzzles/signal.ts): a lamp switched on, a candle lit or a crooked frame straightened pulses a
// three-wheel lock's code in counted groups. Plans, solves, its minting rules, and the rooms that can't host it.
import { assert, assertEquals, assertFalse } from "jsr:@std/assert@1";
import { applyAuthor, authorBrief, parseAuthor } from "./author.ts";
import { applyAction, initialState, renderCard } from "./engine.ts";
import { featuredKinds, GADGETS, PLAYABLE, planRoom, type PlanResult } from "./planner.ts";
import {
  hasSignalSource, mintSignal, SIGNAL_CONTROL, SIGNAL_SOURCES, SIGNAL_TIMING, signalCodeOk, signalDigits, signalSchedule, signalSpoken, signalVariant,
  type SignalVariant,
} from "./puzzles/signal.ts";
import { simulate } from "./simulate.ts";
import { BEDROOM_WITH_DOOR, FULL_15, obj, planProblems, seededRandomInt, SPARSE_5 } from "./test_fixtures.ts";
import type { InventoryObject } from "./taxonomy.ts";
import { MODES, type Mode, type PlayState, type RoomDefinitionV2, type RoomSecretV2 } from "./types.ts";
import { validateDefinition } from "./validate.ts";

type Ok = Extract<PlanResult, { ok: true }>;

/** A study with a lamp, a candle and a picture on the wall: each mode has a source to pick. */
const STUDY: InventoryObject[] = [
  obj("door", 0), obj("desk", 0, { salience: 0.9 }), obj("desk_lamp", 0, { salience: 0.7 }), obj("cabinet", 1, { salience: 0.8 }),
  obj("bookshelf", 1, { salience: 0.8 }), obj("candle", 2, { salience: 0.5 }), obj("framed_picture", 2, { salience: 0.6 }),
  obj("rug", 3, { salience: 0.4 }), obj("cushion", 3, { salience: 0.4 }), obj("chest", 3, { salience: 0.6 }), obj("wall_clock", 4, { salience: 0.6 }),
];
/** A paranormal parlour with candles and pictures but no lamp. */
const PARLOUR: InventoryObject[] = [
  obj("door", 0), obj("dresser", 0, { salience: 0.9 }), obj("candle", 0, { salience: 0.5 }), obj("mirror", 1, { salience: 0.7 }),
  obj("bookshelf", 1, { salience: 0.8 }), obj("framed_picture", 2, { salience: 0.6 }), obj("chest", 2, { salience: 0.7 }),
  obj("cushion", 3, { salience: 0.4 }), obj("rug", 3, { salience: 0.4 }), obj("wall_clock", 4, { salience: 0.6 }),
];
/** Nothing here can signal: no lamp, no candle, nothing hung on a wall. */
const DARK_ROOM: InventoryObject[] = [
  obj("door", 0), obj("desk", 0, { salience: 0.9 }), obj("cabinet", 1, { salience: 0.8 }), obj("bookshelf", 1, { salience: 0.8 }),
  obj("rug", 2, { salience: 0.4 }), obj("cushion", 2, { salience: 0.4 }), obj("chest", 3, { salience: 0.6 }), obj("wall_clock", 3, { salience: 0.6 }),
  obj("radio", 4, { salience: 0.5 }),
];
const ROOMS = [STUDY, PARLOUR, FULL_15, BEDROOM_WITH_DOOR, SPARSE_5];

const signalOf = (def: RoomDefinitionV2) => def.cards.find((c) => c.reveal === "signal");

/** A room with the signal, planned with only that switch on. */
function withSignal(mode: Mode, rooms = ROOMS): Ok {
  for (const inv of rooms) for (let i = 0; i < 40; i++) {
    const r = planRoom(inv, { mode, seed: `signal-${mode}-${i}`, randomInt: seededRandomInt(i), gadgets: ["signal"] });
    if (r.ok && signalOf(r.definition)) return r;
  }
  throw new Error(`no ${mode} room with a signal`);
}

function parts(r: Ok) {
  const { definition: def, secret } = r;
  const card = signalOf(def)!;
  const source = def.objects.find((o) => o.archetype === "Signal")!;
  const name = card.text.slice(2, -2);
  const lockRule = secret.rules.find((x) => x.trigger.on === "submit" && x.when.some((c) => c.if === "submitted" && "slot" in c.eq && c.eq.slot === name))!;
  const lock = def.objects.find((o) => lockRule.trigger.on === "submit" && o.id === lockRule.trigger.object)!;
  return { def, secret, card, source, lock, code: secret.slots[name] };
}

Deno.test("signal: the rhythm is countable, and a screen reader hears the counts", () => {
  const { pulses, period } = signalSchedule([3, 1, 4]);
  assertEquals(pulses.length, 8);
  assertEquals(pulses.map((p) => p.group), [0, 0, 0, 1, 2, 2, 2, 2]);
  const t = SIGNAL_TIMING;
  // Within a group, a pulse every on + off; between groups, a clear gap; then the long dark before it repeats.
  assertEquals(pulses[1].at - pulses[0].at, t.on + t.off);
  assertEquals(pulses[3].at - (pulses[2].at + t.on), t.between);
  assertEquals(period - (pulses[7].at + t.on), t.pause);
  assert(t.between >= 3 * t.off && t.pause >= 2.5 * t.between, "a group gap reads apart from a pulse gap, the pause from both");
  assertEquals(signalSpoken([3, 1, 4]), "three, one, four");
  assertEquals(signalDigits("314"), [3, 1, 4]);
  assertEquals(signalDigits("3 1 4"), [3, 1, 4]);
  for (const bad of ["304", "374", "333", "123", "654", "31", "3141", "", undefined]) assertEquals(signalDigits(bad), null, String(bad));
});

Deno.test("signal: minting gives three counts of one to six, never all alike or a run, never twice in a room", () => {
  for (const d of [[1, 1, 2], [6, 1, 6], [3, 1, 4], [2, 4, 6]]) assert(signalCodeOk(d), d.join(""));
  for (const d of [[0, 1, 2], [7, 1, 2], [2, 2, 2], [1, 2, 3], [4, 3, 2], [1, 2], [1, 2, 3, 4]]) assertFalse(signalCodeOk(d), d.join(""));
  // A poor stream (always the same draw) still ends: like the planner, the host falls back to another stream.
  const fallback = seededRandomInt(9);
  const host = { values: new Set<string>(), int: (max: number, tries: number) => (tries < 24 ? 0 : fallback(max)) };
  const seen = new Set<string>();
  for (let i = 0; i < 40; i++) {
    const m = mintSignal(host);
    const d = m.value.split("|").map(Number);
    assert(signalCodeOk(d), m.value);
    assertEquals(m.text, d.join(""));
    assertFalse(seen.has(m.value), m.value);
    seen.add(m.value);
  }
});

Deno.test("signal: the source is the room's own, and each mode reaches for what fits it", () => {
  assertEquals(signalVariant({ type: "desk_lamp", features: ["light_source"] }, "noir"), "lamp");
  assertEquals(signalVariant({ type: "candle", features: [] }, "noir"), null);
  assertEquals(signalVariant({ type: "candle", features: [] }, "paranormal"), "candle");
  assertEquals(signalVariant({ type: "framed_picture", features: ["wall_mounted"] }, "paranormal"), "frame");
  assertEquals(signalVariant({ type: "framed_picture", features: [] }, "paranormal"), null, "a picture perception didn't see hung");
  assertEquals(signalVariant({ type: "framed_picture", features: ["wall_mounted"] }, "crime_scene"), null, "pictures knock only in a haunting");
  assertFalse(hasSignalSource(DARK_ROOM, "paranormal"));
  for (const mode of MODES) {
    const r = withSignal(mode);
    const { source, card, lock, code, def } = parts(r);
    assertEquals(planProblems(r, mode), [], mode);
    const variant = source.variant as SignalVariant;
    assert(SIGNAL_SOURCES[mode].includes(variant), `${mode}: ${variant}`);
    assertEquals(source.controls.map((c) => c.id), [SIGNAL_CONTROL[variant]]);
    assertEquals(source.initial[SIGNAL_CONTROL[variant]], false);
    // The card is its placeholder and nothing else; the lock has three wheels of digits.
    assert(/^\{\{[a-z0-9_]+\}\}$/.test(card.text), card.text);
    assertEquals(lock.submit, { kind: "wheels", alphabet: "digits", count: 3 });
    assert(signalCodeOk(code.value.split("|").map(Number)), code.value);
    assertEquals(def.objects.filter((o) => o.archetype === "Signal").length, 1);
    assert(featuredKinds(def).includes("signal"));
  }
  // A haunting with no lamp still signals, through a candle or a picture.
  const p = withSignal("paranormal", [PARLOUR]);
  assert(["candle", "frame"].includes(parts(p).source.variant!));
});

Deno.test("signal: nothing shows until the source is set going; then the counts open the lock, and the room proves out", () => {
  for (const mode of MODES) {
    const r = withSignal(mode);
    const { def, secret, card, source, lock, code } = parts(r);
    assert(r.report.ok, r.report.errors.join("; "));
    const control = SIGNAL_CONTROL[source.variant as SignalVariant];
    // Looking at it, or setting it to false, shows nothing.
    const s0: PlayState = initialState(def);
    assertFalse(applyAction(def, secret, s0, { type: "set_control", target: source.id, control, value: false }).result.effects.some((e) => e.do === "show_card"));
    // Set going: the card arrives, its text the counts.
    const on = applyAction(def, secret, s0, { type: "set_control", target: source.id, control, value: true });
    const shown = on.result.effects.find((e) => e.do === "show_card" && e.card === card.id);
    assert(shown && shown.do === "show_card");
    assertEquals(signalDigits(shown.text), code.value.split("|").map(Number));
    assertEquals(renderCard(card, secret), code.text);
    assert(on.result.effects.some((e) => e.do === "solved"));
    // The lock's step waits on the signal's; the winning path sets it going before the lock opens.
    const lockStep = secret.steps.find((s) => s.object === lock.id && s.motif === "contain_lock")!;
    const signalStep = secret.steps.find((s) => s.motif === "signal_reveal")!;
    assertEquals(signalStep.object, source.id);
    assert(lockStep.requires.includes(signalStep.id));
    const path = r.report.path;
    const lit = path.findIndex((a) => a.type === "set_control" && a.target === source.id && a.value === true);
    const opened = path.findIndex((a) => a.type === "submit" && a.object === lock.id);
    assert(lit >= 0 && opened > lit, `${mode}: lit ${lit}, opened ${opened}`);
    // Played through, the room completes.
    let s = initialState(def);
    for (const a of path) s = applyAction(def, secret, s, a).state;
    assert(s.completed, mode);
    // Switched off and on again, nothing new: the code was seen once.
    const off = applyAction(def, secret, on.state, { type: "set_control", target: source.id, control, value: false });
    assertEquals(applyAction(def, secret, off.state, { type: "set_control", target: source.id, control, value: true }).result.effects.filter((e) => e.do === "show_card").length, 0);
  }
});

Deno.test("signal: a room that can't host it plans without it, and by default it stays off until it is PLAYABLE", () => {
  for (const mode of MODES) for (let i = 0; i < 10; i++) {
    const r = planRoom(DARK_ROOM, { mode, seed: `dark-${i}`, randomInt: seededRandomInt(i), gadgets: ["signal"] });
    assertEquals(planProblems(r, mode), [], `${mode} ${i}`);
    assert(r.ok && !signalOf(r.definition) && !r.definition.objects.some((o) => o.archetype === "Signal"));
    // A crime scene's candle doesn't signal (it would be a haunting's).
    const candles = planRoom([...DARK_ROOM, obj("candle", 2, { salience: 0.9 })], { mode: "crime_scene", seed: `candle-${i}`, randomInt: seededRandomInt(i), gadgets: ["signal"] });
    assert(candles.ok && !signalOf(candles.definition));
  }
  // The switch: in GADGETS, and only in rooms once the lead adds it to PLAYABLE.
  assert((GADGETS as readonly string[]).includes("signal"));
  if (!(PLAYABLE as readonly string[]).includes("signal")) {
    for (const mode of MODES) for (const inv of ROOMS) for (let i = 0; i < 6; i++) {
      const r = planRoom(inv, { mode, seed: `default-${i}`, randomInt: seededRandomInt(i) });
      assert(r.ok && !signalOf(r.definition), `${mode} ${i}`);
    }
  }
  // A candle alone (a thing that could only signal) doesn't make a too-small room plannable.
  const tiny = [obj("door", 0), obj("desk", 0), obj("pillow", 1), obj("candle", 1), obj("candle", 2), obj("candle", 2)];
  const t = planRoom(tiny, { mode: "paranormal", seed: "tiny", randomInt: seededRandomInt(1), gadgets: ["signal"] });
  assert(!t.ok && t.reason === "too_few_objects");
});

Deno.test("signal: rooms with it prove out across seeds and modes", () => {
  let n = 0;
  for (const mode of MODES) for (const inv of ROOMS) for (let i = 0; i < 8; i++) {
    const r = planRoom(inv, { mode, seed: `many-${i}`, randomInt: seededRandomInt(100 + i), gadgets: GADGETS });
    assertEquals(planProblems(r, mode), [], `${mode} ${i}`);
    if (r.ok && signalOf(r.definition)) {
      n++;
      assert(simulate(r.definition, r.secret).ok);
    }
  }
  assert(n >= 5, `${n} rooms signalled`);
});

Deno.test("signal: validation refuses a tampered signal", () => {
  const r = withSignal("noir");
  const { def, secret, card, code, lock } = parts(r);
  const name = card.text.slice(2, -2);
  const bad = (d: RoomDefinitionV2, s: RoomSecretV2) => validateDefinition(d, s).filter((e) => /signal|drawn card/.test(e));
  assertEquals(bad(def, secret), []);
  const withText = { ...def, cards: def.cards.map((c) => (c.id === card.id ? { ...c, text: `Blinks: ${c.text}` } : c)) };
  assert(bad(withText, secret).length > 0);
  for (const v of ["3|0|4", "3|7|4", "2|2|2", "1|2|3"]) {
    assert(bad(def, { ...secret, slots: { ...secret.slots, [name]: { ...code, value: v } } }).length > 0, v);
  }
  const fourWheels = { ...def, objects: def.objects.map((o) => (o.id === lock.id ? { ...o, submit: { kind: "wheels" as const, alphabet: "digits" as const, count: 4 } } : o)) };
  assert(bad(fourWheels, secret).length > 0);
  const noRule = { ...secret, rules: secret.rules.filter((x) => !x.effects.some((e) => e.do === "show_card" && e.card === card.id)) };
  assert(bad(def, noRule).length > 0);
});

Deno.test("signal: the author keeps the card its placeholder, is told what the source does, and never sees the counts", () => {
  const r = withSignal("paranormal");
  const { def, secret, card, code, source } = parts(r);
  const brief = authorBrief(def, secret);
  assert(!brief.includes(code.text!), "the counts leaked");
  assert(brief.includes(`${source.id} = `) && /pulses a code/.test(brief));
  const answer = {
    bible: { story: "A lamp left loose on purpose.", cast: "Vic: set it up.", clues: "Vic's." },
    objective: def.objective, brief: def.brief, intro: "The room is as you left it.", ending: "Done.",
    objects: def.objects.map((o) => ({ id: o.id, name: o.label })),
    items: def.items.map((i) => ({ id: i.id, name: i.name })),
    cards: def.cards.map((c) => ({ id: c.id, title: c.title, text: `It blinks three times. ${c.text}` })),
    steps: secret.steps.map((s) => ({ id: s.id, title: s.title, hints: s.hints })),
    beats: [], options: [],
  };
  const out = applyAuthor(def, secret, parseAuthor(answer, def, secret));
  assertEquals(out.definition.cards.find((c) => c.id === card.id)!.text, card.text);
  assert(simulate(out.definition, out.secret).ok);
});
