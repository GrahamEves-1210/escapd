// Fingerprints (puzzles/prints.ts), behind the "prints" switch: a print dusted up on a smooth thing in the
// room and lifted, then matched by eye against three prints on file. In a crime scene whose print it is
// answers who; in noir it says which of three numbers is the door's. Minting keeps one decoy with the same
// pattern and flow (so the mark decides); nothing says which matches.
import { assert, assertEquals, assertNotEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { applyAuthor, authorBrief, authorSystem, parseAuthor } from "./author.ts";
import { applyAction, initialState, renderCard } from "./engine.ts";
import { PLAYABLE, planRoom, type PlanResult, revealTool, seededRandom } from "./planner.ts";
import { DUSTABLE, isDustable, mintPrints, parsePrint, printCode, printProblems } from "./puzzles/prints.ts";
import { simulate } from "./simulate.ts";
import { BEDROOM_WITH_DOOR, FULL_15, obj, planProblems, seededRandomInt, SPARSE_5 } from "./test_fixtures.ts";
import type { Mode, RoomDefinitionV2, RoomSecretV2 } from "./types.ts";
import { validateDefinition } from "./validate.ts";

type Ok = Extract<PlanResult, { ok: true }>;
const OFFICE = [
  obj("door", 0), obj("desk", 0, { salience: 0.9 }), obj("safe", 1, { salience: 0.7, features: ["can_open", "has_doors"] }), obj("telephone", 0, { salience: 0.6 }),
  obj("filing_cabinet", 1, { salience: 0.8 }), obj("desk_lamp", 0), obj("bookshelf", 2, { salience: 0.8 }), obj("framed_picture", 2),
  obj("rug", 3, { salience: 0.4 }), obj("cushion", 3, { salience: 0.4 }), obj("mirror", 4),
];
const ROOMS = [OFFICE, FULL_15, BEDROOM_WITH_DOOR, SPARSE_5];
const dusted = (r: PlanResult): r is Ok => r.ok && r.definition.cards.some((c) => c.reveal === "dust");

/** Rooms of `mode` planned with only the prints switch on that use it. */
function withPrints(mode: Mode, want = 4): Ok[] {
  const out: Ok[] = [];
  for (const inv of ROOMS) for (let i = 0; i < 40 && out.length < want; i++) {
    const r = planRoom(inv, { mode, seed: `prints-${mode}-${i}`, randomInt: seededRandomInt(i), gadgets: ["prints"] });
    if (dusted(r)) out.push(r);
  }
  assert(out.length >= want, `only ${out.length} ${mode} rooms with prints`);
  return out;
}

const liftOf = (def: RoomDefinitionV2) => def.cards.find((c) => c.reveal === "dust")!;
const filesOf = (def: RoomDefinitionV2) => def.cards.filter((c) => c.look === "prints");
const codeOn = (text: string, secret: RoomSecretV2) => parsePrint(renderCard({ id: "", title: "", text: text.split("\n").pop()! }, secret))!;

Deno.test("prints: switched on (and off without the switch), crime scenes and noir rooms use it and prove out, hauntings never do", () => {
  assert(PLAYABLE.includes("prints"), "switched on");
  // Off when it isn't among the room's gadgets.
  for (const inv of ROOMS) for (let i = 0; i < 6; i++) {
    const r = planRoom(inv, { mode: "crime_scene", seed: `off-${i}`, randomInt: seededRandomInt(i), gadgets: PLAYABLE.filter((g) => g !== "prints") });
    assert(r.ok && !dusted(r));
  }
  for (const mode of ["crime_scene", "noir"] as const) for (const r of withPrints(mode)) {
    assertEquals(planProblems(r, mode), [], mode);
    assertEquals(printProblems(r.definition, r.secret), []);
    assert(r.summary.motifs.includes("dust"));
  }
  for (const inv of ROOMS) for (let i = 0; i < 10; i++) {
    const r = planRoom(inv, { mode: "paranormal", seed: `ghost-${i}`, randomInt: seededRandomInt(i), gadgets: ["prints"] });
    assertEquals(planProblems(r, "paranormal"), []);
    assert(!dusted(r));
  }
});

Deno.test("prints: minting gives the lift's print, one with its pattern and flow but another mark, and one of another pattern", () => {
  for (let k = 0; k < 400; k++) {
    const rand = seededRandomInt(k);
    const { match, decoy, other } = mintPrints((max) => rand(max));
    assertEquals([decoy.pattern, decoy.flow], [match.pattern, match.flow]);
    assertNotEquals(decoy.mark, match.mark);
    assertNotEquals(other.pattern, match.pattern);
    assertEquals(new Set([match.seed, decoy.seed, other.seed]).size, 3);
    for (const p of [match, decoy, other]) assertEquals(parsePrint(printCode(p)), p);
  }
  // A constant stream still mints (the seeds come from the tries), never spins.
  const flat = mintPrints((max, tries) => (tries * 7) % max);
  assertEquals(new Set([flat.match.seed, flat.decoy.seed, flat.other.seed]).size, 3);
  assertEquals(parsePrint("loop sideways scar 1234"), null);
});

Deno.test("prints: the lift is off a smooth room object, by the brush; the prints on file are drawn, never written", () => {
  for (const mode of ["crime_scene", "noir"] as const) for (const r of withPrints(mode)) {
    const { definition: def, secret } = r;
    const lift = liftOf(def);
    const on = def.objects.find((o) => o.id === lift.object)!;
    assert(isDustable(on.type) && DUSTABLE.includes(on.type), on.type);
    assertEquals(lift.text, `{{${lift.text.slice(2, -2)}}}`);
    const brush = def.items.find((i) => i.archetype === "Dust")!;
    assertEquals([brush.kind, brush.variant], ["tool", "brush"]);
    const files = filesOf(def);
    assertEquals(files.length, 3);
    // No digits and no pattern words outside placeholders: the app draws every print.
    for (const c of [lift, ...files]) {
      assert(!/[0-9]/.test(c.text.replace(/\{\{[^}]*\}\}/g, "")), c.text);
      assert(!/\b(loop|whorl|arch|scar|match)/i.test(c.text.replace(/\{\{[^}]*\}\}/g, "")), c.text);
    }
    const lp = codeOn(lift.text, secret);
    const ps = files.map((c) => codeOn(c.text, secret));
    assertEquals(ps.filter((p) => printCode(p) === printCode(lp)).length, 1);
    assertEquals(ps.filter((p) => p.pattern === lp.pattern && p.flow === lp.flow && p.mark !== lp.mark).length, 1);
    assertEquals(ps.filter((p) => p.pattern !== lp.pattern).length, 1);
    if (mode === "crime_scene") {
      // Each ten-print card names its suspect by their option; the three suspects, once each.
      const names = files.map((c) => secret.slots[c.text.split("\n")[0].slice(2, -2)]?.value);
      assert(def.finale.kind === "accusation");
      assertEquals(names.sort(), def.finale.suspects.map((s) => s.id).sort());
    } else {
      // Each labelled thing: a name, a number beside the wheel marks, a print.
      for (const c of files) assertEquals(c.text.split("\n").length, 3, c.text);
      assertEquals(new Set(files.map((c) => c.title)).size, 3);
    }
  }
});

