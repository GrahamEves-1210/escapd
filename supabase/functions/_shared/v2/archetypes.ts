// The archetype catalog: the reusable interactive kit. Each archetype declares
// which real objects may host it (types + required features), its controls and
// their value domains, what it can emit (teach) and accept (ask for), and the
// room-change overlays it produces. Host rules are whitelists, so absurd
// placements are impossible: no lock on a pillow, textiles only LiftUnder.
import type { ControlDef, Overlay, StateValue } from "./types.ts";
import { categoryOf, type Feature, type InventoryObject, type ObjectCategory, type ObjectType } from "./taxonomy.ts";

export type ArchetypeId =
  | "Drawer" | "LiftUnder" | "Readable" | "FrameTilt" | "ClockHands" | "TuningDial"
  | "CombinationLock" | "Light" | "Assemble" | "Decoder" | "Door"
  // A rotary telephone (a number dialled); a small balance worked in the hand (two found weights on its pans).
  | "Telephone" | "Balance"
  // A fingerprint kit, held (a brush and a jar of powder): used on a smooth thing in the room (puzzles/prints.ts).
  | "Dust"
  // Something in the room that, set going, pulses a lock's code to be counted (puzzles/signal.ts).
  | "Signal"
  // A torn photograph's pieces and the print they make, held (puzzles/torn.ts): fitted together edge to edge.
  | "Torn"
  // A gap only seen at an angle (puzzles/peek.ts): behind a hung picture, behind a shelf's books, under a sofa or a bed, down a cabinet's side.
  | "Peek"
  // One of the room's own things, moved a little out of its place over something (puzzles/moved.ts): put back.
  | "Moved";

/** A safe dial's face: engraved 0 to 39. */
export const DIAL_SIZE = 40;
/** A key's cuts, bow to tip: this many, each a depth of 0 to KEY_DEPTHS - 1. */
export const KEY_CUTS = 5;
export const KEY_DEPTHS = 4;

export const SYMBOLS = ["▲", "●", "◆", "■", "★", "✚"] as const;
const ALPHABETS = {
  digits: "0123456789".split(""),
  letters: "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split(""),
  symbols: [...SYMBOLS] as string[],
};
export type WheelAlphabet = keyof typeof ALPHABETS;

export type ControlDomain =
  | { kind: "bool" }
  | { kind: "time" }                                    // "H:MM", hour 1-12, minute 00-55 in 5s
  | { kind: "freq" }                                    // "96.3", 88.0-108.0 in 0.1
  | { kind: "page"; max: number }                       // "47"
  | { kind: "offset"; max: number }                     // "3", cipher ring 1..max
  | { kind: "wheels"; alphabet: WheelAlphabet; count: number }  // submit: one symbol per wheel
  | { kind: "accusation" }                              // submit: [suspect, motive, method]
  | { kind: "sequence"; length: number }                // submit: ritual object ids in order
  | { kind: "dial"; size: number; count: number }       // submit: a safe's numbers, ["30", "10", "20"], each 0..size-1
  | { kind: "keys"; bittings: string[] }                // submit: the one key tried, by its cuts, ["20313"]
  | { kind: "phone"; length: number }                   // "2046": a telephone number of `length` digits
  | { kind: "pans"; of: string[] };                     // "left|right": two different weights (item ids) on a balance's pans

