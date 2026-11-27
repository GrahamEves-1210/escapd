// What a held thing fits (by kind, never by answer), how a try that came to nothing is answered, and when a
// container is spent (affordance/fit.ts).
import { fitOf, hasKeyhole, isSpent, keyedOpen, pairs, refusalFor, refusalSaid, takes } from "../affordance/fit";
import type { ObjectDef } from "@/engine/v2";

const obj = (o: Partial<ObjectDef>): ObjectDef => ({
  id: "x", photo_index: 0, box: { x: 0, y: 0, w: 0.2, h: 0.2 }, label: "thing", type: "desk", archetype: null, controls: [], initial: {}, ...o,
});

describe("fitOf", () => {
  it("reads a held thing by what it is", () => {
    expect(fitOf({ name: "Brass key", kind: "key" })).toBe("key");
    expect(fitOf({ name: "Small key", kind: "prop" })).toBe("key");
    expect(fitOf({ name: "UV flashlight", kind: "tool", archetype: "Light", variant: "torch" })).toBe("uv");
    expect(fitOf({ name: "Dusting brush", kind: "tool", archetype: "Dust" })).toBe("brush");
    expect(fitOf({ name: "Pencil stub", kind: "prop" })).toBe("pencil");
    expect(fitOf({ name: "Red lens", kind: "prop" })).toBe("lens");
    expect(fitOf({ name: "Printed card", kind: "prop" })).toBe("paper");
    expect(fitOf({ name: "Backwards note", kind: "prop" })).toBe("paper");
    expect(fitOf({ name: "Torn note (left)", kind: "half" })).toBe("piece");
    // Never a key or paper for a word in its name: the gadgets' things are things.
    expect(fitOf({ name: "Music box", kind: "prop" })).toBe("thing");
    expect(fitOf({ name: "Brass weight", kind: "prop" })).toBe("thing");
    expect(fitOf({ name: "Bar of soap", kind: "prop" })).toBe("thing");
    expect(fitOf({ name: "Cipher wheel", kind: "decoder", archetype: "Decoder" })).toBe("thing");
  });
});

describe("what takes what", () => {
  const lockedDesk = obj({ archetype: "Drawer", variant: "drawer", type: "desk" });
  const shelfDrawer = obj({ archetype: "Drawer", variant: "drawer", type: "bookshelf" });
  const padlock = obj({ archetype: "CombinationLock", variant: "keys", submit: { kind: "keys", bittings: [] } });
  const wheels = obj({ archetype: "CombinationLock", variant: "digits", submit: { kind: "wheels", alphabet: "digits", count: 3 } });
  const door = obj({ archetype: "Door", type: "door", exit: true });

  it("a key fits every keyhole as drawn (a locked drawer in lockable furniture, a shut padlock), whichever it opens", () => {
    expect(hasKeyhole(lockedDesk, { locked: true })).toBe(true);
    expect(hasKeyhole(lockedDesk, { locked: false })).toBe(false);
    expect(hasKeyhole(shelfDrawer, { locked: true })).toBe(false);
    expect(hasKeyhole(padlock, { open: false, locked: true })).toBe(true);
    expect(hasKeyhole(padlock, { open: true, locked: false })).toBe(false);
    expect(hasKeyhole(wheels, { locked: true })).toBe(false);
    expect(hasKeyhole(door, {})).toBe(false);
  });

  it("the brush reaches for smooth things, the UV light for anything, paper for nothing", () => {
    expect(takes("brush", obj({ type: "mug" }))).toBe(true);
    expect(takes("brush", obj({ type: "rug" }))).toBe(false);
    expect(takes("uv", obj({ type: "rug" }))).toBe(true);
    expect(takes("paper", obj({ type: "mirror" }))).toBe(false);
    expect(takes("pencil", obj({ type: "desk" }))).toBe(false);
    // A UV trace is never a thing to drop on.
    expect(takes("uv", obj({ trace: { kind: "prints", surface: "on", anchor: "a", seed: 1 } }))).toBe(false);
  });

  it("things that go together by hand, either way round", () => {
    expect(pairs("pencil", "paper")).toBe(true);
    expect(pairs("paper", "lens")).toBe(true);
    expect(pairs("piece", "piece")).toBe(true);
    expect(pairs("key", "paper")).toBe(false);
    expect(pairs("paper", "paper")).toBe(false);
  });
});

describe("refusals", () => {
  it("answers a try as the thing would", () => {
    const locked = obj({ archetype: "Drawer", variant: "drawer", type: "desk" });
    expect(refusalFor("key", locked, { locked: true })).toBe("jiggle");
    expect(refusalFor("key", locked, { locked: false })).toBe("set");
    expect(refusalFor("uv", obj({ type: "bookshelf" }))).toBe("tool");
    expect(refusalFor("brush", obj({ type: "mug" }))).toBe("tool");
    expect(refusalFor("brush", obj({ type: "rug" }))).toBe("set");
    expect(refusalFor("paper", obj({ type: "mirror" }))).toBe("set");
    // Onto another held thing: laid on it a moment.
    expect(refusalFor("pencil", null)).toBe("set");
  });

  it("says it only for a screen reader, never what to do", () => {
    for (const line of [refusalSaid("jiggle", "key"), refusalSaid("tool", "uv"), refusalSaid("tool", "brush"), refusalSaid("set", "paper")]) {
      expect(line.length).toBeGreaterThan(0);
      expect(line).not.toMatch(/try|use|need|find|another/i);
    }
  });
});

describe("spent", () => {
  const drawer = obj({ id: "d", archetype: "Drawer", holds: { items: ["k"], cards: ["c"] } });
  it("an opened container with nothing left in it and its notes read", () => {
    expect(isSpent(drawer, { objects: { d: { open: false } }, cards: ["c"] }, { items: 0 })).toBe(false);
    expect(isSpent(drawer, { objects: { d: { open: true } }, cards: [] }, { items: 0 })).toBe(false);
    expect(isSpent(drawer, { objects: { d: { open: true } }, cards: ["c"] }, { items: 1 })).toBe(false);
    expect(isSpent(drawer, { objects: { d: { open: true } }, cards: ["c"] }, { items: 0 })).toBe(true);
    expect(isSpent(obj({ id: "r", archetype: "LiftUnder" }), { objects: { r: { lifted: true } }, cards: [] }, { items: 0 })).toBe(true);
    // Not a container: a book, a lamp, scenery are never spent (they may be tried again).
    expect(isSpent(obj({ id: "b", archetype: "Readable" }), { objects: { b: { open: true } }, cards: [] }, { items: 0 })).toBe(false);
    expect(isSpent(obj({ id: "s" }), { objects: {}, cards: [] }, { items: 0 })).toBe(false);
  });

  it("a drawer opened with a key keeps its key in its lock", () => {
    const keyed = obj({ archetype: "Drawer", initial: { open: false, locked: true } });
    expect(keyedOpen(keyed, { locked: false, open: true })).toBe(true);
    expect(keyedOpen(keyed, { locked: true })).toBe(false);
    expect(keyedOpen(obj({ archetype: "Drawer", initial: { open: false, locked: false } }), { open: true })).toBe(false);
  });
});
