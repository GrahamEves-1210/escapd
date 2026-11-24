// Fingerprints: dusted up, lifted, and matched by eye.
//
// The player finds a fingerprint brush (a held tool: a brush and a jar of powder). On a smooth thing in the
// room (a glass, a telephone, a lamp, a mirror, a desk top: DUSTABLE, by the object's real type) the brush
// raises a latent print where it has been, denser with each stroke; lifted on tape, it goes into the
// casebook. Against it stand three prints on file, drawn as real impressions: one is the same print, one has
// the same pattern running the same way but another mark (a scar, a break in the ridges, a missing edge),
// one is another pattern altogether. Nothing says which matches: the player compares.
//
//   crime scene: the three suspects' ten-print cards. Whose print it is names who handled the thing, and
//                that answers the accusation's first question (its other two stay the evidence's).
//   noir:        three labelled things (a calling card, a coaster), each with a name, a number in pencil and
//                its owner's print. Whose print it is says which number is the door's.
//
// Cards. The lift: reveal "dust", `object` the thing it came off, text exactly `{{print}}`. A print on file:
// look "prints", first line the name, last line `{{print}}`, a noir thing's number between. A print's code
// is "<pattern> <flow> <mark> <seed>" ("loop right scar 4821"): the app draws it (src/play2/tools/prints.ts);
// the same code is the same print, stroke for stroke. What the matching card says counts only once the lift
// is in hand (SlotValue.lifted; the simulator reads it so).
import { PRINT_COPY } from "../copy.ts";
import type { InventoryObject, ObjectType } from "../taxonomy.ts";
import {
  type AccuseOption, type CardDef, type CardLook, type Condition, type Effect, type ItemDef, type Mode, type MotifId, type RoomDefinitionV2, type RoomSecretV2,
  type SlotKind, type SlotValue, TRACE_PATTERNS, type TracePattern, type Trigger,
} from "../types.ts";

/** Which way the ridges run: a loop opens to that side, a whorl turns that way, an arch leans that way. */
export const PRINT_FLOWS = ["left", "right"] as const;
export type PrintFlow = typeof PRINT_FLOWS[number];
/** The one thing that singles a finger out: a scar across the ridges, a break in them, a missing edge of the tip. */
export const PRINT_MARKS = ["scar", "break", "edge"] as const;
export type PrintMark = typeof PRINT_MARKS[number];
export const PRINT_PATTERNS = TRACE_PATTERNS;

export interface Print { pattern: TracePattern; flow: PrintFlow; mark: PrintMark; seed: number }

export const printCode = (p: Print): string => `${p.pattern} ${p.flow} ${p.mark} ${p.seed}`;
const CODE = /^(whorl|loop|arch) (left|right) (scar|break|edge) ([1-9]\d{3})$/;
export function parsePrint(code: string): Print | null {
  const m = CODE.exec(code.trim());
  return m ? { pattern: m[1] as TracePattern, flow: m[2] as PrintFlow, mark: m[3] as PrintMark, seed: Number(m[4]) } : null;
}

/**
 * Smooth things fingers touch and powder takes to, by type: small things people pick up first (a glass, a
 * telephone, a lamp), then hard surfaces (a door by its knob, a desk top). Never cloth, paper, plants or walls.
 */
export const HANDLED: readonly ObjectType[] = [
  "bottle", "mug", "telephone", "trophy", "desk_lamp", "typewriter", "mirror", "framed_picture", "radio", "globe", "vase", "figurine",
  "alarm_clock", "record_player",
];
export const SURFACES: readonly ObjectType[] = [
  "door", "desk", "table", "side_table", "nightstand", "coffee_table", "safe", "filing_cabinet", "dresser", "cabinet", "sideboard",
  "chest", "trunk", "toolbox", "suitcase", "keyboard_instrument", "tv_stand", "floor_lamp", "wall_clock",
];
export const DUSTABLE: readonly ObjectType[] = [...HANDLED, ...SURFACES];
export const isDustable = (t: ObjectType): boolean => DUSTABLE.includes(t);

/** Slot kinds a noir thing's number can be (the door's digits, beside their wheel marks). */
const NUMBER_KINDS: SlotKind[] = ["digits"];

// ---------------------------------------------------------------------------
// Minting
// ---------------------------------------------------------------------------
/**
 * Three prints: the one that matches the lift, a decoy with the same pattern running the same way and another
 * mark (so the mark decides), and one of another pattern. Seeds differ (each drawn on its own), four digits.
 */