/** Canonical form of a control value or submit, or null when it is outside the domain. */
export function normalize(domain: ControlDomain, value: unknown): StateValue | null {
  switch (domain.kind) {
    case "bool":
      return typeof value === "boolean" ? value : null;
    case "time": {
      const m = typeof value === "string" ? /^(\d{1,2}):(\d{2})$/.exec(value) : null;
      if (!m) return null;
      const h = Number(m[1]), min = Number(m[2]);
      return h >= 1 && h <= 12 && min % 5 === 0 && min <= 55 ? `${h}:${m[2]}` : null;
    }
    case "freq": {
      const n = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : NaN;
      const tenths = Math.round(n * 10);
      return Number.isFinite(n) && Math.abs(n * 10 - tenths) < 1e-6 && tenths >= 880 && tenths <= 1080 ? (tenths / 10).toFixed(1) : null;
    }
    case "page":
    case "offset": {
      const n = typeof value === "number" ? value : typeof value === "string" && /^\d+$/.test(value) ? Number(value) : NaN;
      return Number.isInteger(n) && n >= 1 && n <= domain.max ? String(n) : null;
    }
    case "dial": {
      if (!Array.isArray(value) || value.length !== domain.count) return null;
      if (!value.every((v) => typeof v === "string" && /^(0|[1-9]\d*)$/.test(v) && Number(v) < domain.size)) return null;
      return value.join("|");
    }
    case "keys":
      return Array.isArray(value) && value.length === 1 && typeof value[0] === "string" && domain.bittings.includes(value[0]) ? value[0] : null;
    case "phone":
      return typeof value === "string" && value.length === domain.length && /^\d+$/.test(value) ? value : null;
    case "pans": {
      const [l, r, ...rest] = typeof value === "string" ? value.split("|") : [];
      return !rest.length && l && r && l !== r && domain.of.includes(l) && domain.of.includes(r) ? `${l}|${r}` : null;
    }
    case "wheels":
    case "accusation":
    case "sequence": {
      if (!Array.isArray(value) || !value.every((v) => typeof v === "string" && v.length > 0 && !v.includes("|"))) return null;
      const len = domain.kind === "wheels" ? domain.count : domain.kind === "accusation" ? 3 : domain.length;
      if (value.length !== len) return null;
      if (domain.kind === "wheels" && !value.every((v) => ALPHABETS[domain.alphabet].includes(v))) return null;
      return value.join("|");
    }
  }
}

/** Slot kinds a domain can take (planner binding and simulator candidates). */
export const DOMAIN_SLOT_KIND: Record<ControlDomain["kind"], string | null> = {
  bool: null, time: "time", freq: "freq", page: "page", offset: "offset",
  wheels: "code", accusation: "code", sequence: "code", dial: "code", keys: "code", phone: "phone", pans: null,
};

export interface HostRule {
  types?: ObjectType[];
  categories?: ObjectCategory[];
  anyFeature?: Feature[];        // at least one of these
  allFeatures?: Feature[];       // every one of these
}

export type Emit = "item" | "card" | "room_change" | "exit";
export type Accept = "bool" | "time" | "freq" | "page" | "offset" | "code" | "item" | "pieces" | "phone" | "pans";

export interface VariantSpec {
  hosts: HostRule | null;        // null: inventory-only (a prop, not a photo object)
  controls: ControlDef[];
  submit?: ControlDomain;
  initial: Record<string, StateValue>;
}

export interface ArchetypeSpec {
  id: ArchetypeId;
  variants: Record<string, VariantSpec>;   // first key is the default
  emits: Emit[];
  accepts: Accept[];
  overlays: Overlay[];
  holdsItems: boolean;                     // story props may be found inside it
  lockable?: boolean;                      // may start locked (a key opens it)
}

const bool = (id: string): ControlDef => ({ id, domain: { kind: "bool" } });
const FURNITURE_OPENABLE: ObjectType[] = [
  "desk", "nightstand", "dresser", "wardrobe", "cabinet", "sideboard", "filing_cabinet", "tv_stand",
  "chest", "trunk", "box", "suitcase", "safe", "toolbox", "side_table", "coffee_table", "bookshelf",
];
const LOCKABLE: ObjectType[] = [
  "desk", "nightstand", "dresser", "wardrobe", "cabinet", "sideboard", "filing_cabinet", "tv_stand",
  "chest", "trunk", "box", "suitcase", "safe", "toolbox",
];
/** Storage small enough to lift off what it stands on (a bag is opened instead: LiftUnder/inside). */
const LIFTABLE_STORAGE: ObjectType[] = ["box", "basket", "jar", "toolbox"];
/** Steel things with a dial: a safe, and what could pass for a strongbox. */
export const STRONGBOXES: ObjectType[] = ["safe", "filing_cabinet", "chest", "trunk", "toolbox"];
/** Objects that can carry a mark, a glow or ink (tool-reveal and room-change targets). */
export const MARKABLE_CATEGORIES: ObjectCategory[] = ["furniture", "storage", "wall", "paper", "decor", "electronic", "instrument", "door"];
/** No door in the room: the most door-like exit, in preference order. */
export const DOOR_FALLBACK_TYPES: ObjectType[] = ["wardrobe", "cabinet", "sideboard"];

