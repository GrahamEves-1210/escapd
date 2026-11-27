// Moved: the one puzzle only this game could have, because the room is the player's own. Somebody has
// moved one of her things a little: a vase slid a hand's width along its shelf, a picture hung on the wrong
// nail and crooked, a stack of books shifted along the desk. In her photo the app shows it where it was put
// (cut out of the photo, with its shadow), and where it really stood it shows the tell-tale clean patch:
// its footprint in the dust, a little lighter than the shelf round it, or on a wall the paler shape where
// the picture always hung, its nail still in the plaster. She knows her room, and the patch confirms it.
// She presses and holds the thing, drags it back onto its patch, and it settles home; that uncovers what it
// was moved to hide, lying where it had been put (a note, a key, a scrap).
//
//   noir         somebody searched the room and put things back almost right
//   crime scene  the killer covered something up with it
//   paranormal   things don't stay where they're left: the presence moved it, and what it covered is its offering
//
// In the engine the thing is a room object of archetype Moved with one bool control, `home`, that the app
// sets when the thing lands on its patch; a rule on it gives what was under it (an item, or a card). The
// public definition says how far it was moved (ObjectDef.moved): nothing about it is secret, the player
// sees it all. The geometry here (where it is shown, where the clean patch is, where the hidden thing lies)
// is shared by the planner, the validator and the app, so all three agree.
import type { ArchetypeId } from "../archetypes.ts";
import { boxToRect, type Box1000 } from "../../geometry.ts";
import type { InventoryObject, ObjectType } from "../taxonomy.ts";
import type { Condition, Effect, ItemDef, Mode, MotifId, MovedLook, ObjectDef, Rect, RoomDefinitionV2, RoomSecretV2, Rule, Trigger } from "../types.ts";

/** Standing on something (slid along it), or hung on a wall (on the wrong nail, crooked). */
export const MOVED_VARIANTS = ["stood", "hung"] as const;
export type MovedVariant = typeof MOVED_VARIANTS[number];
/** The control the app sets when the thing lands back on its patch. */
export const MOVED_CONTROL = "home";

/**
 * How often a room with the switch on looks for a moved thing at all (one seeded draw per room, the same for
 * every candidate): it is the room's own and best kept a surprise, so about one case in five has one.
 */
export const MOVED_CHANCE = 0.42;

/**
 * Whether this room looks for a moved thing, from one seeded draw (0..1) for the room: MOVED_CHANCE, less after
 * a recent moved case (recentWeights: a quarter after the last case, half before it).
 */
export function movedRolled(draw: number, recent: ReadonlyMap<string, number> = new Map()): boolean {
  return draw < MOVED_CHANCE * (recent.get("moved") ?? 1);
}

/** Things that stand on a shelf, a desk or a sill and could be slid along it without anyone thinking twice. */
const STOOD: readonly ObjectType[] = [
  "vase", "candle", "trophy", "globe", "figurine", "alarm_clock", "bottle", "mug", "jar", "box", "basket", "plant_pot", "potted_plant",
  "book_stack", "desk_lamp", "framed_picture",
];
/** Things hung on a wall, that could be hung back on the wrong nail. */
const HUNG: readonly ObjectType[] = ["framed_picture", "poster", "mirror", "wall_clock", "calendar", "map"];

/**
 * How big a moved thing may be (fractions of its photo, its box as the room has it): big enough to see its
 * patch and take hold of, small enough to move without anyone wondering how; and kept in from the photo's
 * edges so where it was put is in the photo too.
 */
export const MOVED_SIZE = {
  stood: { minW: 0.06, maxW: 0.3, minH: 0.07, maxH: 0.42, maxArea: 0.075 },
  hung: { minW: 0.07, maxW: 0.34, minH: 0.07, maxH: 0.4, maxArea: 0.1 },
  /** Kept this far in from every edge of the photo, where it stands and where it was put. */
  margin: 0.025,
} as const;

/**
 * How far it was moved: along its shelf by about half its own width (enough for its patch to show plainly,
 * never so far it seems carried off); a picture onto the next nail along, a little lower, and crooked.
 */
export const MOVED_SHIFT = {
  stood: { along: [0.5, 0.66] as const },
  hung: { along: [0.46, 0.62] as const, down: [0.02, 0.07] as const, rot: [2.5, 5] as const },
} as const;

/** Of another thing on the photo, this much in the way (of the smaller of the two) and it can't go there. */
const IN_THE_WAY = 0.12;
/** A thing this much inside another's box is standing on it or hung in front of it (the desk, the wall unit). */
const SURFACE = 0.85;

const area = (r: Rect) => r.w * r.h;
const overlap = (a: Rect, b: Rect) =>
  Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
const r4 = (v: number) => Math.round(v * 10000) / 10000;

