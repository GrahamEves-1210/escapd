// The torn photograph (puzzles/torn.ts): its tears, how it plans, how it plays, and what happens when it can't.
import { assert, assertEquals, assertNotEquals } from "jsr:@std/assert@1";
import { applyAuthor, type AuthorText } from "./author.ts";
import { applyAction, initialState, renderCard } from "./engine.ts";
import { planRoom, type PlanResult } from "./planner.ts";
import { joinedKey, tearPrint, tornCarries, tornFrame, tornGroups, tornReveal, tornTree, TORN_LAYOUTS } from "./puzzles/torn.ts";
import { simulate } from "./simulate.ts";
import { BEDROOM_WITH_DOOR, FULL_15, obj, planProblems, seededRandomInt, SPARSE_5, syntheticInventory } from "./test_fixtures.ts";
import { type ItemDef, MODES, type Mode, type PlayState, type RoomDefinitionV2, type RoomSecretV2 } from "./types.ts";
import { validateDefinition } from "./validate.ts";

type Ok = Extract<PlanResult, { ok: true }>;
const OFFICE = [
  obj("door", 0), obj("desk", 0, { salience: 0.9 }), obj("safe", 1, { salience: 0.7, features: ["can_open", "has_doors"] }), obj("telephone", 0, { salience: 0.6 }),
  obj("filing_cabinet", 1, { salience: 0.8 }), obj("desk_lamp", 0), obj("bookshelf", 2, { salience: 0.8 }), obj("framed_picture", 2),
  obj("rug", 3, { salience: 0.4 }), obj("cushion", 3, { salience: 0.4 }), obj("mirror", 4),
];
const ROOMS = [OFFICE, FULL_15, BEDROOM_WITH_DOOR, ...Array.from({ length: 4 }, (_, i) => syntheticInventory(800 + i, 10 + i))];

const tornOf = (r: Ok) => r.definition.items.filter((i) => i.torn);
/** Rooms planned with the torn photograph switched on that use it. */
function withTorn(mode: Mode, want = 3): Ok[] {
  const out: Ok[] = [];
  for (const [k, inv] of ROOMS.entries()) for (let i = 0; i < 40 && out.length < want; i++) {
    const r = planRoom(inv, { mode, seed: `torn-${k}-${i}`, randomInt: seededRandomInt(i), gadgets: ["torn"] });
    if (r.ok && tornOf(r).length) out.push(r);
  }
  if (!out.length) throw new Error(`no ${mode} room with a torn photograph`);
  return out;
}

const shoelace = (pts: { x: number; y: number }[]) => Math.abs(pts.reduce((a, p, i) => { const q = pts[(i + 1) % pts.length]; return a + p.x * q.y - q.x * p.y; }, 0) / 2);

Deno.test("torn: every tear is its own line, and the pieces make one whole print", () => {
  const layouts = new Set<string>();
  for (const of of [3, 4]) for (let seed = 1; seed < 400; seed += 7) {
    const p = tearPrint(seed, of);
    layouts.add(p.layout);
    assert((TORN_LAYOUTS[of as 3 | 4] as readonly string[]).includes(p.layout));
    assertEquals(p.pieces.length, of);
    assert(tornTree(p), `${seed}/${of}: the tears join every piece`);
    // Together they cover the print, once (no overlap, no hole), and no piece is a sliver.
    const total = p.pieces.reduce((a, x) => a + shoelace(x.outline), 0);
    assert(Math.abs(total - 1) < 1e-3, `${seed}/${of}: pieces cover ${total}`);
    for (const piece of p.pieces) {
      assert(piece.area > 0.035, `${seed}/${of}: a piece of ${piece.area}`);
      assert(piece.outline.every((q) => q.x >= 0 && q.x <= 1 && q.y >= 0 && q.y <= 1));
    }
    assertEquals(new Set(p.pieces.map((x) => x.where)).size, of, "each piece has its own name");
    for (const e of p.edges) {
      // A tear runs from border to border, through both its pieces' outlines.
      const [a, b] = [e.path[0], e.path[e.path.length - 1]];
      const onEdge = (q: { x: number; y: number }) => [q.x, q.y].some((v) => v <= 0 || v >= 1);
      assert(onEdge(a) && onEdge(b), `${seed}/${of}: a tear ends on the border`);
      for (const q of e.path.slice(1, -1)) for (const i of [e.a, e.b]) assert(p.pieces[i].outline.some((v) => v.x === q.x && v.y === q.y));
    }
    // No two tears alike: each edge fits its partner only.
    for (let i = 0; i < p.edges.length; i++) for (let j = i + 1; j < p.edges.length; j++) {
      const far = p.edges[i].path.some((q) => Math.min(...p.edges[j].path.map((r) => Math.hypot(q.x - r.x, q.y - r.y))) > 0.08);
      assert(far, `${seed}/${of}: tears ${i} and ${j} are alike`);
    }
  }
  assertEquals([...layouts].sort(), ["band", "banded", "corner", "cornered", "strip"]);
  // Deterministic: the same seed tears the same way, another seed another way.
  assertEquals(JSON.stringify(tearPrint(4242, 3)), JSON.stringify(tearPrint(4242, 3)));
  assertNotEquals(JSON.stringify(tearPrint(4242, 3).edges), JSON.stringify(tearPrint(4243, 3).edges));
  // Groups from the joined edges.
  const p = tearPrint(77, 4);
  assertEquals(tornGroups(4, [], p).length, 4);
  assertEquals(tornGroups(4, [0], p).length, 3);
  assertEquals(tornGroups(4, [0, 1, 2], p), [[0, 1, 2, 3]]);
});