export const ARCHETYPES: Record<ArchetypeId, ArchetypeSpec> = {
  Drawer: {
    id: "Drawer",
    variants: {
      drawer: { hosts: { types: FURNITURE_OPENABLE, anyFeature: ["has_drawers"] }, controls: [bool("open")], initial: { open: false, locked: false } },
      // A door that swings open: only on things with doors or lids (open shelves and plain drawers don't have one).
      compartment: { hosts: { types: FURNITURE_OPENABLE, anyFeature: ["has_doors", "can_open"] }, controls: [bool("open")], initial: { open: false, locked: false } },
    },
    emits: ["item", "card"], accepts: ["bool", "item"], overlays: [], holdsItems: true, lockable: true,
  },
  LiftUnder: {
    id: "LiftUnder",
    variants: {
      // Lifted, and what was under it is there: a cushion, a rug, a plant pot, a book, a small box or basket.
      lift: { hosts: { categories: ["textile", "decor", "plant", "paper"], types: LIFTABLE_STORAGE, allFeatures: ["can_lift"] }, controls: [bool("lifted")], initial: { lifted: false } },
      // A bag (a backpack, a satchel, a handbag) isn't lifted to see under it: its flap or zip is opened and
      // what's inside is there. Same control, so the engine treats it as any find.
      inside: { hosts: { types: ["bag"] }, controls: [bool("lifted")], initial: { lifted: false } },
    },
    emits: ["item", "card"], accepts: ["bool"], overlays: [], holdsItems: true,
  },
  Readable: {
    id: "Readable",
    variants: {
      // Something to read on it, or tucked in among it (a letter between the books on a shelf).
      card: { hosts: { types: ["book", "book_stack", "notebook", "magazine", "noticeboard", "calendar", "map", "poster", "bookshelf", "shelf"] }, controls: [], initial: {} },
      pages: { hosts: { types: ["book", "book_stack", "bookshelf", "notebook", "magazine"], allFeatures: ["has_pages"] }, controls: [{ id: "page", domain: { kind: "page", max: 300 } }], initial: { page: "1" } },
    },
    emits: ["card", "item"], accepts: ["page"], overlays: ["pinned_card"], holdsItems: true,
  },
  FrameTilt: {
    id: "FrameTilt",
    variants: { tilt: { hosts: { types: ["framed_picture", "poster", "mirror", "map", "calendar"], allFeatures: ["wall_mounted"] }, controls: [bool("tilted")], initial: { tilted: false } } },
    emits: ["item", "card"], accepts: ["bool"], overlays: [], holdsItems: true,
  },
  ClockHands: {
    id: "ClockHands",
    variants: { hands: { hosts: { types: ["wall_clock", "alarm_clock"], allFeatures: ["has_hands"] }, controls: [{ id: "time", domain: { kind: "time" } }], initial: { time: "12:00", panel: false } } },
    emits: ["item", "card", "room_change"], accepts: ["time"], overlays: ["panel_open"], holdsItems: true,
  },
  TuningDial: {
    id: "TuningDial",
    variants: { dial: { hosts: { types: ["radio", "speaker", "record_player"] }, controls: [{ id: "freq", domain: { kind: "freq" } }], initial: { freq: "88.0" } } },
    emits: ["card"], accepts: ["freq"], overlays: [], holdsItems: false,
  },
  CombinationLock: {
    id: "CombinationLock",
    variants: {
      ...Object.fromEntries((["digits", "letters", "symbols"] as const).map((a) => [a, {
        hosts: { types: LOCKABLE, anyFeature: ["has_doors", "can_open", "has_drawers"] },
        controls: [], submit: { kind: "wheels", alphabet: a, count: 3 }, initial: { open: false, locked: true },
      }])),
      // A combination dial: on a safe, or something as steel and strongbox-like (never a desk).
      dial: {
        hosts: { types: STRONGBOXES, anyFeature: ["has_doors", "can_open", "has_drawers"] },
        controls: [], submit: { kind: "dial", size: DIAL_SIZE, count: 3 }, initial: { open: false, locked: true },
      },
      // A keyhole and a ring of keys that look alike: one fits (the room's ring is on the object's `submit`).
      keys: {
        hosts: { types: LOCKABLE, anyFeature: ["has_doors", "can_open", "has_drawers"] },
        controls: [], submit: { kind: "keys", bittings: [] }, initial: { open: false, locked: true },
      },
    },
    emits: ["item", "card"], accepts: ["code"], overlays: ["panel_open"], holdsItems: true,
  },
  Light: {
    id: "Light",
    variants: {
      lamp: { hosts: { types: ["desk_lamp", "floor_lamp", "string_lights"], allFeatures: ["light_source"] }, controls: [bool("on")], initial: { on: false } },
      uv: { hosts: { types: ["desk_lamp", "floor_lamp"], allFeatures: ["light_source"] }, controls: [bool("on")], initial: { on: false } },
      torch: { hosts: null, controls: [], initial: {} },   // the UV torch prop: used on things
    },
    emits: ["room_change", "card"], accepts: ["bool"], overlays: ["light_on", "glow_mark"], holdsItems: false,
  },
  Assemble: {
    id: "Assemble",
    variants: { pieces: { hosts: null, controls: [], initial: {} } },
    emits: ["item", "card"], accepts: ["pieces"], overlays: [], holdsItems: false,
  },
  Decoder: {
    id: "Decoder",
    variants: { wheel: { hosts: null, controls: [{ id: "offset", domain: { kind: "offset", max: 25 } }], initial: { offset: "1" } } },
    emits: ["card"], accepts: ["offset"], overlays: [], holdsItems: false,
  },
  Telephone: {
    id: "Telephone",
    variants: { rotary: { hosts: { types: ["telephone"] }, controls: [{ id: "number", domain: { kind: "phone", length: 4 } }], initial: { number: "" } } },
    emits: ["card"], accepts: ["phone"], overlays: [], holdsItems: false,
  },
  Balance: {
    id: "Balance",
    // Held, like the cipher wheel: the room's three weights are on its control (`of`).
    variants: { pans: { hosts: null, controls: [{ id: "pans", domain: { kind: "pans", of: [] } }], initial: { pans: "", tilt: "" } } },
    emits: ["card"], accepts: ["pans"], overlays: [], holdsItems: false,
  },
  Dust: {
    id: "Dust",
    // Held, like the UV torch: brushed over a smooth thing in the room (its type in puzzles/prints.ts DUSTABLE).
    variants: { brush: { hosts: null, controls: [], initial: {} } },
    emits: ["card"], accepts: [], overlays: [], holdsItems: false,
  },
  // The room signals a code (puzzles/signal.ts): a lamp switched on flickers it, a candle lit flares it, a
  // crooked picture set straight knocks it against the wall. Bound only by the signal; never a container.
  Signal: {
    id: "Signal",
    variants: {
      lamp: { hosts: { types: ["desk_lamp", "floor_lamp"] }, controls: [bool("on")], initial: { on: false } },
      candle: { hosts: { types: ["candle"] }, controls: [bool("lit")], initial: { lit: false } },
      frame: { hosts: { types: ["framed_picture", "poster", "mirror"], allFeatures: ["wall_mounted"] }, controls: [bool("straight")], initial: { straight: false } },
    },
    emits: ["card"], accepts: ["bool"], overlays: [], holdsItems: false,
  },
  Torn: {
    id: "Torn",
    // Held: a piece of a torn photograph, or the whole print once its pieces are joined (combine, edge by edge).
    variants: { piece: { hosts: null, controls: [], initial: {} }, print: { hosts: null, controls: [], initial: {} } },
    emits: ["card"], accepts: ["pieces"], overlays: [], holdsItems: false,
  },
  // Something wedged in a gap the player looks into by tilting the phone (puzzles/peek.ts). Set "seen" by the
  // app once the gap has been looked into far enough. Planned only with its switch on; never a herring.
  Peek: {
    id: "Peek",
    variants: {
      frame: { hosts: { types: ["framed_picture", "mirror"], allFeatures: ["wall_mounted"] }, controls: [bool("seen")], initial: { seen: false } },
      books: { hosts: { types: ["bookshelf"] }, controls: [bool("seen")], initial: { seen: false } },
      under: { hosts: { types: ["sofa", "bed", "armchair"] }, controls: [bool("seen")], initial: { seen: false } },
      side: { hosts: { types: ["dresser", "cabinet", "wardrobe", "sideboard", "filing_cabinet"] }, controls: [bool("seen")], initial: { seen: false } },
    },
    emits: ["item", "card"], accepts: ["bool"], overlays: [], holdsItems: true,
  },
  // Somebody moved it (puzzles/moved.ts): slid along what it stands on, or hung on the wrong nail, crooked,
  // over something. Put back on its clean patch (`home`), what it covered is there. Bound only by the moved
  // find (which of the room's things can be moved convincingly is moved.ts's to say); never a herring.
  Moved: {
    id: "Moved",
    variants: {
      stood: {
        hosts: { types: ["vase", "candle", "trophy", "globe", "figurine", "alarm_clock", "bottle", "mug", "jar", "box", "basket", "plant_pot", "potted_plant", "book_stack", "desk_lamp", "framed_picture"] },
        controls: [bool("home")], initial: { home: false },
      },
      hung: { hosts: { types: ["framed_picture", "poster", "mirror", "wall_clock", "calendar", "map"], allFeatures: ["wall_mounted"] }, controls: [bool("home")], initial: { home: false } },
    },
    emits: ["item", "card"], accepts: ["bool"], overlays: [], holdsItems: true,
  },
  Door: {
    id: "Door",
    variants: {
      combination: { hosts: { types: ["door", ...DOOR_FALLBACK_TYPES], anyFeature: ["is_door", "has_doors"] }, controls: [], submit: { kind: "wheels", alphabet: "digits", count: 4 }, initial: { open: false } },
      accusation: { hosts: { types: ["door", ...DOOR_FALLBACK_TYPES], anyFeature: ["is_door", "has_doors"] }, controls: [], submit: { kind: "accusation" }, initial: { open: false } },
      ritual: { hosts: { types: ["door", ...DOOR_FALLBACK_TYPES], anyFeature: ["is_door", "has_doors"] }, controls: [], submit: { kind: "sequence", length: 3 }, initial: { open: false } },
    },
    emits: ["exit"], accepts: ["code"], overlays: [], holdsItems: false,
  },
};