/** The variant a thing would be moved as, from what it is (a wall-mounted picture is hung; one on a desk stood). */
export function movedVariant(o: Pick<InventoryObject, "type" | "features">): MovedVariant | null {
  const wall = o.features.includes("wall_mounted");
  if (wall) return HUNG.includes(o.type) ? "hung" : null;
  return STOOD.includes(o.type) ? "stood" : null;
}

/** Whether a box (photo fractions) is the right size for its variant and kept in from the photo's edges. */
export function movedSizeOk(box: Rect, variant: MovedVariant): boolean {
  const s = MOVED_SIZE[variant], m = MOVED_SIZE.margin;
  return box.w >= s.minW && box.w <= s.maxW && box.h >= s.minH && box.h <= s.maxH && area(box) <= s.maxArea &&
    box.x >= m && box.y >= m && box.x + box.w <= 1 - m && box.y + box.h <= 1 - m;
}

/** Where a moved thing is shown: its box, moved by the look (the turn is about its centre). */
export function movedBox(box: Rect, look: MovedLook): Rect {
  return { x: box.x + look.dx, y: box.y + look.dy, w: box.w, h: box.h };
}

/**
 * Where what it covered lies (photo fractions): in the part of where it was put that its own patch doesn't
 * cover, so it is in plain view once the thing is home. Standing things covered something lying flat on the
 * shelf by their foot; a picture, something hung or tucked on the wall behind it.
 */
export function movedSpot(box: Rect, look: MovedLook, variant: MovedVariant): Rect {
  const m = movedBox(box, look);
  const gap = Math.max(0.0001, Math.abs(look.dx));
  const x0 = look.dx >= 0 ? box.x + box.w : m.x;
  if (variant === "stood") {
    const w = Math.min(gap * 0.82, box.w * 0.5);
    const h = Math.min(w * 0.5, box.h * 0.22);
    return { x: r4(x0 + (gap - w) / 2), y: r4(m.y + m.h - h - box.h * 0.03), w: r4(w), h: r4(h) };
  }
  const w = Math.min(gap * 0.7, box.w * 0.42);
  const h = Math.min(w * 1.1, box.h * 0.6);
  return { x: r4(x0 + (gap - w) / 2), y: r4(m.y + (m.h - h) / 2), w: r4(w), h: r4(h) };
}

/** Whether `others` (boxes on the same photo) leave `r` clear: none in the way, bar what it stands on. */
function clear(r: Rect, self: Rect, others: readonly Rect[]): boolean {
  for (const o of others) {
    // The desk or the shelf unit it stands on (or the wall unit it hangs over): it is meant to be there.
    if (overlap(self, o) >= SURFACE * area(self)) continue;
    if (overlap(r, o) > IN_THE_WAY * Math.min(area(r), area(o))) return false;
  }
  return true;
}

/**
 * The ways a thing could have been moved (each side it could go), or none: the wrong size, cut by the
 * photo's edge, something in front of it or in the way where it would go. `others`: the other things on its
 * photo, as the room has their boxes. `t` (0..1) picks within each range: how far, how low, how crooked.
 */
export function movesFor(box: Rect, variant: MovedVariant, others: readonly Rect[], t: { along: number; down: number; rot: number } = { along: 0.5, down: 0.5, rot: 0.5 }): MovedLook[] {
  if (!movedSizeOk(box, variant)) return [];
  // Nothing hides any of it where it stands (a thing in front of it would be painted out with it).
  if (!clear(box, box, others)) return [];
  const lerp = (r: readonly [number, number], k: number) => r[0] + (r[1] - r[0]) * k;
  const out: MovedLook[] = [];
  for (const side of [1, -1]) {
    const s = MOVED_SHIFT[variant];
    const dx = side * box.w * lerp(s.along, t.along);
    const dy = variant === "hung" ? box.h * lerp(MOVED_SHIFT.hung.down, t.down) : 0;
    const rot = variant === "hung" ? (t.rot < 0.5 ? -1 : 1) * lerp(MOVED_SHIFT.hung.rot, (t.rot * 2) % 1) : 0;
    const look = { dx: r4(dx), dy: r4(dy), rot: Math.round(rot * 10) / 10 };
    const m = movedBox(box, look), g = MOVED_SIZE.margin;
    if (m.x < g || m.y < g || m.x + m.w > 1 - g || m.y + m.h > 1 - g) continue;
    // Where it was put, nothing else stands (the part of it beyond its own patch, and a little round it).
    const beyond = { x: side > 0 ? box.x + box.w : m.x, y: m.y, w: Math.abs(look.dx), h: m.h };
    if (!clear(beyond, box, others)) continue;
    out.push(look);
  }
  return out;
}

