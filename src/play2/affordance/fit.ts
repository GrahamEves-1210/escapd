// What a held thing physically fits, and what the room does when it's tried
// somewhere it doesn't work. Never whether it is the answer: a key fits every
// keyhole, a brush every smooth surface, so carrying one shows the player what
// kind of thing it's for (the keyholes catch a glint) and never which one.
//
//   fitOf        what kind of thing an item is, as far as using it goes;
//   takes        whether a room object physically takes it (a keyhole, a surface for powder);
//   pairs        whether two held things go together by hand (a pencil on paper, a piece to a piece);
//   refusalFor   how a try that came to nothing is answered: the key goes in and won't turn
//                ("jiggle"), the tool does its thing on a bare surface ("tool"), or the thing is set
//                down a moment and picked back up ("set");
//   isSpent      a container opened and emptied: it stops glinting;
//   keyedOpen    a drawer that was locked and now isn't: its key is in its lock.
// Every line said here is for a screen reader only (refusals are seen, never written).
import { isDustable, type ItemDef, type ObjectDef, type PlayState } from "@/engine/v2";

export type Fit = "key" | "uv" | "brush" | "pencil" | "lens" | "piece" | "paper" | "thing";

/** What a held item is, for using it (the same reading of its name as the tray's icon, ItemTray itemIcon). */
export function fitOf(item: Pick<ItemDef, "name" | "kind" | "archetype" | "variant">): Fit {
  const n = item.name.toLowerCase();
  if (item.archetype === "Light" && item.variant === "torch") return "uv";
  if (item.archetype === "Dust" || /\bbrush\b|dusting/.test(n)) return "brush";
  if (item.archetype === "Torn" || item.kind === "half" || /\((left|right)\)|\bhalf\b/.test(n)) return "piece";
  // (The gadgets' things a looser word would catch: a music box is never paper, a weight never a key.)
  if (item.archetype || /music ?box|\bweight\b|\bsoap\b|\bwax\b|typewriter|ribbon/.test(n)) return "thing";
  if (item.kind === "key" || /\bkey\b/.test(n)) return "key";
  if (/pencil/.test(n)) return "pencil";
  if (/\blens\b|\bgel\b/.test(n)) return "lens";
  if (/note|pad\b|card|letter|envelope|telegram|ticket|stub|page|paper|slip|receipt|memo|photo|postcard|map|scroll|fold-?in|^(taped|mended)\b/.test(n)
    || item.kind === "assembled") return "paper";
  return "thing";
}

/** Furniture with a lock in it, by type (the core's LOCKABLE: a desk drawer has a keyhole whether or not it's locked). */
const KEYHOLED = new Set<string>([
  "desk", "nightstand", "dresser", "wardrobe", "cabinet", "sideboard", "filing_cabinet", "tv_stand",
  "chest", "trunk", "box", "suitcase", "safe", "toolbox",
]);

type Obj = Pick<ObjectDef, "archetype" | "type" | "submit" | "exit" | "trace">;
type Now = Record<string, unknown> | undefined;

/**
 * A room object with an empty keyhole a held key could go in, as its close-up draws it: a drawer or a cupboard
 * door in lockable furniture while it's locked (its keyhole plate shows), a padlock hung with keys while it's
 * shut. (The door out is opened by its own lock, never a found key; a lock already opened has its key in it.)
 */
export function hasKeyhole(o: Obj, now: Now): boolean {
  if (o.exit || o.archetype === "Door") return false;
  if (o.archetype === "Drawer") return KEYHOLED.has(o.type) && now?.locked === true;
  return o.archetype === "CombinationLock" && o.submit?.kind === "keys" && now?.open !== true && now?.locked !== false;
}

/** Whether a room object physically takes a held thing of this kind (never whether it's what it's for); `now`: its state. */
export function takes(fit: Fit, o: Obj, now?: Now): boolean {
  if (o.trace) return false;
  switch (fit) {
    case "key": return hasKeyhole(o, now);
    case "brush": return isDustable(o.type);
    // A light falls on everything (its pool goes with it); nothing else in the room reaches for paper or a pencil.
    case "uv": return true;
    default: return false;
  }
}

/** Two held things that go together by hand: a pencil or a lens on paper, a torn piece to another (either way round). */
export function pairs(a: Fit, b: Fit): boolean {
  const one = (x: Fit, y: Fit) => ((x === "pencil" || x === "lens") && y === "paper") || (x === "piece" && y === "piece");
  return one(a, b) || one(b, a);
}

export type Refusal = "jiggle" | "tool" | "set";

/** How a try that came to nothing is answered, by what was tried where (`onto`: a room object and its state, or null for a held item). */
export function refusalFor(fit: Fit, onto: Obj | null, now?: Now): Refusal {
  if (!onto) return "set";
  if (fit === "key" && hasKeyhole(onto, now)) return "jiggle";
  if ((fit === "uv" || fit === "brush") && takes(fit, onto, now)) return "tool";
  return "set";
}

/** What a screen reader hears for a refusal (the screen shows it; nothing is written). */
export function refusalSaid(r: Refusal, fit: Fit): string {
  if (r === "jiggle") return "It goes in, but it won't turn.";
  if (r === "tool") return fit === "uv" ? "Nothing shows under the light." : "The powder takes no print.";
  return "Nothing comes of it.";
}

/** The containers whose one job is to be opened: once open and emptied, there's nothing more to them. */
const OPENED: Record<string, string> = { Drawer: "open", LiftUnder: "lifted", FrameTilt: "tilted", CombinationLock: "open" };

/**
 * Opened and emptied: a drawer, a cushion, a frame or a lock opened, nothing lying in it still to be picked
 * up, and every note it holds read. It stops glinting (it was seen to be empty; nothing is said about it).
 */
export function isSpent(
  o: Pick<ObjectDef, "id" | "archetype" | "holds">,
  state: Pick<PlayState, "objects" | "cards">,
  lying: { items: number },
): boolean {
  const key = o.archetype ? OPENED[o.archetype] : undefined;
  if (!key || state.objects[o.id]?.[key] !== true) return false;
  // (What it held was given as it opened: it lies there until it's picked up, and may be used up since.)
  if (lying.items > 0) return false;
  return (o.holds?.cards ?? []).every((c) => state.cards.includes(c));
}

/** A drawer that started locked and is open to the key now: its key stays in its lock. */
export function keyedOpen(o: Pick<ObjectDef, "archetype" | "initial"> | undefined, state: Record<string, unknown>): boolean {
  return !!o && o.archetype === "Drawer" && o.initial.locked === true && state.locked !== true;
}

/** Where a keyhole sits on a thing in the photo (fractions of its box): about the middle, a little high (a drawer's lock is over its pull). */
export const KEYHOLE_AT = { x: 0.5, y: 0.42 } as const;
