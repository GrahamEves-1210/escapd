// The signal: the room itself gives a lock's code, and the player has to notice it and count. Something
// real in the photo (a lamp, a candle, a picture on the wall) starts, once the player sets it going in its
// close-up (switches the lamp on, lights the candle, straightens the crooked frame), to pulse in groups:
// three flashes, a short gap, one, a short gap, four, then a long dark pause, and again. The groups are a
// three-wheel lock's digits, 1 to 6 each so a count stays easy; the lock's three wheels are what says it is
// a code, and how many groups to count. Nothing is written anywhere: the app draws the pulses on the
// player's own photo, over that object (types.ts REVEALS "signal").
//
//   noir         a desk or floor lamp whose bulb flickers
//   crime scene  a failing bulb in a lamp
//   paranormal   a candle whose flame flares; a picture or mirror that knocks against the wall; a lamp
//
// The engine sees a bool control on the source (on, lit, straight) and a rule that, set true, shows a card
// whose text is exactly the code's {{slot}} with reveal "signal". The app never shows that card as writing:
// it plays the card's digits as the pulses (signalSchedule), feels them in the source's close-up, and says
// them to a screen reader in the object's label (signalSpoken). The card is how the simulator knows the
// code once the player has watched it.
import { hostableArchetypes, type ArchetypeId } from "../archetypes.ts";
import type { InventoryObject } from "../taxonomy.ts";
import type { CardDef, CardLook, Condition, Effect, Mode, MotifId, SlotKind, Trigger } from "../types.ts";

/** The source's variants (archetypes.ts Signal), and the control that sets each going. */
export const SIGNAL_VARIANTS = ["lamp", "candle", "frame"] as const;
export type SignalVariant = typeof SIGNAL_VARIANTS[number];
export const SIGNAL_CONTROL: Record<SignalVariant, string> = { lamp: "on", candle: "lit", frame: "straight" };

/** What can signal in each mode, in no order (the room's own objects decide). */
export const SIGNAL_SOURCES: Record<Mode, readonly SignalVariant[]> = {
  noir: ["lamp"],
  crime_scene: ["lamp"],
  paranormal: ["candle", "frame", "lamp"],
};

/** The digits a signal can give: counts of one to six (never nought: a pulse can't be counted to zero). */
export const SIGNAL_MIN = 1;
export const SIGNAL_MAX = 6;
/** Its groups: one per wheel of the lock it opens. */
export const SIGNAL_LENGTH = 3;

/**
 * The rhythm, in ms: each pulse `on` then `off`; groups `between` apart (after a pulse's off); a long dark
 * `pause` before it starts again; `lead`: the dark before the first group once it's set going.
 */
export const SIGNAL_TIMING = { on: 300, off: 300, between: 1000, pause: 3000, lead: 1200 } as const;

/** The variant `obj` would signal as in `mode`, or null. */
export function signalVariant(obj: Pick<InventoryObject, "type" | "features">, mode: Mode): SignalVariant | null {
  const can = hostableArchetypes(obj).filter((h) => h.archetype === "Signal").map((h) => h.variant as SignalVariant);
  return SIGNAL_SOURCES[mode].find((v) => can.includes(v)) ?? null;
}

/** Whether anything in the room could signal in `mode`. */
export function hasSignalSource(objs: readonly Pick<InventoryObject, "type" | "features">[], mode: Mode): boolean {
  return objs.some((o) => signalVariant(o, mode) !== null);
}

/** A signal's code is fair: three counts of one to six, not all the same, not a run (1-2-3, 6-5-4). */
export function signalCodeOk(digits: readonly number[]): boolean {
  if (digits.length !== SIGNAL_LENGTH || !digits.every((d) => Number.isInteger(d) && d >= SIGNAL_MIN && d <= SIGNAL_MAX)) return false;
  const steps = digits.slice(1).map((d, i) => d - digits[i]);
  return !steps.every((s) => s === 0) && !steps.every((s) => s === 1) && !steps.every((s) => s === -1);
}

/** The counts in a signal card's rendered text ("314", "3 1 4"), or null when it isn't a fair signal. */
export function signalDigits(text: string | undefined | null): number[] | null {
  const d = [...(text ?? "")].filter((c) => /\d/.test(c)).map(Number);
  return signalCodeOk(d) ? d : null;
}

/** One cycle of a signal: each pulse's start and length (ms from the cycle's start), and the cycle's length. */
export function signalSchedule(digits: readonly number[], t = SIGNAL_TIMING): { pulses: { at: number; ms: number; group: number }[]; period: number } {
  const pulses: { at: number; ms: number; group: number }[] = [];
  let at = 0;
  digits.forEach((n, g) => {
    if (g > 0) at += t.between;
    for (let i = 0; i < n; i++) {
      pulses.push({ at, ms: t.on, group: g });
      at += t.on + (i < n - 1 ? t.off : 0);
    }
  });
  return { pulses, period: at + t.pause };
}

const WORDS = ["nought", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];
/** The counts as a screen reader says them: "three, one, four". */
export function signalSpoken(digits: readonly number[]): string {
  return digits.map((d) => WORDS[d] ?? String(d)).join(", ");
}