Deno.test("prints: it solves only through the lift: brushing the thing, then naming whose print it is", () => {
  for (const mode of ["crime_scene", "noir"] as const) for (const r of withPrints(mode, 3)) {
    const { definition: def, secret } = r;
    const lift = liftOf(def);
    const brush = def.items.find((i) => i.archetype === "Dust")!;
    // The winning path brushes the thing.
    assert(r.report.path.some((a) => a.type === "use_item" && a.item === brush.id && a.object === lift.object), mode);
    // The brush on it lifts the print: the card shown is the matching print's, stroke for stroke.
    const got = applyAction(def, secret, { ...initialState(def), inventory: [brush.id] }, { type: "use_item", item: brush.id, object: lift.object! });
    const shown = got.result.effects.find((e) => e.do === "show_card");
    assert(shown && shown.do === "show_card" && shown.card === lift.id);
    const match = filesOf(def).find((c) => printCode(codeOn(c.text, secret)) === shown.text)!;
    assert(match, shown.text);
    // What the match says waits for the lift: without the brush's rule the room can't be solved.
    const gated = Object.entries(secret.slots).filter(([, s]) => s.lifted === lift.id).map(([n]) => n);
    assertEquals(gated.length, 1);
    assertStringIncludes(match.text, `{{${gated[0]}}}`);
    const blind = { ...secret, rules: secret.rules.filter((x) => !(x.trigger.on === "use" && x.trigger.item === brush.id)) };
    const report = simulate(def, blind, { maxStates: 6000 });
    assert(!report.ok && report.errors.some((e) => /unsolvable|never reachable/.test(e)), report.errors.join("; "));
    if (mode === "crime_scene") {
      // The print answers who: the suspect on the matching card is the accusation's.
      const submit = secret.rules.find((x) => x.trigger.on === "submit" && x.effects.some((e) => e.do === "complete"))!;
      const answer = secret.slots[(submit.when[0] as { eq: { slot: string } }).eq.slot];
      assertEquals(secret.slots[answer.from![0]].from, [gated[0]]);
      assertEquals(secret.slots[gated[0]].value, answer.value.split("|")[0]);
    } else {
      // The number on the matching thing is a part of the door's code.
      const code = Object.values(secret.slots).find((s) => s.kind === "code" && s.from?.includes(gated[0]));
      assert(code, "the matching thing's number is the door's");
    }
  }
});