/** Whether a look is one the planner could have made for this box (the validator's check, and the app's). */
export function movedLookOk(box: Rect, variant: MovedVariant, look: MovedLook | undefined): boolean {
  if (!look || ![look.dx, look.dy, look.rot].every(Number.isFinite)) return false;
  const along = Math.abs(look.dx) / box.w;
  const s = MOVED_SHIFT[variant];
  if (along < s.along[0] - 1e-3 || along > s.along[1] + 1e-3) return false;
  if (variant === "stood" && (look.dy !== 0 || look.rot !== 0)) return false;
  if (variant === "hung") {
    const down = look.dy / box.h, rot = Math.abs(look.rot);
    if (down < MOVED_SHIFT.hung.down[0] - 1e-3 || down > MOVED_SHIFT.hung.down[1] + 1e-3) return false;
    if (rot < MOVED_SHIFT.hung.rot[0] - 0.06 || rot > MOVED_SHIFT.hung.rot[1] + 0.06) return false;
  }
  const m = movedBox(box, look);
  return m.x >= 0 && m.y >= 0 && m.x + m.w <= 1 && m.y + m.h <= 1;
}

// ---------------------------------------------------------------------------
// The words (no card of its own: what it covered is an ordinary find, written as one)
// ---------------------------------------------------------------------------
export const MOVED_COPY: Record<Mode, {
  nudge: string;
  why: (l: string, v: MovedVariant) => string;
}> = {
  noir: {
    nudge: "Somebody went through this room and put everything back almost where it was.",
    why: (l, v) => v === "hung"
      ? `Whoever searched the room hung the ${l} back on the wrong nail, over something they meant to keep.`
      : `Whoever searched the room put the ${l} back a hand's width off, over something they meant to keep.`,
  },
  crime_scene: {
    nudge: "The killer tidied up after themselves. Almost.",
    why: (l, v) => v === "hung"
      ? `The killer hung the ${l} over something and straightened nothing; the wall kept where it really hung.`
      : `The killer slid the ${l} over something and left it there; the dust kept where it really stood.`,
  },
  paranormal: {
    nudge: "Things in this room don't stay where they're left.",
    why: (l, v) => v === "hung"
      ? `The presence moved the ${l} in the night and left its offering behind it.`
      : `The presence moved the ${l} in the night and left its offering beneath it.`,
  },
};

/** The hint ladder: the story's nudge; the thing and its patch; the action. */
export function movedHints(mode: Mode, label: string, variant: MovedVariant): [string, string, string] {
  return variant === "hung"
    ? [MOVED_COPY[mode].nudge, `The ${label} isn't hanging where it always hangs: the wall is paler where it should be, and its nail is still there.`,
      `Press and hold the ${label}, and hang it back over the paler patch.`]
    : [MOVED_COPY[mode].nudge, `The ${label} has been moved: there's a clean patch in the dust where it really stands.`,
      `Press and hold the ${label}, and slide it back onto its clean patch.`];
}

/** The in-world reason for the step (StepDef.why). */
export function movedWhy(variant: string | undefined, label: string, mode: Mode): string | undefined {
  return variant === "stood" || variant === "hung" ? MOVED_COPY[mode].why(label, variant) : undefined;
}

// ---------------------------------------------------------------------------
// Planning
// ---------------------------------------------------------------------------
/** What the planner's builder lends the moved find (planner.ts Builder, structurally). */
interface MovedBound {
  id: string;
  inv: InventoryObject;
  roles: number;
  archetype: ArchetypeId | null;
  variant?: string;
  moved?: MovedLook;
}
export interface MovedHost {
  mode: Mode;
  pool: MovedBound[];
  exit: MovedBound;
  items: ItemDef[];
  rng: () => number;
  used: Partial<Record<MotifId, number>>;
  pickObject(w: { trigger: string; thread: number; where?: (b: MovedBound) => boolean }): { b: MovedBound } | null;
  bind(p: { b: MovedBound; archetype?: ArchetypeId; variant?: string }, thread: number, ...triggers: string[]): MovedBound;
  step(motif: MotifId, thread: number | null, object: string | undefined, requires: string[], hints: [string, string, string], optional?: boolean, title?: string): string;
  rule(trigger: Trigger, when: Condition[], effects: Effect[], step?: string): void;
}

/** Items too big to lie under a vase or behind a picture: the flashlight, the brush, the cipher wheel, the balance. */
export function movedCanHide(payload: object, items: readonly ItemDef[]): boolean {
  if (!("item" in payload)) return true;
  const item = items.find((i) => i.id === (payload as { item: string }).item);
  return !!item && item.kind !== "tool" && item.kind !== "decoder" && !item.controls?.length;
}