Deno.test("torn: the print shows the marked thing among the things round it", () => {
  const mark = { x: 0.4, y: 0.4, w: 0.1, h: 0.12 };
  const f = tornFrame(mark, [{ x: 0.55, y: 0.42, w: 0.1, h: 0.1 }, { x: 0.25, y: 0.38, w: 0.1, h: 0.15 }, { x: 0.9, y: 0.9, w: 0.08, h: 0.08 }]);
  assert(f.x <= 0.25 && f.x + f.w >= 0.65, JSON.stringify(f));
  assert(f.x + f.w < 0.9, "never so wide it loses the thing");
  assert(f.x >= 0 && f.y >= 0 && f.x + f.w <= 1 && f.y + f.h <= 1);
  const lone = tornFrame({ x: 0.9, y: 0.02, w: 0.08, h: 0.06 }, []);
  assert(lone.w >= 0.34 && lone.x + lone.w <= 1 && lone.y >= 0);
});

Deno.test("torn: rooms plan with it in every mode; pieces lie in different places; the ink marks what the writing is for", () => {
  for (const mode of MODES) for (const r of withTorn(mode)) {
    assertEquals(planProblems(r, mode), [], mode);
    const { definition: def, secret } = r;
    const looks = tornOf(r);
    const pieces = looks.filter((i) => i.variant === "piece");
    const whole = looks.find((i) => i.variant === "print")!;
    assert(pieces.length === 3 || pieces.length === 4);
    assert(pieces.every((p) => !p.card && /\b(snapshot|photograph)\b/i.test(p.name)), "a piece is drawn, never described");
    // Each piece turns up in its own place, a real container, and only there.
    const places = pieces.map((p) => {
      const rules = secret.rules.filter((x) => x.effects.some((e) => e.do === "grant" && e.item === p.id));
      assertEquals(rules.length, 1);
      const t = rules[0].trigger;
      return t.on === "control" ? t.target : t.on === "submit" || t.on === "use" ? t.object : "?";
    });
    assertEquals(new Set(places).size, pieces.length, `${mode}: pieces in ${places.join(", ")}`);
    // The print's back is its card: only writing, one or two values, never readable before it's whole.
    const card = def.cards.find((c) => c.id === whole.card)!;
    assertEquals(card.look, "photo");
    assert(!/\d/.test(card.text.replace(/\{\{[a-z0-9_]+\}\}/g, "")), card.text);
    const step = secret.steps.find((s) => s.motif === "torn_reveal")!;
    assert(step.why && !step.why.includes("{{"));
    const done = secret.rules.find((x) => x.step === step.id)!;
    assertEquals(done.trigger.on, "auto");
    assert(done.effects.some((e) => e.do === "show_card" && e.card === card.id));
    // No other card holds what the back says.
    for (const name of card.text.match(/\{\{([a-z0-9_]+)\}\}/g)!.map((m) => m.slice(2, -2))) {
      assertEquals(def.cards.filter((c) => c.text.includes(`{{${name}}}`)).map((c) => c.id), [card.id]);
      // The ink is on the thing that takes it (else the way out, for the door's own digits).
      const user = secret.rules.find((x) => x.when.some((c) => "eq" in c && "slot" in c.eq && (c.eq.slot === name || secret.slots[c.eq.slot]?.from?.includes(name))));
      const at = user && (user.trigger.on === "submit" ? user.trigger.object : user.trigger.on === "control" ? user.trigger.target : undefined);
      assert(at === whole.torn!.mark || whole.torn!.mark === def.finale.object, `${mode}: marked ${whole.torn!.mark}, used at ${at}`);
    }
    const mark = def.objects.find((o) => o.id === whole.torn!.mark)!;
    const f = whole.torn!.frame;
    assertEquals(mark.photo_index, whole.torn!.photo);
    assert(f.x <= mark.box.x + mark.box.w / 2 && f.x + f.w >= mark.box.x + mark.box.w / 2 && f.y <= mark.box.y + mark.box.h / 2 && f.y + f.h >= mark.box.y + mark.box.h / 2, "the print shows the mark");
    assertEquals(card.object, mark.id);
    // Everything about a piece is public, and it says nothing of the answer.
    assert(!JSON.stringify(looks).includes(renderCard(card, secret)));
  }
});

