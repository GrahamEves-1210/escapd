// The peek: some things are only seen at an angle, and the phone is the way to look. Something lies wedged
// where you'd only see it by looking along: in the gap behind a picture hanging off its nail, behind the
// books on a shelf, under a sofa or a bed, down the side of a cabinet against the wall. In that object's
// close-up the object is the player's own (cut from her photo) in front of the dark gap; tilting the phone
// (or dragging the thing, where there is no tilt) looks along it, the near thing and the far one sliding
// apart, and from the right side the wedged thing shows. Once it has been seen she reaches in and takes it.
//
//   noir         a stash slipped behind a picture, behind the books, down the side of a cabinet, under a sofa
//   crime scene  something dropped that slid where nobody looked: under the bed, down the side of a dresser
//   paranormal   an offering pushed into the dark: under the bed, behind the cabinet, behind a picture
//
// The engine sees a container (archetypes.ts Peek) whose one bool control, "seen", the app sets once the gap
// has been looked into far enough; a rule on it, with nothing else to wait on, gives what lies there (an
// item, or a card that is only what is literally written on it), so the public `holds` (shown.ts) lets the
// app draw it in the gap from the start. Nothing is written about the gap or the angle: the app draws them.
import { hostableArchetypes, type ArchetypeId } from "../archetypes.ts";
import type { InventoryObject } from "../taxonomy.ts";
import type { Condition, Effect, Mode, MotifId, ObjectDef, Rect, RoomDefinitionV2, RoomSecretV2, StepDef, Trigger } from "../types.ts";

/** Where the gap is (archetypes.ts Peek's variants): behind a hung picture, behind a shelf's books, under a seat or a bed, down a cabinet's side. */
export const PEEK_VARIANTS = ["frame", "books", "under", "side"] as const;
export type PeekVariant = typeof PEEK_VARIANTS[number];
/** The control the app sets once the gap has been looked into far enough. */
export const PEEK_CONTROL = "seen";

/** Where each mode hides things this way. A crime scene's things fell: nothing falls behind a hung picture. */
export const PEEK_PLACES: Record<Mode, readonly PeekVariant[]> = {
  noir: ["frame", "books", "side", "under"],
  crime_scene: ["under", "side", "books"],
  paranormal: ["under", "side", "frame", "books"],
};

/**
 * Where one looks from to see into the gap, in the close-up: along the wall from the side nearer the
 * room's middle (a cabinet in the photo's left half has its open side to the right; its other side is
 * likely in a corner), down behind a shelf's books from above, under a seat from below.
 */
export type PeekFrom = "left" | "right" | "above" | "below";
export function peekFrom(variant: string | undefined, box: Rect): PeekFrom {
  if (variant === "books") return "above";
  if (variant === "under") return "below";
  return box.x + box.w / 2 < 0.5 ? "right" : "left";
}

/** "behind the frame", "behind the books on the bookshelf", "under the sofa", "down the side of the dresser". */
export function peekWhere(variant: string | undefined, label: string): string {
  switch (variant) {
    case "books": return `behind the books on the ${label}`;
    case "under": return `under the ${label}`;
    case "side": return `down the side of the ${label}`;
    default: return `behind the ${label}`;
  }
}

/** The variant `obj` would be a peek as in `mode`, or null. (Order of PEEK_PLACES: the mode's first fit.) */
export function peekVariant(obj: Pick<InventoryObject, "type" | "features">, mode: Mode): PeekVariant | null {
  const can = hostableArchetypes(obj).filter((h) => h.archetype === "Peek").map((h) => h.variant);
  return PEEK_PLACES[mode].find((v) => can.includes(v)) ?? null;
}

// ---------------------------------------------------------------------------
// Planning
// ---------------------------------------------------------------------------
/** What the planner's builder lends the peek (planner.ts Builder, structurally). */
interface Bound {
  id: string;
  inv: InventoryObject;
  archetype: ArchetypeId | null;
  variant?: string;
}
export interface PeekHost {
  mode: Mode;
  pool: Bound[];
  steps: StepDef[];
  allow: ReadonlySet<string>;
  step(motif: MotifId, thread: number | null, object: string | undefined, requires: string[], hints: [string, string, string], optional?: boolean, title?: string): string;
  rule(trigger: Trigger, when: Condition[], effects: Effect[], step?: string): void;
  pickObject(w: { trigger: string; thread: number; accept: (a: ArchetypeId, v: string) => boolean }): { b: Bound; archetype?: ArchetypeId; variant?: string } | null;
  bind(p: { b: Bound; archetype?: ArchetypeId; variant?: string }, thread: number, ...triggers: string[]): Bound;
}