/** The other things on a thing's photo (the way out among them), as the room will have their boxes. */
function othersOn(host: Pick<MovedHost, "pool" | "exit">, b: MovedBound): Rect[] {
  return [host.exit, ...host.pool].filter((o) => o.id !== b.id && o.inv.photo_index === b.inv.photo_index).map((o) => boxToRect(o.inv.box as Box1000));
}

/** A thing nothing else in the room uses yet that could be moved convincingly (the room's one moved thing). */
function movable(host: Pick<MovedHost, "pool" | "exit">, b: MovedBound): boolean {
  if (b.roles !== 0 || b.archetype !== null || !b.inv.fully_visible) return false;
  const v = movedVariant(b.inv);
  return !!v && movesFor(boxToRect(b.inv.box as Box1000), v, othersOn(host, b)).length > 0;
}

/** Whether the room has anything that could be moved convincingly. */
export function movedFree(host: Pick<MovedHost, "pool" | "exit">): boolean {
  return host.pool.some((b) => movable(host, b));
}

/**
 * A find under one of the room's own things, moved: picks a thing that can be moved convincingly, decides
 * how far and which way, binds it as Moved and builds its step (put it back: `give` hands over what it
 * covered). Returns the step, or null (the caller rolls back): nothing movable, or a payload too big to hide.
 */
export function movedFind(host: MovedHost, payload: object, thread: number, give: (b: MovedBound) => Effect[]): string | null {
  if (!movedCanHide(payload, host.items)) return null;
  const p = host.pickObject({ trigger: "contain", thread, where: (b) => movable(host, b) });
  if (!p) return null;
  const variant = movedVariant(p.b.inv)!;
  const box = boxToRect(p.b.inv.box as Box1000);
  const t = { along: host.rng(), down: host.rng(), rot: host.rng() };
  const ways = movesFor(box, variant, othersOn(host, p.b), t);
  if (!ways.length) return null;
  const b = host.bind({ b: p.b, archetype: "Moved", variant }, thread, "contain");
  // Toward the middle of the photo when it could go either way: a phone shows the middle of a photo, and
  // the edges of it may be off the screen.
  const mid = (w: MovedLook) => Math.abs(box.x + box.w / 2 + w.dx - 0.5);
  b.moved = [...ways].sort((a, c) => mid(a) - mid(c))[0];
  const s = host.step("moved", thread, b.id, [], movedHints(host.mode, b.inv.label, variant), false, "Put it back");
  host.rule({ on: "control", target: b.id, control: MOVED_CONTROL }, [{ if: "control", target: b.id, control: MOVED_CONTROL, eq: { lit: true } }], give(b), s);
  return s;
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------
/** What is wrong with a room's moved thing (empty: nothing). */
export function movedProblems(def: Pick<RoomDefinitionV2, "objects">, secret?: Pick<RoomSecretV2, "rules">): string[] {
  const out: string[] = [];
  const moved = def.objects.filter((o) => o.archetype === "Moved");
  if (moved.length > 1) out.push("a room has one moved thing at most");
  for (const o of def.objects) if (o.moved && o.archetype !== "Moved") out.push(`${o.id}: only a moved thing is shown moved`);
  for (const o of moved) {
    const v = o.variant as MovedVariant;
    if (!(MOVED_VARIANTS as readonly string[]).includes(o.variant ?? "")) { out.push(`${o.id}: a moved thing stood or hung`); continue; }
    if (o.exit || o.removable || o.hidden || o.trace) out.push(`${o.id}: a moved thing is only that`);
    if (!movedLookOk(o.box, v, o.moved)) out.push(`${o.id}: a moved thing is moved a little, along its shelf or onto the next nail, and stays in the photo`);
    if (!secret) continue;
    const rules = secret.rules.filter((r: Rule) => JSON.stringify([r.trigger, r.when, r.effects]).includes(`"${o.id}"`));
    const home = rules.filter((r) => r.trigger.on === "control" && r.trigger.target === o.id && r.trigger.control === MOVED_CONTROL &&
      r.when.some((c) => c.if === "control" && c.target === o.id && c.control === MOVED_CONTROL && "lit" in c.eq && c.eq.lit === true) &&
      r.effects.some((e) => e.do === "grant" || e.do === "show_card"));
    if (home.length !== 1 || rules.length !== 1) out.push(`${o.id}: put back, it uncovers what it was moved over, and nothing else is done with it`);
  }
  return out;
}

/** The moved thing's look on a definition's object, for the app: its variant and where it is shown, or null. */
export function movedOf(o: Pick<ObjectDef, "archetype" | "variant" | "moved" | "box">): { variant: MovedVariant; look: MovedLook; shown: Rect } | null {
  if (o.archetype !== "Moved" || !o.moved || (o.variant !== "stood" && o.variant !== "hung")) return null;
  return { variant: o.variant, look: o.moved, shown: movedBox(o.box, o.moved) };
}