export const ARCHETYPE_IDS = Object.keys(ARCHETYPES) as ArchetypeId[];

export function hostMatches(rule: HostRule | null, obj: Pick<InventoryObject, "type" | "features">): boolean {
  if (!rule) return false;
  const typeOk = (rule.types?.includes(obj.type) ?? false) || (rule.categories?.includes(categoryOf(obj.type)) ?? false);
  if (!typeOk) return false;
  if (rule.anyFeature && !rule.anyFeature.some((f) => obj.features.includes(f))) return false;
  if (rule.allFeatures && !rule.allFeatures.every((f) => obj.features.includes(f))) return false;
  return true;
}

/** Every (archetype, variant) a real object can host. Door is only the exit; it is listed too. */
export function hostableArchetypes(obj: Pick<InventoryObject, "type" | "features">): { archetype: ArchetypeId; variant: string }[] {
  const out: { archetype: ArchetypeId; variant: string }[] = [];
  for (const spec of Object.values(ARCHETYPES)) {
    for (const [variant, v] of Object.entries(spec.variants)) if (hostMatches(v.hosts, obj)) out.push({ archetype: spec.id, variant });
  }
  return out;
}

export function variantSpec(archetype: ArchetypeId, variant?: string): VariantSpec {
  const spec = ARCHETYPES[archetype];
  return spec.variants[variant ?? Object.keys(spec.variants)[0]];
}

export const isMarkable = (t: ObjectType): boolean => MARKABLE_CATEGORIES.includes(categoryOf(t));