export function mintPrints(int: (max: number, tries: number) => number): { match: Print; decoy: Print; other: Print } {
  const one = <T>(xs: readonly T[], tries = 0): T => xs[int(xs.length, tries)];
  const match: Print = { pattern: one(PRINT_PATTERNS), flow: one(PRINT_FLOWS), mark: one(PRINT_MARKS), seed: 0 };
  const decoy: Print = { ...match, mark: one(PRINT_MARKS.filter((m) => m !== match.mark)) };
  const other: Print = { pattern: one(PRINT_PATTERNS.filter((p) => p !== match.pattern)), flow: one(PRINT_FLOWS), mark: one(PRINT_MARKS), seed: 0 };
  const seeds: number[] = [];
  for (let tries = 0; seeds.length < 3; tries++) {
    const s = 1000 + int(9000, tries);
    if (!seeds.includes(s)) seeds.push(s);
  }
  [match.seed, decoy.seed, other.seed] = seeds;
  return { match, decoy, other };
}

// ---------------------------------------------------------------------------
// Planning (the planner's Builder, as far as this puzzle needs it)
// ---------------------------------------------------------------------------
interface Placed { id: string; inv: InventoryObject; roles: number; triggers: string[] }
type Payload = { card: string } | { item: string };
export interface PrintsHost {
  mode: Mode;
  consumers: Placed[];
  used: Partial<Record<MotifId, number>>;
  slots: Record<string, SlotValue>;
  meta: Map<string, { tag?: string }>;
  cards: CardDef[];
  items: ItemDef[];
  rules: { id: string; step?: string; trigger: Trigger; when: Condition[]; effects: Effect[] }[];
  steps: { id: string; object?: string }[];
  rng: () => number;
  int(max: number, tries: number): number;
  pickObject(w: { trigger: string; thread: number; where?: (b: Placed) => boolean; excludeIds?: (string | undefined)[] }): { b: Placed } | null;
  bind(p: { b: Placed }, thread: number, ...triggers: string[]): Placed;
  item(kind: ItemDef["kind"], name: string, extra?: Partial<ItemDef>): string;
  plainCard(title: string, text: string, look?: CardLook): string;
  slot(kind: SlotKind, value: string, text?: string, meta?: { tag?: string }, from?: string[]): string;
  phrase(s: string): string;
  deliver(item: string, budget: number, thread: number, depth: number): string | null;
  contain(payload: Payload, thread: number): string | null;
  step(motif: MotifId, thread: number | null, object: string | undefined, requires: string[], hints: [string, string, string], optional?: boolean, title?: string): string;
  rule(trigger: Trigger, when: Condition[], effects: Effect[], step?: string): void;
  sample<T>(xs: readonly T[], n: number): T[];
}

/** A smooth thing to dust: something people pick up first, then a hard surface; never what the value opens. */
function surfaceFor(B: PrintsHost, thread: number): Placed | null {
  const exclude = B.consumers.map((c) => c.id);
  for (const types of [HANDLED, SURFACES]) {
    const p = B.pickObject({ trigger: "use", thread, where: (b) => types.includes(b.inv.type), excludeIds: exclude });
    if (p) return B.bind(p, thread, "use");
  }
  return null;
}

/** The rule a step's card is shown by (to lay more cards beside it: one find, several cards). */
function ruleShowing(B: PrintsHost, step: string): { effects: Effect[] } | undefined {
  return B.rules.find((r) => r.step === step && r.effects.some((e) => e.do === "show_card" || e.do === "grant"));
}

/** The brush, its find, the lift and the dusting step: what both modes share. `onFile` is laid out by the caller. */
function dusting(B: PrintsHost, thread: number, budget: number, depth: number): { surface: Placed; brush: string; got: string; lift: string; liftSlot: string; match: Print; decoy: Print; other: Print } | null {
  const surface = surfaceFor(B, thread);
  if (!surface) return null;
  const c = PRINT_COPY[B.mode];
  const brush = B.item("tool", c.brush, { archetype: "Dust", variant: "brush" });
  const got = B.deliver(brush, budget, thread, depth);
  if (!got) return null;
  const { match, decoy, other } = mintPrints((max, tries) => B.int(max, tries));
  const liftSlot = B.slot("print", printCode(match));
  const lift = B.plainCard(c.lift, `{{${liftSlot}}}`);
  Object.assign(B.cards.find((x) => x.id === lift)!, { reveal: "dust", object: surface.id });
  return { surface, brush, got, lift, liftSlot, match, decoy, other };
}