/** A state with every piece in hand (each grant fired, so a find isn't repeated). */
function holding(def: RoomDefinitionV2, secret: RoomSecretV2, ids: string[]): PlayState {
  const fired = secret.rules.filter((r) => r.effects.some((e) => e.do === "grant" && ids.includes(e.item))).map((r) => r.id);
  return { ...initialState(def), inventory: [...ids], fired };
}

Deno.test("torn: only partners join; joined edges are kept in the pieces' state; whole, the back reads", () => {
  for (const mode of MODES) {
    const [r] = withTorn(mode, 1);
    const { definition: def, secret } = r;
    const looks = tornOf(r);
    const pieces = looks.filter((i) => i.variant === "piece").sort((a, b) => a.torn!.piece! - b.torn!.piece!);
    const whole = looks.find((i) => i.variant === "print")!;
    const tear = tearPrint(whole.torn!.seed, whole.torn!.of);
    let s = holding(def, secret, pieces.map((p) => p.id));
    // Two pieces that don't meet don't join.
    const meets = (a: number, b: number) => tear.edges.some((e) => (e.a === a && e.b === b) || (e.a === b && e.b === a));
    for (let a = 0; a < pieces.length; a++) for (let b = a + 1; b < pieces.length; b++) {
      if (meets(a, b)) continue;
      assertEquals(applyAction(def, secret, s, { type: "combine", items: [pieces[a].id, pieces[b].id] }).result.outcome, "nothing");
    }
    tear.edges.forEach((e, k) => {
      const last = k === tear.edges.length - 1;
      const out = applyAction(def, secret, s, { type: "combine", items: [pieces[e.b].id, pieces[e.a].id] });
      assertEquals(out.result.outcome, "ok");
      if (!last) {
        // Joined so far, and remembered on both pieces (the app lays them together from this); nothing to read yet.
        assertEquals(out.state.items[pieces[e.a].id][joinedKey(k)], true);
        assertEquals(out.state.items[pieces[e.b].id][joinedKey(k)], true);
        assert(!out.result.effects.some((e) => e.do === "show_card"));
        // Joining the same edge again does nothing more.
        assertEquals(applyAction(def, secret, out.state, { type: "combine", items: [pieces[e.a].id, pieces[e.b].id] }).result.outcome, "nothing");
      } else {
        // The last tear: the pieces go, the whole print comes, and its back is read.
        assert(out.state.inventory.includes(whole.id));
        assert(pieces.every((p) => !out.state.inventory.includes(p.id) && !out.state.items[p.id]));
        const shown = out.result.effects.find((x) => x.do === "show_card");
        assert(shown && shown.do === "show_card" && shown.card === whole.card);
        assertEquals(shown.text, renderCard(def.cards.find((c) => c.id === whole.card)!, secret));
        assert(out.result.effects.some((x) => x.do === "solved"));
      }
      s = out.state;
    });
    // A piece not in hand can't be joined.
    const two = holding(def, secret, [pieces[tear.edges[0].a].id]);
    assertEquals(applyAction(def, secret, two, { type: "combine", items: [pieces[tear.edges[0].a].id, pieces[tear.edges[0].b].id] }).result.reason, "not_held");
    // The simulated player joins the print before using what its back says.
    const joinAt = r.report.path.findIndex((a) => a.type === "combine" && a.items.some((x) => pieces.some((p) => p.id === x)));
    assert(joinAt >= 0 && simulate(def, secret).ok);
  }
});