const COPY: Record<PeekVariant, { title: string; nudge: string; near: (l: string) => string; how: (l: string) => string }> = {
  frame: {
    title: "Look behind it",
    nudge: "One of the pictures here doesn't hang quite flat to the wall.",
    near: (l) => `The ${l} stands a little off the wall, as if something is behind it.`,
    how: (l) => `Look behind the ${l}: tilt the phone (or drag the frame) to see along the wall, then take what's there.`,
  },
  books: {
    title: "Look behind them",
    nudge: "The books on one shelf don't go all the way back.",
    near: (l) => `There's a gap behind the books on the ${l}.`,
    how: (l) => `Look down behind the books on the ${l}: tilt the phone (or drag the books), then take what's there.`,
  },
  under: {
    title: "Look under it",
    nudge: "Nobody has looked under the furniture in here.",
    near: (l) => `It's dark under the ${l}, and something is down there.`,
    how: (l) => `Look under the ${l}: tilt the phone (or drag it), then take what's there.`,
  },
  side: {
    title: "Look down the side",
    nudge: "Not everything in here stands flush against the wall.",
    near: (l) => `There's a gap between the ${l} and the wall.`,
    how: (l) => `Look down the side of the ${l}: tilt the phone (or drag it), then take what's there.`,
  },
};

/** The in-world reason for a peek's find (StepDef.why): who put it in the gap, and why there. */
export function peekWhy(variant: string | undefined, label: string, mode: Mode): string {
  const where = peekWhere(variant, label);
  if (mode === "crime_scene") return `It was dropped and slid ${where}, where nobody on the scene thought to look.`;
  if (mode === "paranormal") return `Somebody pushed it ${where} as an offering, into the dark where the presence keeps what it is given.`;
  return `Somebody slipped it ${where} as a stash, where a look round the room would never find it.`;
}

/**
 * How often a room with the switch on looks for a gap at all: one hiding place among many, never the default.
 * (Not every room that looks has a gap, or a find to hide in one: about one room in five ends up with a peek.)
 */
export const PEEK_CHANCE = 0.27;

/**
 * Whether this room looks for a gap, from one seeded draw (0..1) for the room (the same for every candidate):
 * PEEK_CHANCE, less after a recent peek case (recentWeights: a quarter after the last case, half before it).
 */
export function peekRolled(draw: number, recent: ReadonlyMap<string, number> = new Map()): boolean {
  return draw < PEEK_CHANCE * (recent.get("peek") ?? 1);
}

/** Whether the room is still to have its one peek (the switch is on, and none is planned yet). */
export function peekWanted(host: Pick<PeekHost, "allow" | "pool">): boolean {
  return host.allow.has("peek") && !host.pool.some((b) => b.archetype === "Peek");
}

/**
 * A find wedged in a gap: the room's one peek, when the switch is on and something in the room has a gap
 * that fits (a flat thing only behind a hung picture: `bulky` keeps a torch out of it). Binds the host as
 * Peek and builds the step (`give`: what finding it does). Returns the step, or null (the caller hides it
 * some other way). Whether a room looks for one at all is decided once per room (peekRolled).
 */
export function peekContain(host: PeekHost, thread: number, optional: boolean, bulky: boolean, give: (b: Bound) => Effect[]): string | null {
  if (!peekWanted(host)) return null;
  const places = PEEK_PLACES[host.mode];
  const p = host.pickObject({ trigger: "contain", thread, accept: (a, v) => a === "Peek" && places.includes(v as PeekVariant) && !(bulky && v === "frame") });
  if (!p) return null;
  const b = host.bind(p, thread, "contain");
  const variant = b.variant as PeekVariant;
  const copy = COPY[variant];
  const l = b.inv.label;
  const s = host.step(optional ? "story_fragment" : "contain", optional ? null : thread, b.id, [], [copy.nudge, copy.near(l), copy.how(l)], optional, optional ? undefined : copy.title);
  if (!optional) host.steps.find((x) => x.id === s)!.why = peekWhy(variant, l, host.mode);
  host.rule({ on: "control", target: b.id, control: PEEK_CONTROL }, [{ if: "control", target: b.id, control: PEEK_CONTROL, eq: { lit: true } }], give(b), s);
  return s;
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------
/**
 * A peek's promises: one per room at most; it starts unseen and is never locked; it hides something, and
 * that is given the moment it is seen with nothing else to wait on (so the app can draw it in the gap from
 * the first touch), and nothing else is done there.
 */
export function peekProblems(def: Pick<RoomDefinitionV2, "objects">, secret?: Pick<RoomSecretV2, "rules">): string[] {
  const out: string[] = [];
  const peeks = def.objects.filter((o: ObjectDef) => o.archetype === "Peek");
  if (peeks.length > 1) out.push("a room has one peek at most");
  for (const o of peeks) {
    if (o.initial[PEEK_CONTROL] !== false || o.initial.locked === true) out.push(`${o.id}: a peek starts unseen and is never locked`);
    if (!secret) continue;
    const at = secret.rules.filter((r) => (r.trigger.on === "control" && r.trigger.target === o.id) || (r.trigger.on === "use" && r.trigger.object === o.id) || (r.trigger.on === "submit" && r.trigger.object === o.id));
    const finds = at.filter((r) => r.trigger.on === "control" && r.trigger.control === PEEK_CONTROL && r.when.length === 1 && r.when[0].if === "control" &&
      r.when[0].target === o.id && r.when[0].control === PEEK_CONTROL && "lit" in r.when[0].eq && r.when[0].eq.lit === true &&
      r.effects.some((e) => e.do === "grant" || e.do === "show_card"));
    if (finds.length !== 1 || at.length !== 1) out.push(`${o.id}: a peek hides one find, given the moment it is seen`);
  }
  return out;
}
