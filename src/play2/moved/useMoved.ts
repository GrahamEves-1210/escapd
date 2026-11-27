// The room's moved thing for the player screen (puzzles/moved.ts): which object it is, where it is shown
// (put back or not), where what it covered lies and what of that lies there still (what the room turned up
// when it went home, `contents`, until it's picked up). Pure: PlayerV2 hands the Stage what it returns.
import { useEffect } from "react";
import { MOVED_CONTROL, movedOf, movedSpot, type ItemDef, type ObjectDef, type PlayState, type Rect } from "@/engine/v2";
import type { SceneSource } from "@/render/SceneView";
import { bakeMoved } from "./bake";
import type { Content } from "../InspectView";
import type { MovedLying, StageMoved } from "./MovedLayer";

/** The room's moved thing, from its public definition alone; null when it has none. */
export function movedObject(def: { objects: readonly ObjectDef[] } | null | undefined): ObjectDef | null {
  return def?.objects.find((o) => movedOf(o) !== null) ?? null;
}

/** Whether it is home (put back), by the room's state. */
export function isHome(o: ObjectDef, state: Pick<PlayState, "objects"> | null | undefined): boolean {
  return state?.objects[o.id]?.[MOVED_CONTROL] === true;
}

/** Where an object is shown on its photo: a moved thing not yet put back is where it was put (its box and outline moved). */
export function shownAt(o: ObjectDef, home: boolean): { box: Rect; outline?: { x: number; y: number }[] } {
  const m = movedOf(o);
  if (!m || home) return { box: o.box, ...(o.outline ? { outline: o.outline } : {}) };
  const { dx, dy } = m.look;
  return { box: m.shown, ...(o.outline ? { outline: o.outline.map((p) => ({ x: p.x + dx, y: p.y + dy })) } : {}) };
}

/** What lies uncovered: the notes and the items the room turned up when it went home, still there. */
export function lyingOf(list: readonly Content[] | undefined): MovedLying[] {
  return (list ?? []).map((c): MovedLying => (c.kind === "card" ? { kind: "card", id: c.card.id, title: c.card.title } : { kind: "item", item: c.item as ItemDef }));
}

/** The Stage's moved thing (all but what it calls back), or null (none in the room, or not on this photo). */
export function stageMoved(
  def: { objects: readonly ObjectDef[] } | null | undefined,
  state: Pick<PlayState, "objects"> | null | undefined,
  contents: Record<string, Content[]>,
  view: number,
): Omit<StageMoved, "onHome" | "onOpen"> | null {
  const o = movedObject(def);
  const m = o ? movedOf(o) : null;
  if (!o || !m || o.photo_index !== view) return null;
  return {
    id: o.id, label: o.label, type: o.type, variant: m.variant, box: o.box, ...(o.outline ? { outline: o.outline } : {}), look: m.look,
    home: isHome(o, state), spot: movedSpot(o.box, m.look, m.variant), lying: lyingOf(contents[o.id]),
  };
}

/**
 * Bakes the room's moved thing as soon as its photo can be had (bake.ts), whichever photo is in view, so it
 * is ready before she turns to it: never seen standing where it belongs and then jumping.
 */
export function useWarmMoved(def: { objects: readonly ObjectDef[] } | null | undefined, photo: (i: number) => { source: SceneSource; cacheKey?: string } | null): void {
  const o = movedObject(def);
  const p = o ? photo(o.photo_index) : null;
  const src = p ? (typeof p.source === "number" ? p.source : p.source.uri) : null;
  useEffect(() => {
    const m = o ? movedOf(o) : null;
    if (!o || !m || !p) return;
    void bakeMoved({ id: o.id, type: o.type, variant: m.variant, box: o.box, ...(o.outline ? { outline: o.outline } : {}), look: m.look, source: p.source, cacheKey: p.cacheKey });
    // The object and its photo's source say everything the bake reads.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [o?.id, src]);
}