/** The dusting step itself: the brush used on the surface lifts the print into the casebook. */
function dustStep(B: PrintsHost, d: NonNullable<ReturnType<typeof dusting>>, thread: number, requires: string[], against: string): string {
  const l = d.surface.inv.label, brush = PRINT_COPY[B.mode].brush.toLowerCase();
  const s = B.step("dust", thread, d.surface.id, requires, [
    `Whoever handled the ${l} left more on it than you can see.`,
    `The ${l} is smooth enough to keep a fingerprint; the ${brush} would raise it, and ${against} show whose fingers are whose.`,
    `Drag the ${brush} onto the ${l}, brush until the print comes up and lift it, then set it beside ${against}.`,
  ]);
  B.rule({ on: "use", item: d.brush, object: d.surface.id }, [], [{ do: "show_card", card: d.lift }], s);
  return s;
}

/** Three things in a seeded order (the match is never always first). */
function shuffled<T>(B: PrintsHost, xs: T[]): T[] {
  const out = [...xs];
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(B.rng() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
}

/**
 * Noir (an info step for one door group's digits): a print raised on something in the room, and three
 * labelled things (a calling card, a coaster) found together, each with a name, a number in pencil beside the
 * door's wheel marks, and its owner's print. The number on the one whose print matches is the slot; the
 * others' are numbers of their own. Returns the step after which the number is known (the dusting).
 */
export function dustInfo(B: PrintsHost, slots: string[], budget: number, thread: number, depth: number): string | null {
  const kind = slots.length === 1 ? B.slots[slots[0]]?.kind : undefined;
  if (!kind || !NUMBER_KINDS.includes(kind)) return null;
  const s = slots[0];
  const real = B.slots[s];
  const c = PRINT_COPY[B.mode];
  // Found apart where the thread has room for it (the brush in one place, the three things in another).
  const apart = budget >= 3;
  const d = dusting(B, thread, budget - (apart ? 2 : 1), depth);
  if (!d) return null;
  // The others' numbers: as many digits, none the real one's, none each other's.
  const fakes: string[] = [];
  for (let tries = 0; fakes.length < 2; tries++) {
    const v = Array.from({ length: real.value.length }, () => String(B.int(10, tries))).join("");
    if (v !== real.value && !fakes.includes(v)) fakes.push(v);
  }
  const tag = B.meta.get(s)?.tag;
  const names = B.sample(c.names, 3), things = B.sample(c.things, 3);
  const entries = shuffled(B, [
    { print: d.match, value: s },
    { print: d.decoy, value: B.slot(real.kind, fakes[0], undefined, tag ? { tag } : undefined) },
    { print: d.other, value: B.slot(real.kind, fakes[1], undefined, tag ? { tag } : undefined) },
  ]);
  const cards = entries.map((e, i) => B.plainCard(things[i], `${names[i]}\n${B.phrase(e.value)}\n{{${B.slot("print", printCode(e.print))}}}`, "prints"));
  B.slots[s] = { ...B.slots[s], lifted: d.lift };
  const shows = cards.map((card): Effect => ({ do: "show_card", card }));
  let file: string | null = null;
  if (apart) {
    file = B.contain({ card: cards[0] }, thread);
    if (!file) return null;
    ruleShowing(B, file)!.effects.push(...shows.slice(1));
  } else {
    ruleShowing(B, d.got)!.effects.push(...shows);
  }
  return dustStep(B, d, thread, file ? [d.got, file] : [d.got], `the ${things.map((t) => t.toLowerCase()).join(", the ").replace(/, the ([^,]*)$/, " and the $1")}`);
}

/**
 * Crime scene: who handled the thing is the accusation's first question. The fingerprint brush is found with
 * the three suspects' ten-print cards (each names its suspect by their option, so a renamed suspect is renamed
 * there too); the suspect whose print matches the lift is the answer. Returns the steps the finale waits on and
 * the slot the suspects' answer comes from.
 */
export function dustSuspects(B: PrintsHost, suspects: AccuseOption[], right: number, thread: number): { ends: string[]; from: string[]; surface: string } | null {
  const d = dusting(B, thread, 1, 1);
  if (!d) return null;
  const c = PRINT_COPY[B.mode];
  const prints = [d.decoy, d.other];
  const named = suspects.map((o, k) => ({ o, print: k === right ? d.match : prints.shift()!, name: B.slot("option", o.id, o.name) }));
  const cards = named.map((n) => B.plainCard(c.file, `{{${n.name}}}\n{{${B.slot("print", printCode(n.print))}}}`, "prints"));
  const culprit = named[right].name;
  B.slots[culprit] = { ...B.slots[culprit], lifted: d.lift };
  ruleShowing(B, d.got)!.effects.push(...cards.map((card): Effect => ({ do: "show_card", card })));
  B.used.dust = (B.used.dust ?? 0) + 1;
  const s = dustStep(B, d, thread, [d.got], "the ten-print cards");
  return { ends: [s], from: [culprit], surface: d.surface.inv.label };
}

// ---------------------------------------------------------------------------
// Checking a room
// ---------------------------------------------------------------------------
const ONE_SLOT = /^\{\{([a-z0-9_]+)\}\}$/;

/**
 * A room's prints hold the puzzle's rules: one lift, off a smooth room object, by the brush; three prints on
 * file, exactly one the lift's, one with its pattern and flow but another mark, one of another pattern, all
 * drawn differently; what the matching card says is gated on the lift, and only that card's.
 */
export function printProblems(def: RoomDefinitionV2, secret: RoomSecretV2): string[] {
  const errors: string[] = [];
  const err = (m: string) => errors.push(m);
  const codeOf = (text: string | undefined): Print | null => {
    const name = text !== undefined ? ONE_SLOT.exec(text.trim())?.[1] : undefined;
    const s = name ? secret.slots[name] : undefined;
    return s?.kind === "print" ? parsePrint(s.value) : null;
  };
  const lifts = def.cards.filter((c) => c.reveal === "dust");
  const files = def.cards.filter((c) => c.look === "prints");
  for (const c of files) {
    const lines = c.text.split("\n");
    if (lines.length < 2 || !lines[0].trim() || !codeOf(lines[lines.length - 1])) err(`${c.id}: a print on file is a name, then its print`);
  }
  if (lifts.length > 1) err("at most one lifted print in a room");
  const lift = lifts[0];
  if (!lift) {
    if (files.length) err("prints on file with no print to lift");
    for (const [n, s] of Object.entries(secret.slots)) if (s.lifted) err(`slot ${n}: gated on a lift that isn't in the room`);
    return errors;
  }
  const lp = codeOf(lift.text);
  if (!lp) return [...errors, `${lift.id}: a lift is exactly its print's {{slot}}`];
  const on = def.objects.find((o) => o.id === lift.object && !o.trace);
  if (!on || !isDustable(on.type)) err(`${lift.id}: a print is lifted off a smooth room object`);
  const brush = def.items.find((i) => i.archetype === "Dust");
  if (!brush || !secret.rules.some((r) => r.trigger.on === "use" && r.trigger.item === brush.id && r.trigger.object === lift.object &&
    r.effects.some((e) => e.do === "show_card" && e.card === lift.id))) err(`${lift.id}: the brush on the ${on?.label ?? "object"} lifts it`);
  if (files.length !== 3) return [...errors, `${files.length} prints on file, not three`];
  const ps = files.map((c) => codeOf(c.text.split("\n").pop()));
  if (ps.some((p) => !p)) return errors;
  const same = (a: Print, b: Print) => printCode(a) === printCode(b);
  const matches = files.filter((_, i) => same(ps[i]!, lp));
  const decoys = ps.filter((p) => !same(p!, lp) && p!.pattern === lp.pattern && p!.flow === lp.flow && p!.mark !== lp.mark);
  const others = ps.filter((p) => p!.pattern !== lp.pattern);
  if (matches.length !== 1 || decoys.length !== 1 || others.length !== 1) err("the prints on file are the lift's, one like it but for its mark, and one of another pattern");
  if (new Set(ps.map((p) => p!.seed)).size !== 3) err("each print on file is drawn on its own");
  // What the match says counts once the lift is in hand: exactly the match's slots (bar its print) are gated.
  const gated = Object.entries(secret.slots).filter(([, s]) => s.lifted);
  for (const [n, s] of gated) {
    if (s.lifted !== lift.id) err(`slot ${n}: gated on a card that isn't the lift`);
    if (!matches[0]?.text.includes(`{{${n}}}`)) err(`slot ${n}: gated, but not on the print that matches`);
  }
  if (!gated.length) err("nothing on the matching print waits for the lift");
  return errors;
}
