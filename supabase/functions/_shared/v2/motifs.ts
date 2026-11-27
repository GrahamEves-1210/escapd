// The motif library: small reusable dependency patterns the planner composes
// threads from. Data only; planner.ts holds the builders. `steps` is the motif's
// own step count (min, or [min, max] when it recurses into an upstream value).
import type { ArchetypeId } from "./archetypes.ts";
import type { Mode, MotifId } from "./types.ts";

export interface MotifSpec {
  id: MotifId;
  summary: string;
  delivers: ("info" | "item")[];   // what it can hand to the step downstream
  minSteps: number;                // including the upstream steps it always needs
  fixed?: boolean;                 // exactly minSteps (no recursion)
  leaf?: boolean;                  // needs nothing upstream; never a whole thread on its own
  archetypes: ArchetypeId[];
  maxPerRoom?: number;
  weight: Record<Mode, number>;    // mode flavour: how often the planner reaches for it
}

const w = (noir: number, crime_scene: number, paranormal: number) => ({ noir, crime_scene, paranormal });

export const MOTIFS: Record<Exclude<MotifId, "finale">, MotifSpec> = {
  read: { id: "read", summary: "a readable card states the value", delivers: ["info"], minSteps: 1, fixed: true, leaf: true, archetypes: ["Readable"], weight: w(1, 1.4, 1) },
  contain: { id: "contain", summary: "a prop is found inside a real object", delivers: ["info", "item"], minSteps: 1, fixed: true, leaf: true, archetypes: ["Drawer", "LiftUnder", "FrameTilt"], weight: w(1, 1, 1) },
  split: { id: "split", summary: "two halves found apart, assembled into one value", delivers: ["info"], minSteps: 3, fixed: true, archetypes: ["Assemble"], maxPerRoom: 1, weight: w(1.1, 1.1, 1) },
  set_state: { id: "set_state", summary: "a value learned elsewhere sets a mechanism (a tuning dial; a clock, to a time worked out from two facts)", delivers: ["info", "item"], minSteps: 2, archetypes: ["ClockHands", "TuningDial"], weight: w(1.5, 1, 1.2) },
  cross_reference: { id: "cross_reference", summary: "one object says where in a book to look", delivers: ["info"], minSteps: 2, archetypes: ["Readable"], maxPerRoom: 1, weight: w(1, 1.1, 0.9) },
  decode: { id: "decode", summary: "an encoded message plus a cipher wheel set to an offset", delivers: ["info"], minSteps: 4, archetypes: ["Decoder"], maxPerRoom: 1, weight: w(0.35, 0.3, 0.3) },
  tool_reveal: { id: "tool_reveal", summary: "a found UV torch shows traces on the photo (then read under the magnifier), or a mark on something already seen", delivers: ["info"], minSteps: 2, archetypes: ["Light"], maxPerRoom: 1, weight: w(1.3, 1.5, 1.3) },
  room_change: { id: "room_change", summary: "a lamp changes the room and marks another object", delivers: ["info"], minSteps: 2, fixed: true, archetypes: ["Light"], maxPerRoom: 1, weight: w(0.35, 0.3, 0.35) },
  ordering: { id: "ordering", summary: "an order learned in pieces, entered in sequence (the ritual)", delivers: ["info"], minSteps: 1, archetypes: ["Door"], weight: w(0, 0, 1) },
  contain_lock: { id: "contain_lock", summary: "a key or a code opens a container (at most one per room)", delivers: ["info", "item"], minSteps: 2, archetypes: ["Drawer", "CombinationLock"], maxPerRoom: 1, weight: w(1.4, 1.7, 1.3) },
  warm_reveal: { id: "warm_reveal", summary: "a blank letter in lemon juice, warmed at a lamp the player switches on", delivers: ["info"], minSteps: 2, archetypes: ["Light"], maxPerRoom: 1, weight: w(1.4, 1.2, 1.4) },
  mirror_reveal: { id: "mirror_reveal", summary: "a note in mirror writing, read by holding it to the room's mirror", delivers: ["info"], minSteps: 2, archetypes: [], maxPerRoom: 1, weight: w(1.3, 1.2, 1.5) },
  rub_reveal: { id: "rub_reveal", summary: "a notepad whose top sheet is gone and a pencil (found apart, or together in a short thread): rubbed over, the dents read", delivers: ["info"], minSteps: 2, archetypes: [], maxPerRoom: 1, weight: w(1.4, 1.5, 1.2) },
  lens_reveal: { id: "lens_reveal", summary: "a card printed in red over blue and a red lens (found apart, or together in a short thread): through the lens it reads", delivers: ["info"], minSteps: 2, archetypes: [], maxPerRoom: 1, weight: w(1.4, 1.2, 1.3) },
  fold_reveal: { id: "fold_reveal", summary: "a page whose two edges fold to meet, joining two halves of writing", delivers: ["info"], minSteps: 2, archetypes: [], maxPerRoom: 1, weight: w(1.3, 1.2, 1.4) },
  tune_reveal: { id: "tune_reveal", summary: "a music box, cranked: the order of its notes is a four-wheel lock's", delivers: ["info"], minSteps: 2, archetypes: ["CombinationLock"], maxPerRoom: 1, weight: w(1.2, 1, 1.4) },
  ribbon_reveal: { id: "ribbon_reveal", summary: "a typewriter ribbon pulled out: the last line typed is struck into it", delivers: ["info"], minSteps: 2, archetypes: [], maxPerRoom: 1, weight: w(1.4, 1.3, 1.1) },
  weigh: { id: "weigh", summary: "three found weights compared on a pocket balance: their order, heaviest first, is a lock's", delivers: ["info"], minSteps: 3, archetypes: ["Balance", "CombinationLock"], maxPerRoom: 1, weight: w(1.2, 1.1, 1.2) },
  dust: { id: "dust", summary: "a fingerprint brush raises a print on a smooth thing in the room; lifted, it matches one of three prints on file, and whose it is decides", delivers: ["info"], minSteps: 2, archetypes: ["Dust"], maxPerRoom: 1, weight: w(1.3, 1.4, 0) },
  signal_reveal: { id: "signal_reveal", summary: "a lamp, a candle or a crooked frame, set going, pulses a three-wheel lock's code in counted groups", delivers: ["info"], minSteps: 2, archetypes: ["Signal", "CombinationLock"], maxPerRoom: 1, weight: w(1.2, 1.1, 1.3) },
  torn_reveal: { id: "torn_reveal", summary: "a photograph torn into three or four pieces found apart, joined edge to edge: its back's writing reads, its ink marks what it's for", delivers: ["info"], minSteps: 2, archetypes: ["Torn"], maxPerRoom: 1, weight: w(1.3, 1.3, 1.3) },
  moved: { id: "moved", summary: "one of the room's own things moved a little out of its place over something (a clean patch in the dust shows where it stood): put back, what it covered is there", delivers: ["info", "item"], minSteps: 1, fixed: true, leaf: true, archetypes: ["Moved"], maxPerRoom: 1, weight: w(1.3, 1.3, 1.4) },
  story_fragment: { id: "story_fragment", summary: "an optional prop that rewards looking", delivers: [], minSteps: 0, archetypes: ["Drawer", "LiftUnder", "FrameTilt"], weight: w(1, 1, 1) },
};