Deno.test("torn: the planner never puts it where it can't go, and a room that can't host it plans without it", () => {
  // Off by default, and never in a room planned without its switch.
  for (const mode of MODES) for (let i = 0; i < 8; i++) {
    const r = planRoom(FULL_15, { mode, seed: `off-${i}`, randomInt: seededRandomInt(i), gadgets: [] });
    assert(r.ok && !tornOf(r).length);
  }
  // A small room plans with the switch on, with or without a torn photograph, and always proves out.
  for (const mode of MODES) for (let i = 0; i < 16; i++) {
    const r = planRoom(SPARSE_5, { mode, seed: `small-${i}`, randomInt: seededRandomInt(i), gadgets: ["torn"] });
    assertEquals(planProblems(r, mode), [], `${mode} ${i}`);
  }
  // Values a photo's back doesn't carry (a ruling-out sentence, an offering, a cipher), or too many: no torn photograph.
  const host = { slots: { a: { kind: "option" as const, value: "x" }, b: { kind: "digits" as const, value: "1|2" }, c: { kind: "cipher" as const, value: "Q" }, t: { kind: "time" as const, value: "7:35" } }, meta: new Map([["t", { after: "P.S." }]]) };
  assert(!tornCarries(host, ["a"]) && !tornCarries(host, ["c"]) && !tornCarries(host, ["b", "b", "b"]) && !tornCarries(host, ["t"]));
  assert(tornCarries(host, ["b"]));
  // No budget for its own find: it declines before touching the room.
  const bare = { slots: host.slots, meta: host.meta } as unknown as Parameters<typeof tornReveal>[0];
  assertEquals(tornReveal(bare, ["b"], 1, 0, 0), null);
});

Deno.test("torn: the validator refuses a print that isn't whole, a tear that joins the wrong pieces, a mark off the photo", () => {
  const [r] = withTorn("noir", 1);
  const { definition: def, secret } = r;
  assertEquals(validateDefinition(def, secret), []);
  const broken = (f: (d: RoomDefinitionV2, s: RoomSecretV2) => void, re: RegExp) => {
    const d = structuredClone(def), s = structuredClone(secret);
    f(d, s);
    const errs = validateDefinition(d, s);
    assert(errs.some((e) => re.test(e)), `${re}: ${errs.join("; ")}`);
  };
  const pieces = (d: RoomDefinitionV2) => d.items.filter((i) => i.variant === "piece" && i.torn) as (ItemDef & { torn: NonNullable<ItemDef["torn"]> })[];
  broken((d) => { pieces(d)[0].torn.piece = pieces(d)[1].torn.piece; }, /every piece, once/);
  broken((d) => { pieces(d)[0].card = d.cards[0].id; }, /drawn, never described/);
  broken((d) => { const other = d.objects.find((o) => !o.trace && o.photo_index !== pieces(d)[0].torn.photo); if (other) for (const i of d.items) if (i.torn) i.torn.mark = other.id; }, /mark is a room object on its photo|photograph of what it marks/);
  broken((_, s) => { s.rules = s.rules.filter((x) => !(x.trigger.on === "combine" && x.effects.some((e) => e.do === "set_state" && e.key === joinedKey(0)))); }, /tear 0 joins its two pieces/);
  broken((d, s) => {
    const [a, , c] = pieces(d);
    s.rules.push({ id: "rule_extra", trigger: { on: "combine", items: [a.id, c.id] }, when: [], effects: [] });
  }, /only torn edges that meet join/);
  broken((_, s) => { const done = s.rules.find((x) => x.trigger.on === "auto" && x.effects.some((e) => e.do === "grant"))!; done.when = done.when.slice(1); }, /whole once every tear is joined/);
});

Deno.test("torn: the author's rewrite keeps the pieces called a photograph and the back as written", () => {
  const [r] = withTorn("crime_scene", 1);
  const { definition: def, secret } = r;
  const looks = tornOf(r);
  const whole = looks.find((i) => i.variant === "print")!;
  const text: AuthorText = {
    objects: new Map(), cards: new Map([[whole.card!, { title: "Party invitation", text: "Something else entirely" }]]), steps: new Map(), beats: new Map(), options: new Map(),
    items: new Map(looks.map((i, k) => [i.id, k === 0 ? "Glossy scrap" : `Torn photograph corner ${"ABCD"[k]}`])),
  };
  const out = applyAuthor(def, secret, text);
  const named = (id: string) => out.definition.items.find((i) => i.id === id)!.name;
  assertEquals(named(looks[0].id), looks[0].name, "a piece is still a photograph");
  assertEquals(named(looks[1].id), "Torn photograph corner B");
  const card = out.definition.cards.find((c) => c.id === whole.card)!;
  assertEquals(card.title, def.cards.find((c) => c.id === whole.card)!.title);
  assertEquals(card.text, def.cards.find((c) => c.id === whole.card)!.text);
  assert(out.definition.items.every((i) => !looks.some((l) => l.id === i.id) || i.torn));
  assertEquals(validateDefinition(out.definition, out.secret), []);
});