Deno.test("prints: the validator refuses prints that break the rules", () => {
  const [r] = withPrints("crime_scene", 1);
  const { definition: def, secret } = r;
  const slotOf = (c: { text: string }) => c.text.split("\n").pop()!.slice(2, -2);
  const lp = codeOn(liftOf(def).text, secret);
  const decoy = filesOf(def).find((c) => { const p = codeOn(c.text, secret); return p.pattern === lp.pattern && printCode(p) !== printCode(lp); })!;
  const with_ = (value: string) => ({ ...secret, slots: { ...secret.slots, [slotOf(decoy)]: { ...secret.slots[slotOf(decoy)], value } } });
  // Two matches, or a decoy that differs only in how it's drawn: the mark no longer decides.
  assert(validateDefinition(def, with_(printCode(lp))).some((e) => /prints on file/.test(e)));
  assert(validateDefinition(def, with_(printCode({ ...lp, seed: lp.seed === 9999 ? 1000 : lp.seed + 1 }))).some((e) => /prints on file/.test(e)));
  // A lift off a cushion, or with no brush to raise it.
  const cushion = def.objects.find((o) => o.type === "cushion" || o.type === "rug");
  if (cushion) {
    const off = { ...def, cards: def.cards.map((c) => (c.reveal === "dust" ? { ...c, object: cushion.id } : c)) };
    assert(validateDefinition(off, secret).some((e) => /smooth room object/.test(e)));
  }
  const noBrush = { ...def, items: def.items.map((i) => (i.archetype === "Dust" ? { ...i, archetype: undefined, variant: undefined } : i)) };
  assert(validateDefinition(noBrush, secret).some((e) => /the brush/.test(e)));
});

Deno.test("prints: a room with nothing smooth to dust plans without it", () => {
  const SOFT = [
    obj("door", 0), obj("bookshelf", 0, { salience: 0.8 }), obj("pillow", 1), obj("cushion", 1, { salience: 0.5 }), obj("rug", 2, { salience: 0.4 }),
    obj("poster", 2, { salience: 0.6 }), obj("book", 3), obj("plant_pot", 3, { label: "snake plant" }), obj("bed", 4, { salience: 0.9 }), obj("wardrobe", 4, { salience: 0.8 }),
  ];
  // (The door is the way out, never dusted.)
  const pool = SOFT.filter((o) => o.type !== "door");
  assert(!pool.some((o) => isDustable(o.type)));
  for (let i = 0; i < 40; i++) assertNotEquals(revealTool(pool, seededRandom(`soft-${i}`), new Set(["prints"]), "crime_scene"), "dust");
  for (const mode of ["crime_scene", "noir"] as const) for (let i = 0; i < 8; i++) {
    const r = planRoom(SOFT, { mode, seed: `soft-${i}`, randomInt: seededRandomInt(i), gadgets: ["prints"] });
    assertEquals(planProblems(r, mode), [], `${mode} ${i}`);
    assert(!dusted(r));
  }
});

Deno.test("prints: the author is told prints are drawn, and a rewrite never touches a print card's text", () => {
  for (const mode of ["crime_scene", "noir"] as const) {
    const [r] = withPrints(mode, 1);
    const { definition: def, secret } = r;
    assertStringIncludes(authorSystem(def), "A fingerprint is drawn by the game");
    const brief = authorBrief(def, secret);
    for (const c of [liftOf(def), ...filesOf(def)]) assertStringIncludes(brief, `${c.id} "${c.title}" (a fingerprint the game draws`);
    const text = parseAuthor({
      bible: { story: "s", cast: "c", clues: "k" }, objective: def.objective, brief: def.brief, intro: "i", ending: "e",
      objects: [], items: [], steps: [], beats: [], options: [],
      cards: def.cards.map((c) => ({ id: c.id, title: c.title, text: `A whorl, it matches. ${c.text}` })),
    }, def, secret);
    const out = applyAuthor(def, secret, text);
    for (const c of [liftOf(def), ...filesOf(def)]) assertEquals(out.definition.cards.find((x) => x.id === c.id)!.text, c.text);
    assertEquals(validateDefinition(out.definition, out.secret), []);
  }
});