// ---------------------------------------------------------------------------
// Planning
// ---------------------------------------------------------------------------
/** What the planner's builder lends the signal (planner.ts Builder, structurally). */
interface SourceBound {
  id: string;
  inv: InventoryObject;
  roles: number;
  archetype: ArchetypeId | null;
  variant?: string;
}
export interface SignalHost {
  mode: Mode;
  pool: SourceBound[];
  values: Set<string>;
  cards: CardDef[];
  int(max: number, tries: number): number;
  slot(kind: SlotKind, value: string, text?: string): string;
  plainCard(title: string, text: string, look?: CardLook): string;
  step(motif: MotifId, thread: number | null, object: string | undefined, requires: string[], hints: [string, string, string], optional?: boolean, title?: string): string;
  rule(trigger: Trigger, when: Condition[], effects: Effect[], step?: string): void;
  pickObject(w: { trigger: string; thread: number; where?: (b: SourceBound) => boolean; excludeIds?: (string | undefined)[] }): { b: SourceBound } | null;
  bind(p: { b: SourceBound; archetype?: ArchetypeId; variant?: string }, thread: number, ...triggers: string[]): SourceBound;
  waitingOn<T>(b: SourceBound, f: () => T): T;
}

/** A source nothing else in the room uses yet (a lamp another thread lights for its own writing is that thread's). */
const free = (b: SourceBound, mode: Mode) => b.roles === 0 && b.archetype === null && signalVariant(b.inv, mode) !== null;

/** Whether the room still has a source free to signal. */
export function signalFree(host: Pick<SignalHost, "pool" | "mode">): boolean {
  return host.pool.some((b) => free(b, host.mode));
}

/** A fresh signal code, unique in the room: "3|1|4" with text "314". Bounded by the host's minting (`int`). */
export function mintSignal(host: Pick<SignalHost, "int" | "values">): { value: string; text: string } {
  for (let tries = 0;; tries++) {
    const d = Array.from({ length: SIGNAL_LENGTH }, () => SIGNAL_MIN + host.int(SIGNAL_MAX - SIGNAL_MIN + 1, tries));
    if (!signalCodeOk(d)) continue;
    const value = d.join("|");
    if (host.values.has(`signal:${value}`)) continue;
    host.values.add(`signal:${value}`);
    return { value, text: d.join("") };
  }
}

/** The words a signal step and its lock are given, per source. */
const COPY: Record<SignalVariant, {
  title: string;
  card: string;
  hints: (l: string) => [string, string, string];
  count: (src: string, lock: string) => string;
  why: (l: string, mode: Mode) => string;
}> = {
  lamp: {
    title: "Switch it on",
    card: "Flickering bulb",
    hints: (l) => ["One light in here still works, after a fashion.", `The ${l} still has a bulb in it.`, `Switch on the ${l}.`],
    count: (src, lock) => `The ${src} doesn't flicker at random: it comes in three bursts, then goes dark. Count the flashes in each burst for the ${lock}'s three wheels.`,
    why: (l, mode) => mode === "crime_scene"
      ? `The ${l}'s bulb is failing in a way somebody arranged: switched on, it flickers the lock's combination for whoever watches.`
      : `Somebody loosened the ${l}'s bulb so it would flicker the lock's combination to whoever switched it on and stayed to watch.`,
  },
  candle: {
    title: "Light it",
    card: "Flaring flame",
    hints: (l) => ["One candle here has never been lit.", `The ${l} still has its wick.`, `Light the ${l}.`],
    count: (src, lock) => `The ${src}'s flame flares in three bursts, then rests. Count the flares in each burst for the ${lock}'s three wheels.`,
    why: (l) => `The presence answers through the ${l}'s flame, in counted breaths, once somebody lights it.`,
  },
  frame: {
    title: "Straighten it",
    card: "Knocks on the wall",
    hints: (l) => ["One thing on the walls hangs crooked, as if something keeps knocking it.", `The ${l} won't hang straight on its own.`, `Straighten the ${l}.`],
    count: (src, lock) => `The ${src} knocks against the wall in three bursts, then goes still. Count the knocks in each burst for the ${lock}'s three wheels.`,
    why: (l) => `Whatever stays in this room knocks the ${l} against the wall, in counts, once somebody sets it straight.`,
  },
};

/**
 * A three-wheel lock (`lock`, already bound) whose code a source in the room signals. Picks a free source,
 * binds it as Signal, mints the code, and builds the two steps: setting the source going (it shows the
 * signal card), then the lock (`opens` adds its rule). Returns the lock's step, or null when no source fits
 * (the caller rolls back and plans another lock).
 */
export function signalLock(host: SignalHost, lock: SourceBound, budget: number, thread: number, opens: (code: string, step: string) => void): string | null {
  if (budget < 2) return null;
  const p = host.waitingOn(lock, () => host.pickObject({ trigger: "signal", thread, where: (b) => free(b, host.mode), excludeIds: [lock.id] }));
  if (!p) return null;
  const variant = signalVariant(p.b.inv, host.mode)!;
  const src = host.bind({ b: p.b, archetype: "Signal", variant }, thread, "signal");
  const m = mintSignal(host);
  const code = host.slot("code", m.value, m.text);
  const card = host.plainCard(COPY[variant].card, `{{${code}}}`);
  host.cards.find((c) => c.id === card)!.reveal = "signal";
  const copy = COPY[variant];
  const control = SIGNAL_CONTROL[variant];
  const s1 = host.step("signal_reveal", thread, src.id, [], copy.hints(src.inv.label), false, copy.title);
  host.rule({ on: "control", target: src.id, control }, [{ if: "control", target: src.id, control, eq: { lit: true } }], [{ do: "show_card", card }], s1);
  const l = lock.inv.label;
  const s2 = host.step("contain_lock", thread, lock.id, [s1], [
    "One lock here has three wheels of digits, and something in the room keeps count.",
    copy.count(src.inv.label, l),
    `Enter {{${code}}} on the ${l}.`,
  ]);
  opens(code, s2);
  return s2;
}

/** The in-world reason for the signal step (StepDef.why). */
export function signalWhy(variant: string | undefined, label: string, mode: Mode): string | undefined {
  return variant && variant in COPY ? COPY[variant as SignalVariant].why(label, mode) : undefined;
}
