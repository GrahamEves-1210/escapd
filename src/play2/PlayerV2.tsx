// The v2 player (gameplay v2, chunk 2): the room in the dark, a flashlight to
// find things, close-ups with mechanisms to work them, a casebook for what was
// learned, and the real door as the way out. useRoomV2 runs the room: on the
// device for a v1 room planned into a v2 one, on the server for a v2 room;
// either way each request is async and the casebook (cards, hint rungs) comes
// back rendered. When the planner can't build a v2 room from a v1 one it hands
// back to the v1 player (`onFallback`).
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from "react";
import { AccessibilityInfo, Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { useSharedValue } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { MOVED_CONTROL, type Action, type ActionResult, type ItemDef, type ObjectDef, type StateValue } from "@/engine/v2";
import { ModeScope, useModeTheme } from "@/game/mode";
import { useFeedback } from "@/game/feedback";
import { useSceneSources } from "@/game/useSceneSources";
import { useBoxPatch } from "@/render/removalPatch";
import { PresenceMeter } from "@/render/PresenceMeter";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { measureInWindow } from "@/render/PickupFlight";
import { ref } from "@/theme/tokens";
import { Casebook } from "./Casebook";
import { useCaseRecord, type V2Completion } from "./caseRecord";
import { Brief, useBrief } from "./Brief";
import { Ending } from "./Ending";
import { capitalise, InspectView, type Content } from "./InspectView";
import { CarriedItem, ItemTray, isUvLight, type SlotNode } from "./ItemTray";
import { CARRY, dropOutcome, Sparkle, useCarry } from "./Carry";
import { V2 } from "./layout";
import type { MechanismTarget } from "./mechanisms/types";
import { PeekingCat, type CatReaction } from "./PeekingCat";
import { Flashlight, LIGHT_LENS_Y, Magnifier, TOOL } from "./Tools";
import { Reveal, revealOf } from "./tools/Reveal";
import { TornSheet } from "./tools/TornSheet";
import { useCatCues } from "./useCatCues";
import { TapAwayView } from "./TapAwayView";
import { tapMark, type TapPlace } from "./useTapAway";
import { HintTrail } from "./PawTrail";
import { Burst } from "./fx/Burst";
import { useCelebrate, type Anchor } from "./fx/useCelebrate";
import { hitTest, Stage, type StageObject } from "./Stage";
import { CipherContext, cipherClues, NO_CIPHER } from "./mechanisms/cipher";
import { HeldContext } from "./mechanisms/gadgets/held";
import { traceAt, type StageTrace } from "./UvTrace";
import { TraceView } from "./TraceView";
import { useRoomV2, type RoomV2 } from "./useRoomV2";
import { useCaseThreads } from "./journal/useCaseThreads";
import { ItemTag } from "./hud/ItemTag";
import { forgetNudges } from "./hud/Nudge";
import { quietResult, withoutTraceReports } from "./quiet";
import { Press } from "./hud/Press";
import { Shelf, SHELF_LIP } from "./hud/Shelf";
import { SlipToast } from "./hud/SlipToast";
import { railHeight, TopRail } from "./hud/TopRail";
import { TurnArrow } from "./hud/TurnArrow";
import { Darkness, LightsOn } from "./transitions/LightsOn";
import { TurnGhost } from "./transitions/TurnGhost";
import { Neighbours } from "./transitions/Preload";
import { TurnLights } from "./transitions/TurnLights";
import { ShownProvider, type RoomShown } from "./shown";
import { isSignalCard, signalLabel, SignalContext, useSignal } from "./signal/useSignal";
import { shownAt, stageMoved, useWarmMoved } from "./moved/useMoved";
import { fitOf, isSpent, KEYHOLE_AT, refusalFor, refusalSaid } from "./affordance/fit";
import { HandContext, type Hand } from "./affordance/Near";
import { RoomAffordance, TRIED_MS, type Carried, type Tried } from "./affordance/RoomAffordance";

export interface PlayerV2Props {
  roomId: string;
  onExit: () => void;
  /** The case is closed: its title, ending, mode, how the game went, the accusation that held and its photo (caseRecord.ts). */
  onComplete: (summary: V2Completion) => void;
  onFallback: (reason: string) => void;
}

type Open = { kind: "object"; id: string } | { kind: "item"; id: string };

/** The hotbar's slots: held items fill them from the left, the rest show empty. */
const HOTBAR_SLOTS = 6;

/** The cat's width on the ledge (points). */
const CAT_W = 58;
/** Its paws reach this far (points) down over the ledge's top edge: they rest on it, in front of its line. */
const CAT_PAWS_OVER = 2;

/** A box in window points. */
type Box = { x: number; y: number; width: number; height: number };

export function PlayerV2(props: PlayerV2Props) {
  const v2 = useRoomV2(props.roomId);
  const genre = v2.def?.mode ?? null;
  return (
    <ModeScope genre={genre}>
      <Body {...props} v2={v2} />
    </ModeScope>
  );
}

function Body({ roomId, onExit, onComplete, onFallback, v2 }: PlayerV2Props & { v2: RoomV2 }) {
  const theme = useModeTheme();
  const feedback = useFeedback();
  const insets = useSafeAreaInsets();
  const { phase, def, scene, state, cards: allCards, hints, canHint, progress, completed, ending, busy, error, hint, restart, cooldown, ui, keepUi, finish } = v2;
  // The casebook's red string: where each card turned up (every action goes through it).
  const threads = useCaseThreads(roomId, v2);
  // Show, never tell, for every room (quiet.ts): a room stored before still sends beats and UV trace reports;
  // no result carries either to the screen, and the casebook never lists a trace's report.
  const rawAct = threads.act;
  const act = useCallback((action: Action) => rawAct(action).then((result) => quietResult(def, action, result)), [rawAct, def]);
  const lit = state?.overlays;
  // (The room's signal is played on its photo, never written down: its card stays out of the casebook.)
  const casebookCards = useMemo(() => withoutTraceReports(allCards, def, threads.log, lit).filter((c) => !isSignalCard(def, c.id)), [allCards, def, threads.log, lit]);
  const sources = useSceneSources(roomId, scene);
  // The brief over the room when the case is first opened (remembered per room); the clock waits for it.
  const brief = useBrief(roomId, {
    ready: phase.kind === "ready" && !!state,
    fresh: !!state && !completed && state.cards.length + state.solved.length + state.inventory.length + v2.hintsUsed === 0,
  });
  const record = useCaseRecord(roomId, v2, { paused: brief.open || brief.pending });

  const [view, setView] = useState(0);
  // Which way the player last turned (the next view slides in from that side).
  const [turnDir, setTurnDir] = useState<1 | -1 | 0>(0);
  // The photo just turned away from: it lingers in the dark and drifts off as the next slides in (transitions/TurnGhost).
  const [seenView, setSeenView] = useState(0);
  const [ghost, setGhost] = useState<{ view: number; dir: 1 | -1; id: number } | null>(null);
  // Every turn, however it was made, goes dark and the torch catches on the next photo once it's there (transitions/TurnLights).
  const [turnLight, setTurnLight] = useState<{ id: number; dark: boolean } | null>(null);
  // The view whose photo has loaded in its Stage.
  const [readyView, setReadyView] = useState(-1);
  if (seenView !== view) {
    setSeenView(view);
    setGhost((g) => ({ view: seenView, dir: turnDir === -1 ? -1 : 1, id: (g?.id ?? 0) + 1 }));
    setTurnLight((t) => ({ id: (t?.id ?? 0) + 1, dark: t !== null }));
  }
  // From the brief to the room: the dark, the flashlight's click, the room in its beam (transitions/LightsOn).
  const [lightsOn, setLightsOn] = useState(false);
  const [open, setOpen] = useState<Open | null>(null);
  // What each object turned out to hold (notes to read, items not yet picked up), shown in it when it's open.
  const [contents, setContents] = useState<Record<string, Content[]>>({});
  // The UV flashlight switched on, the objects already checked under it, a drag.
  const [uvOn, setUvOn] = useState(false);
  const [uvChecked, setUvChecked] = useState<string[]>([]);
  // Where the photo sits: its frame inside the game view (from the Stage's layout, never mid-slide or zoomed),
  // plus the game view's own place on screen (measured; the view itself never moves). Together: the photo's
  // frame in window points, for drops, the cat's eyes and the flashlight's aim.
  const [localFrame, setLocalFrame] = useState<Box | null>(null);
  const [viewBox, setViewBox] = useState<Box | null>(null);
  const viewRef = useRef<ComponentRef<typeof View>>(null);
  const measureView = useCallback(() => {
    measureInWindow(viewRef.current).then((rect) => {
      if (rect) setViewBox((b) => (b && b.x === rect.x && b.y === rect.y && b.width === rect.width && b.height === rect.height ? b : rect));
    });
  }, []);
  // Measured again once the screen's own entrance has settled (a measure taken mid-transition is off).
  useEffect(() => {
    const timers = [400, 1200].map((ms) => setTimeout(measureView, ms));
    return () => timers.forEach(clearTimeout);
  }, [measureView]);
  const frame = useMemo<Box | null>(
    () => (localFrame && viewBox ? { x: viewBox.x + localFrame.x, y: viewBox.y + localFrame.y, width: localFrame.width, height: localFrame.height } : null),
    [localFrame, viewBox],
  );
  // What's in hand: an item lifted out of its slot (drawn over everything), or the magnifier off its corner.
  const [carrying, setCarrying] = useState<{ id: string; size: number } | null>(null);
  const [lensUp, setLensUp] = useState(false);
  const carry = useCarry(useCallback(() => setCarrying(null), []));
  const lens = useCarry(useCallback(() => setLensUp(false), []));
  // What's in hand, as the world feels it coming (affordance/): its kind, for the room's cues and the close-up's
  // keyholes; and a tool just tried on a bare surface, its effect playing there.
  const [carried, setCarried] = useState<Carried | null>(null);
  const handFit = useSharedValue("");
  const [handPorts] = useState(() => new Map<string, { x: number; y: number }>());
  const handTried = useSharedValue(0);
  const handTriedFit = useSharedValue("");
  const hand = useMemo<Hand>(
    () => ({ fit: handFit, x: carry.x, y: carry.y, ports: handPorts, tried: handTried, triedFit: handTriedFit }),
    [handFit, carry.x, carry.y, handPorts, handTried, handTriedFit],
  );
  const [tried, setTried] = useState<Tried | null>(null);
  useEffect(() => {
    if (!tried) return;
    const t = setTimeout(() => setTried((was) => (was === tried ? null : was)), TRIED_MS.in + TRIED_MS.hold + TRIED_MS.out + 60);
    return () => clearTimeout(t);
  }, [tried]);
  // The held items' slots, measured in window points when something is let go (drops on them, the way home).
  const slotNodes = useRef(new Map<string, SlotNode>());
  const registerSlot = useCallback((id: string, node: SlotNode | null) => {
    if (node) slotNodes.current.set(id, node);
    else slotNodes.current.delete(id);
  }, []);
  // Sparkles where something snapped into place (root points).
  const [sparkle, setSparkle] = useState<{ x: number; y: number; at: number } | null>(null);
  // The beam (photo fractions), shared by the room and the cat watching it.
  const beam = { x: useSharedValue<number>(V2.torch.rest.x), y: useSharedValue<number>(V2.torch.rest.y) };
  const { height: windowHeight } = useWindowDimensions();
  // Something came into view on another photo (its number): the turn arrow that way catches the light until she turns.
  const [elsewhere, setElsewhere] = useState<number | null>(null);
  if (elsewhere !== null && elsewhere === view) setElsewhere(null);
  // A note brought to light with something in the room (warmed at a lamp, read in a mirror): read by hand.
  const [reveal, setReveal] = useState<ReturnType<typeof revealOf>>(null);
  // A torn photograph on the table (its print's seed): `whole`, opened the moment it became whole (it turns over).
  const [torn, setTorn] = useState<{ seed: number; whole: boolean } | null>(null);
  // A moved thing let go on its patch whose putting back didn't go through: it goes back where it was put.
  const [movedTries, setMovedTries] = useState(0);
  const [toasts, setToasts] = useState<string[]>([]);
  // The held item whose card is up (tapped).
  const [shown, setShown] = useState<string | null>(null);
  const [casebook, setCasebook] = useState(false);
  // Cards new since the casebook was last opened (they drop in).
  const [casebookFresh, setCasebookFresh] = useState(0);
  const [revision, setRevision] = useState(0);
  // What the cat last reacted to (a find, a wrong answer).
  const [catReaction, setCatReaction] = useState<CatReaction>(null);
  // The last hint taken (its paw prints lead to what it names), and where the cat's head is (window points).
  const [hintTrail, setHintTrail] = useState<{ text: string; at: number } | null>(null);
  const [catHead, setCatHead] = useState<{ x: number; y: number } | null>(null);
  // Clues read in the casebook (the badge counts the ones since), and where the ledge starts (the hand sits above it).
  const [cluesRead, setCluesRead] = useState(0);
  const [ledgeTop, setLedgeTop] = useState<number | null>(null);
  const { width: screenW } = useWindowDimensions();
  // Glints: on by default; off is the hard way (nothing catches the light). Show interactives keeps a faint outline on everything.
  const [glints, setGlints] = useState(true);

  // Crime scene: the evidence board's crossed-out options, the player's own notes, kept per room on the device.
  const [struck, setStruck] = useState<string[]>([]);
  const boardKey = `escapd.v2.board.${roomId}`;
  useEffect(() => {
    AsyncStorage.getItem(boardKey).then((raw) => raw && setStruck(JSON.parse(raw) as string[])).catch(() => {});
  }, [boardKey]);
  const strike = (id: string) => {
    feedback.tick();
    setStruck((list) => {
      const next = list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
      AsyncStorage.setItem(boardKey, JSON.stringify(next)).catch(() => {});
      return next;
    });
  };

  // The removable object's fill, baked in idle moments once its photo is up; drawn once it's taken.
  const removable = def?.objects.find((o) => o.removable);
  const removablePhoto = removable ? scene?.photos[removable.photo_index] : undefined;
  const patch = useBoxPatch(
    removable && sources.kind === "ready" && sources.sources[removable.photo_index] !== undefined
      ? {
        id: removable.id,
        source: sources.sources[removable.photo_index],
        cacheKey: removablePhoto && "photo_id" in removablePhoto ? removablePhoto.photo_id : undefined,
        box: removable.box,
      }
      : null,
    def?.mode,
  );

  const fallback = phase.kind === "fallback" ? phase.reason : null;
  useEffect(() => {
    if (fallback !== null) onFallback(fallback);
  }, [fallback, onFallback]);

  const photos = def ? Math.max(1, ...def.objects.map((o) => o.photo_index + 1)) : 1;
  const toast = useCallback((text: string) => setToasts((t) => [...t.slice(-2), text]), []);
  // The cat's read of the game: it glances when the player is stuck, perks up, referees, yawns.
  const cues = useCatCues({ def, state, view, photos, frame, watching: !open && !casebook && !completed && !brief.open, cooldown, contents, react: setCatReaction });
  // Where the cat is: a new close-up (or none, or the casebook) gets its own.
  const place = open ? `${open.kind}:${open.id}` : casebook ? "casebook" : "room";

  // The player's side of the room, as left last time: what lay where it was found, the clues already read
  // (once, as the room comes up; only what still fits the room's state).
  const [restored, setRestored] = useState(false);
  if (!restored && phase.kind === "ready" && def && state) {
    setRestored(true);
    if (ui) {
      const out: Record<string, Content[]> = {};
      for (const [where, list] of Object.entries(ui.contents)) {
        if (where.startsWith("item:")) continue;
        const kept = list.flatMap((c): Content[] => {
          if (c.kind === "card") {
            // As the casebook has it now (never an old save's wording).
            const card = casebookCards.find((k) => k.id === c.card.id);
            return card ? [{ kind: "card", card }] : [];
          }
          const item = def.items.find((i) => i.id === c.id);
          return item && state.inventory.includes(item.id) ? [{ kind: "item", item }] : [];
        });
        if (kept.length) out[where] = kept;
      }
      setContents(out);
      setCluesRead(Math.min(ui.cluesRead, casebookCards.length));
    }
  }
  // Kept as it changes (once restored, so a load never overwrites the save with nothing).
  useEffect(() => {
    if (!restored) return;
    const kept: Record<string, ({ kind: "card"; card: { id: string; title: string; text: string } } | { kind: "item"; id: string })[]> = {};
    for (const [where, list] of Object.entries(contents)) {
      if (where.startsWith("item:") || !list.length) continue;
      kept[where] = list.map((c) => (c.kind === "card" ? c : { kind: "item", id: c.item.id }));
    }
    keepUi({ contents: kept, cluesRead });
  }, [restored, contents, cluesRead, keepUi]);
  // A closed case: its save stays while the ending is up (closing the app there comes back to it), and goes
  // once the player leaves it, so the next visit is a fresh case.
  const completedNow = useRef(false);
  useEffect(() => {
    completedNow.current = completed;
  }, [completed]);
  useEffect(() => () => {
    if (completedNow.current) finish();
  }, [finish]);

  // A request that didn't go through (a room played on the server).
  useEffect(() => {
    if (error) toast(error.offline ? "No connection. Try again." : "That didn't go through. Try again.");
  }, [error, toast]);

  const itemById = useCallback((id: string) => def?.items.find((i) => i.id === id), [def]);
  const objectById = useCallback((id: string) => def?.objects.find((o) => o.id === id), [def]);
  // Finds and solved steps, celebrated where they happened (on the photo in view, or on screen).
  const celebrate = useCelebrate(def?.mode ?? null, useCallback((id: string) => {
    const o = def?.objects.find((x) => x.id === id);
    return o && o.photo_index === view ? o.box : null;
  }, [def, view]));
  // Found items lying where they were found (a drawer, under a cloth) aren't in hand until picked up.
  const lying = useMemo(() => new Set(Object.values(contents).flat().flatMap((c) => (c.kind === "item" ? [c.item.id] : []))), [contents]);
  const heldItems = useMemo(
    () => (state ? state.inventory.filter((id) => !lying.has(id)).map((id) => itemById(id)).filter((i): i is ItemDef => !!i) : []),
    [state, itemById, lying],
  );
  /** Feedback and notes for one result (none when it didn't go through); returns the cards it showed. */
  const openObject = open?.kind === "object" ? open.id : null;
  // Something in the room that pulses a code once it's set going (signal/useSignal): felt in its close-up.
  const signal = useSignal(def, allCards, state, openObject !== null && def?.objects.find((o) => o.id === openObject)?.archetype === "Signal");
  const addContent = (objectId: string, c: Content) =>
    setContents((all) => {
      const list = all[objectId] ?? [];
      const key = (x: Content) => (x.kind === "card" ? `c:${x.card.id}` : `i:${x.item.id}`);
      return list.some((x) => key(x) === key(c)) ? all : { ...all, [objectId]: [...list, c] };
    });
  const pickUp = (objectId: string, itemId: string) => {
    setContents((all) => ({ ...all, [objectId]: (all[objectId] ?? []).filter((x) => !(x.kind === "item" && x.item.id === itemId)) }));
    // (No word about it: the thing leaving the table for the tray is the telling.)
    celebrate.find(objectId.startsWith("item:") ? null : { object: objectId });
  };
  const take = (result: ActionResult | null, where: "inspect" | "room", quiet = false, anchor?: Anchor | null): { title: string; text: string; id: string }[] => {
    const cards: { title: string; text: string; id: string }[] = [];
    if (!result) return cards;
    if (anchor !== undefined) celebrate.result(result, anchor);
    setRevision((r) => r + 1);
    // Show, never tell: nothing here is said in words. An item that does nothing goes back to its slot; a wrong
    // answer rattles, thuds and makes the cat wince (the lock counts its own cooldown); a locked thing rattles.
    switch (result.outcome) {
      case "nothing":
        if (quiet) return cards;
        feedback.tap();
        break;
      case "wrong":
        setCatReaction({ kind: "wrong", at: Date.now() });
        cues.wrong();
        feedback.wrongCode();
        // (Seen in the lock: its wheels slip back, its shackle stays. A screen reader is told.)
        AccessibilityInfo.announceForAccessibility("It stays shut.");
        break;
      case "locked":
        feedback.warning();
        AccessibilityInfo.announceForAccessibility("It's locked.");
        break;
      case "invalid":
      case "ok":
        break;
    }
    for (const e of result.effects) {
      switch (e.do) {
        case "show_card":
          setCatReaction({ kind: "found", at: Date.now() });
          feedback.paper();
          cards.push({ id: e.card, title: e.title, text: e.text });
          if (where === "inspect" && openObject) addContent(openObject, { kind: "card", card: { id: e.card, title: e.title, text: e.text } });
          break;
        case "grant": {
          setCatReaction({ kind: "found", at: Date.now() });
          const item = itemById(e.item);
          if (where === "inspect" && openObject && item) addContent(openObject, { kind: "item", item });
          // In the room it lands in the tray, with its burst: that's the telling.
          else feedback.pickup();
          break;
        }
        case "open":
          feedback.unlock();
          break;
        case "reveal": {
          // Something came into view on another photo: the arrow that way glints (no "something changed").
          const o = objectById(e.object);
          if (o && o.photo_index !== view) setElsewhere(o.photo_index);
          break;
        }
        case "beat":
          // The room's own narration of what just happened: the player saw it happen.
          break;
        case "solved":
          setCatReaction({ kind: "found", at: Date.now() });
          feedback.success();
          break;
        default:
          break;
      }
    }
    return cards;
  };

  const look = async (objectId: string | null) => {
    if (!objectId || !def || busy) {
      return;
    }
    feedback.press();
    setShown(null);
    setOpen({ kind: "object", id: objectId });
    // A UV trace is only looked at (TraceView draws it big): nothing pops up, nothing is told.
    const trace = objectById(objectId)?.trace;
    if (trace) {
      // Rooms stored before traces carried what they look like still have a step for reading each one's
      // report: taken quietly, so those rooms can be finished (the report never shows here).
      if (!trace.size && !trace.tread && !trace.pattern && !trace.stain && !trace.hand) void act({ type: "inspect", object: objectId });
      return;
    }
    // The look runs with the close-up open, so what it turns up lands in the object.
    const result = await act({ type: "inspect", object: objectId });
    takeAt(objectId, result);
    cues.nothing(objectId, result);
  };

  /** A result for an object's close-up, wherever the close-up is now (the request may land after it moved on). */
  const takeAt = (objectId: string, result: ActionResult | null) => {
    if (!result) return;
    setRevision((r) => r + 1);
    // An item turning up in a close-up is celebrated when it's picked up.
    celebrate.result(result, { object: objectId }, { grants: false });
    for (const e of result.effects) {
      if (e.do === "show_card") addContent(objectId, { kind: "card", card: { id: e.card, title: e.title, text: e.text } });
      if (e.do === "grant") {
        const item = itemById(e.item);
        if (item) addContent(objectId, { kind: "item", item });
      }
    }
    take({ ...result, effects: result.effects.filter((e) => e.do !== "show_card" && e.do !== "grant") }, "inspect");
    if (result.effects.some((e) => e.do === "show_card")) feedback.paper();
  };

  const openItem = (itemId: string) => {
    setCasebook(false);
    // An examined item shows its own card, once it has been found.
    const item = itemById(itemId);
    const card = item?.card ? casebookCards.find((c) => c.id === item.card) : undefined;
    setContents((all) => ({ ...all, [`item:${itemId}`]: card ? [{ kind: "card", card }] : [] }));
    setOpen({ kind: "item", id: itemId });
  };

  /** A tap on a held item says what it is (its card); a second tap puts the card away. */
  const showItem = (id: string) => {
    feedback.tick();
    setShown((s) => (s === id ? null : id));
  };

  // The UV flashlight held over something for a moment checks it: invisible ink shows if there's any.
  const uvItem = heldItems.find((i) => isUvLight(i));
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onHover = (objectId: string | null) => {
    cues.hover(objectId);
    if (hoverTimer.current) clearTimeout(hoverTimer.current);
    if (!uvOn || !uvItem || !objectId || uvChecked.includes(objectId)) return;
    hoverTimer.current = setTimeout(async () => {
      const result = await act({ type: "use_item", item: uvItem.id, object: objectId });
      // Checked only once it went through: a request refused while another was in flight is tried again.
      if (result) setUvChecked((list) => [...list, objectId]);
      // What the UV light shows is on the photo, under the light: no burst, no sound, no word for it.
      if (result) setRevision((r) => r + 1);
    }, 400);
  };
  // A UV trace on the photo (prints, a stain, footprints, writing): the UV beam's bright middle touching it
  // lights it, at once (writing that holds an answer gets its words this way). Nothing pops up for it: it is
  // simply there under the light from then on. A request that didn't go through (another was in flight) is
  // sent again while the beam is still on the trace, so it can't get stuck unlit.
  const traceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const traceWanted = useRef<string | null>(null);
  const onTrace = (traceId: string | null) => {
    traceWanted.current = traceId;
    if (traceTimer.current) clearTimeout(traceTimer.current);
    if (!uvOn || !uvItem || !traceId || uvChecked.includes(traceId) || state?.objects[traceId]?.revealed === true) return;
    const light = async (tries: number) => {
      const result = await act({ type: "use_item", item: uvItem.id, object: traceId });
      if (result) setUvChecked((list) => [...list, traceId]);
      else if (tries < 5 && traceWanted.current === traceId) traceTimer.current = setTimeout(() => light(tries + 1), 200 + 150 * tries);
    };
    light(0);
  };

  const askHint = async () => {
    const taken = await hint();
    if (taken) {
      setHintTrail({ text: taken.text, at: Date.now() });
      feedback.tick();
      // The cat's had an idea.
      setCatReaction({ kind: "found", at: Date.now() });
    }
  };

  // What the room's pictures show, for the cards and things drawn away from the photo (shown.tsx).
  const roomShown = useMemo<RoomShown>(() => ({
    genre: def?.mode ?? null,
    cards: def?.cards ?? [], objects: def?.objects ?? [], items: def?.items ?? [],
    photo: (i: number) => {
      if (sources.kind !== "ready" || sources.sources[i] === undefined) return null;
      const p = scene?.photos[i];
      return { source: sources.sources[i], cacheKey: p && "photo_id" in p ? p.photo_id : undefined };
    },
    found: new Set([...(state?.inventory ?? []), ...(state?.cards ?? [])]),
  }), [def, sources, scene, state?.inventory, state?.cards]);
  // The room's moved thing, baked off its photo before she turns to it (moved/bake.ts).
  useWarmMoved(def, roomShown.photo);

  if (phase.kind === "loading" || phase.kind === "fallback" || !def || !state || !scene) {
    return (
      <View style={[styles.root, styles.center, { backgroundColor: theme.ground }]} testID="v2-loading">
        {phase.kind === "error" ? (
          <>
            <Text style={[ref.type.body, { color: theme.ink }]}>{phase.offline ? "No connection." : "Something went wrong."}</Text>
            <Pressable onPress={onExit} accessibilityRole="button" style={styles.back}>
              <Text style={[ref.type.headline, { color: theme.ink }]}>Back</Text>
            </Pressable>
          </>
        ) : null}
      </View>
    );
  }

  const objectState = (id: string) => state.objects[id] ?? {};
  const visible = (o: ObjectDef) => !objectState(o.id).hidden && !objectState(o.id).removed;
  // UV traces aren't things to tap: they're drawn by the Stage under the UV beam (and looked at with the magnifier).
  const stageObjects: StageObject[] = def.objects
    .filter((o) => o.photo_index === view && visible(o) && !o.trace)
    .map((o) => ({
      // (A moved thing not yet put back is where it was put: moved/useMoved.)
      id: o.id, ...shownAt(o, objectState(o.id)[MOVED_CONTROL] === true), seen: state.seen.includes(o.id),
      // Opened and emptied: it stops catching the light (affordance/fit isSpent).
      spent: isSpent(o, state, { items: (contents[o.id] ?? []).filter((c) => c.kind === "item").length }),
      // A screen reader hears the signal's counts in its source's name, and only there.
      label: signal?.active && signal.digits && signal.source.id === o.id ? signalLabel(o.label, signal.variant, signal.digits) : o.label,
    }));
  const marks = state.overlays
    .filter((ov) => ov.overlay === "glow_mark" && ov.mark)
    .map((ov) => ({ ov, o: objectById(ov.object) }))
    .filter(({ o }) => o && o.photo_index === view && !o.trace)
    .map(({ ov, o }) => ({ object: ov.object, box: o!.box, text: ov.mark! }));
  const traces: StageTrace[] = def.objects
    .filter((o) => o.trace && o.photo_index === view)
    .map((o) => ({
      ...o.trace!, id: o.id, label: o.label, box: o.box,
      revealed: objectState(o.id).revealed === true,
      // Writing's words: in the definition when they hold no answer, else brought by the light finding it.
      mark: o.trace!.text ?? state.overlays.find((ov) => ov.object === o.id && ov.overlay === "glow_mark")?.mark,
    }));
  const overlays = state.overlays
    .map((ov) => ({ ...ov, o: objectById(ov.object) }))
    .filter((ov) => ov.o && ov.o.photo_index === view)
    .map((ov) => ({ object: ov.object, overlay: ov.overlay, box: ov.o!.box }));

  const source = sources.kind === "ready" ? sources.sources[view] : null;
  // The room's moved thing on this photo: put back on its patch, what it covered is there (moved/MovedLayer).
  const movedHere = stageMoved(def, state, contents, view);
  const putBack = async (id: string) => {
    const result = await act({ type: "set_control", target: id, control: MOVED_CONTROL, value: true });
    // (Not taken: it goes back where it was put, to be tried again.)
    if (!result || result.outcome !== "ok") setMovedTries((n) => n + 1);
    takeAt(id, result);
  };
  const photoKey = (i: number) => {
    const p = scene.photos[i];
    return p && "photo_id" in p ? p.photo_id : undefined;
  };

  // The close-up's target.
  let target: MechanismTarget | null = null;
  let targetState: Record<string, StateValue> = {};
  let targetObject: ObjectDef | undefined;
  if (open?.kind === "object") {
    targetObject = objectById(open.id);
    if (targetObject) {
      target = { kind: "object", id: targetObject.id, label: targetObject.label, archetype: targetObject.archetype, variant: targetObject.variant, controls: targetObject.controls, submit: targetObject.submit };
      targetState = objectState(targetObject.id);
    }
  } else if (open?.kind === "item") {
    const item = itemById(open.id);
    if (item) {
      target = { kind: "item", id: item.id, label: item.name, archetype: item.archetype ?? null, variant: item.variant, controls: item.controls ?? [] };
      const initial = Object.fromEntries((item.controls ?? []).map((c) => [c.id, c.domain.kind === "offset" ? "1" : ""]));
      targetState = { ...initial, ...(state.items[item.id] ?? {}) };
    }
  }
  const takeable = targetObject && !targetObject.archetype && targetObject.controls.some((c) => c.id === "taken") && !objectState(targetObject.id).taken;
  const ritualChoices = def.finale.kind === "ritual"
    ? def.objects.filter((o) => !o.exit && !o.trace && state.seen.includes(o.id)).map((o) => ({ id: o.id, label: o.label }))
    : undefined;

  const exitObject = def.objects.find((o) => o.exit);
  // Keyed by where it is: a new close-up gets its own cat.
  const cat = <PeekingCat key={place} width={CAT_W} beamX={beam.x} beamY={beam.y} frame={frame} reaction={catReaction} mood={busy ? "thinking" : "idle"}
      lookAt={cues.lookAt} waiting={cues.waiting} playful={place === "room"} onSeat={place === "room" ? setCatHead : undefined} />;

  const shownItem = shown ? heldItems.find((i) => i.id === shown) : undefined;
  const unread = Math.max(0, casebookCards.length - cluesRead);
  // The top rail's height: under the status bar, one row of things (hud/TopRail). It never changes: the case folds out over the room.
  const hudTop = insets.top + railHeight(def.mode);
  // The game view (screen points): under the band, down to the ledge. The tools sit in its bottom corners,
  // the turn arrows halfway down it, whatever the photo inside it is doing.
  const viewBottom = ledgeTop ?? windowHeight - 112;
  const middle = hudTop + (viewBottom - hudTop) / 2;
  // Which turn arrow glints: the shorter way round to the photo where something came into view.
  const glintTo: 1 | -1 | 0 = elsewhere === null || elsewhere === view ? 0 : ((elsewhere - view + photos) % photos) * 2 <= photos ? 1 : -1;
  const toolTop = viewBottom - TOOL - ref.space.sm;
  // The photo's frame in the same points as the tools (the flashlight aims at the beam on it).
  const frameHere = localFrame ? { ...localFrame, y: hudTop + localFrame.y } : null;
  // The tools are out only in the room itself: never over a close-up, the casebook or the ending.
  const toolsOut = !open && !casebook && !completed && !!frameHere;
  const shownCard = shownItem?.card ? casebookCards.find((c) => c.id === shownItem.card) : undefined;

  // Drops. The root's place in the window (the carried item and the sparkles are drawn in its points), and the
  // flashlight's (the UV light is dropped on it).
  const root = { x: viewBox?.x ?? 0, y: viewBox ? viewBox.y - hudTop : 0 };
  const flashAt = { left: screenW - TOOL - ref.space.sm, top: toolTop };
  const trayTop = windowHeight - insets.bottom - V2.tray.height - ref.space.lg * 2;
  const sparkleAt = (x: number, y: number) => {
    const at = Date.now();
    setSparkle({ x: x - root.x, y: y - root.y, at });
    // Gone once it has played.
    setTimeout(() => setSparkle((s) => (s?.at === at ? null : s)), 900);
  };
  /**
   * The UV light switched back to the normal light: a tap on the UV flashlight in the hotbar while it's on, or on
   * the flashlight in the corner. (Dragging the UV flashlight onto the flashlight switches it either way.)
   */
  const uvOff = () => {
    if (!uvOn) return;
    feedback.tick();
    setUvOn(false);
    for (const t of [hoverTimer, traceTimer]) if (t.current) clearTimeout(t.current);
    if (toolsOut) sparkleAt(flashAt.left + root.x + TOOL / 2, flashAt.top + root.y + TOOL * LIGHT_LENS_Y);
  };
  /** A held item tapped: the UV light in use switches off; anything else says what it is. */
  const tapItem = (id: string) => {
    const item = itemById(id);
    if (uvOn && item && isUvLight(item)) {
      setShown(null);
      uvOff();
      return;
    }
    // A piece of a torn photograph (or the print, whole): onto the table, with every piece of it in hand.
    if (item?.archetype === "Torn" && item.torn) {
      feedback.tick();
      setShown(null);
      setTorn({ seed: item.torn.seed, whole: false });
      return;
    }
    // A thing worked by hand (the fold-in page, the music box, the typewriter ribbon: a held item whose one
    // control is a yes/no): a tap opens it on its own sheet, to be folded, cranked, pulled.
    const byHand = item?.controls?.length === 1 && item.controls[0].domain.kind === "bool" ? item.controls[0].id : null;
    if (byHand) {
      feedback.tick();
      setShown(null);
      void act({ type: "set_control", target: id, control: byHand, value: true }).then((result) => {
        setReveal(revealOf(def, result));
        take(result, "room", true);
      });
      return;
    }
    // The cipher wheel and the balance are worked in their own close-ups: a tap opens it.
    if (item?.kind === "decoder" || item?.archetype === "Balance") {
      feedback.tick();
      setShown(null);
      openItem(id);
      return;
    }
    showItem(id);
  };
  /** A held item's slot centre (window points), measured now: where it goes home to. */
  const slotHome = (id: string) => async () => {
    const r = await measureInWindow(slotNodes.current.get(id) ?? null);
    return r ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null;
  };
  const sendHome = (id: string) => slotHome(id)().then((r) => carry.home(r?.x, r?.y));
  /** A box (window points) under the carried item or the finger `below` it, with a little slack: a finger covers its target. */
  const over = (r: Box, x: number, y: number, below: number, slack = 10) =>
    x >= r.x - slack && x <= r.x + r.width + slack && [y, y + below].some((py) => py >= r.y - slack && py <= r.y + r.height + slack);
  /** Another held item under the carried one, and its centre. */
  const slotUnder = async (x: number, y: number, below: number, except: string) => {
    for (const [id, node] of slotNodes.current) {
      if (id === except) continue;
      const r = await measureInWindow(node);
      if (r && over(r, x, y, below)) {
        return { id, x: r.x + r.width / 2, y: r.y + r.height / 2 };
      }
    }
    return null;
  };
  /** The room object under a point (window points) on the photo as it's laid out, and its centre (kept in view). */
  const objectUnder = (x: number, y: number) => {
    if (!frame || !viewBox || y > trayTop) return null;
    if (x < viewBox.x || x > viewBox.x + viewBox.width || y < viewBox.y || y > viewBox.y + viewBox.height) return null;
    if (x < frame.x || x > frame.x + frame.width || y < frame.y || y > frame.y + frame.height) return null;
    const id = hitTest(stageObjects, (x - frame.x) / frame.width, (y - frame.y) / frame.height);
    const o = id ? objectById(id) : undefined;
    if (!id || !o) return null;
    const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
    return {
      id,
      x: clamp(frame.x + (o.box.x + o.box.w / 2) * frame.width, viewBox.x + 24, viewBox.x + viewBox.width - 24),
      y: clamp(frame.y + (o.box.y + o.box.h / 2) * frame.height, viewBox.y + 24, viewBox.y + viewBox.height - 24),
    };
  };
  /** Where a thing's keyhole is (window points): the close-up's, as its lock measured it; in the room, on the thing in the photo. */
  const keyholeOf = (objectId: string | undefined): { x: number; y: number } | null => {
    if (open) return handPorts.get("key") ?? null;
    const o = objectId ? objectById(objectId) : undefined;
    if (!o || !frame || !viewBox) return null;
    const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
    return {
      x: clamp(frame.x + (o.box.x + o.box.w * KEYHOLE_AT.x) * frame.width, viewBox.x + 24, viewBox.x + viewBox.width - 24),
      y: clamp(frame.y + (o.box.y + o.box.h * KEYHOLE_AT.y) * frame.height, viewBox.y + 24, viewBox.y + viewBox.height - 24),
    };
  };
  /**
   * A try that came to nothing, answered as the thing would (affordance/fit refusalFor): a key goes into the
   * keyhole, is worked side to side and drawn back out; a tool does its thing on the bare surface (its light, its
   * powder) and goes back; anything else is set down a moment and picked back up. Nothing is written; a screen
   * reader is told.
   */
  const refuse = (itemId: string, at: { x: number; y: number }, onto: string | null) => {
    const item = itemById(itemId);
    const fit = item ? fitOf(item) : "thing";
    const o = onto ? objectById(onto) : undefined;
    let how = refusalFor(fit, o ?? null, o ? objectState(o.id) : undefined);
    const hole = how === "jiggle" ? keyholeOf(onto ?? undefined) : null;
    if (how === "jiggle" && !hole) how = "set";
    if (how === "tool" && o && (fit === "uv" || fit === "brush")) {
      if (!open) setTried({ id: o.id, box: o.box, fit, at: Date.now() });
      else {
        handTriedFit.set(fit);
        handTried.set(handTried.get() + 1);
      }
    }
    // The keyhole it was tried in stays lit while the key is worked in it.
    if (how === "jiggle" && o && !open) setTried({ id: o.id, box: o.box, fit: "key", at: Date.now() });
    const p = hole ?? at;
    feedback.press();
    if (how === "jiggle") [230, 330].forEach((ms) => setTimeout(feedback.detent, ms));
    carry.refuse(p.x, p.y, how === "jiggle" ? "jiggle" : "set", slotHome(itemId));
    AccessibilityInfo.announceForAccessibility(refusalSaid(how, fit));
  };
  /** After a drop's result: snapped in (and home, or used up), or answered where it was tried when nothing came of it. */
  const settle = (itemId: string, result: ActionResult | null, at: { x: number; y: number }, onto: string | null = null) => {
    const how = dropOutcome(result, itemId);
    if (how === "home") {
      // (No answer at all: it didn't go through. It just goes back.)
      if (result) refuse(itemId, at, onto);
      else sendHome(itemId);
      return;
    }
    const item = itemById(itemId);
    // A key that opened its lock goes into it and turns, and stays there.
    const key = how === "vanish" && item && fitOf(item) === "key" ? keyholeOf(onto ?? undefined) : null;
    const p = key ?? at;
    sparkleAt(p.x, p.y);
    carry.snap(p.x, p.y, how === "vanish" ? (key ? "turn" : "vanish") : "home", slotHome(itemId));
  };
  /**
   * A held item let go, at its centre (window points): onto another held item, fit them together; the UV
   * light onto the flashlight, switch the light over; on the close-up, use it there; on the room's photo, on
   * what's under it. Anywhere else (or cancelled, x < 0) it goes back to its slot.
   */
  const dropItem = async (itemId: string, x: number, y: number, below: number) => {
    // Let go: nothing reaches for it now.
    handFit.set("");
    setCarried(null);
    if (busy || x < 0) {
      sendHome(itemId);
      return;
    }
    const onto = await slotUnder(x, y, below, itemId);
    if (onto) {
      feedback.press();
      const result = await act({ type: "combine", items: [itemId, onto.id] });
      // A pencil on a notepad, a red lens on a printed card (either way round): read on its own sheet.
      setReveal(revealOf(def, result));
      take(result, "room");
      // Two pieces of a torn photograph dropped together in the tray: whole, it goes to the table to be turned over.
      const tornLook = itemById(itemId)?.torn;
      if (tornLook && result?.effects.some((e) => e.do === "grant" && itemById(e.item)?.torn)) setTorn({ seed: tornLook.seed, whole: true });
      // Into what they made, once the tray has laid it out (else where the other one was).
      const made = result?.effects.find((e) => e.do === "grant");
      const at = made && made.do === "grant" ? await new Promise<{ x: number; y: number } | null>((done) => setTimeout(() => slotHome(made.item)().then(done), 32)) : null;
      settle(itemId, result, at ?? onto);
      // What they made, celebrated in its slot (root points).
      celebrate.result(result, { x: (at ?? onto).x - root.x, y: (at ?? onto).y - root.y });
      return;
    }
    const item = itemById(itemId);
    const fx = flashAt.left + root.x, fy = flashAt.top + root.y;
    if (toolsOut && item && isUvLight(item) && over({ x: fx, y: fy, width: TOOL, height: TOOL }, x, y, below, 14)) {
      feedback.tick();
      setUvOn((on) => !on);
      const at = { x: fx + TOOL / 2, y: fy + TOOL * LIGHT_LENS_Y };
      sparkleAt(at.x, at.y);
      carry.snap(at.x, at.y, "home", slotHome(itemId));
      return;
    }
    const target = open?.kind === "object" ? (y <= trayTop ? { id: open.id, x, y } : null) : open ? null : objectUnder(x, y);
    if (!target) {
      sendHome(itemId);
      return;
    }
    feedback.press();
    const result = await act({ type: "use_item", item: itemId, object: target.id });
    setReveal(revealOf(def, result));
    settle(itemId, result, target, target.id);
    if (open?.kind === "object") takeAt(target.id, result);
    else take(result, "room", false, { object: target.id });
  };
  /** A UV trace showing under the UV light, under a point (window points): the magnifier looks at it before what it's on. */
  const traceUnder = (x: number, y: number) => {
    if (!frame || !uvOn || y > trayTop) return null;
    const t = traceAt(traces, (x - frame.x) / frame.width, (y - frame.y) / frame.height);
    return t ? { id: t.id, x: frame.x + (t.box.x + t.box.w / 2) * frame.width, y: frame.y + (t.box.y + t.box.h / 2) * frame.height } : null;
  };
  /** The magnifier let go, at its lens: on something in the room, it snaps in and that opens; else back to its corner. */
  const dropLens = (x: number, y: number) => {
    setCarried(null);
    const target = busy || x < 0 ? null : traceUnder(x, y) ?? objectUnder(x, y);
    if (!target) {
      lens.home();
      return;
    }
    feedback.press();
    sparkleAt(target.x, target.y);
    lens.snap(target.x, target.y, "home");
    setTimeout(() => {
      lens.reset();
      look(target.id);
    }, CARRY.snapMs);
  };
  const tray = (
    <ItemTray
      items={heldItems}
      shown={shown}
      equipped={uvOn}
      carry={carry}
      onTap={tapItem}
      onExamine={openItem}
      onDragStart={(id, size) => {
        feedback.tick();
        setShown(null);
        setCarrying({ id, size });
        const held = itemById(id);
        const fit = held ? fitOf(held) : "thing";
        handFit.set(fit);
        setCarried(fit);
      }}
      onDrop={dropItem}
      register={registerSlot}
      slots={HOTBAR_SLOTS}
    />
  );
  /**
   * A tap anywhere (TapAwayView) puts down the item selected in the hotbar (a tap on it again does too); on
   * something in the room, or on the object up close, it tries the item there. Drags are left alone.
   */
  const tapAway = (x: number, y: number, where: TapPlace) => {
    // Any tap is the player at work: the cat's idle starts again.
    cues.touch();
    if (!shown || carrying || y >= trayTop) return;
    const itemId = shown;
    setShown(null);
    if (busy) return;
    const onto = open
      ? (open.kind === "object" && where === "object" ? { id: open.id, x, y } : null)
      : where === "room" ? objectUnder(x, y) : null;
    if (!onto) return;
    feedback.press();
    act({ type: "use_item", item: itemId, object: onto.id }).then((result) => {
      // (A thing worked on its own sheet: the brush on a glass is dusted there, as when it's dragged.)
      setReveal(revealOf(def, result));
      if (dropOutcome(result, itemId) !== "home") sparkleAt(onto.x, onto.y);
      else if (result) {
        // Nothing came of it: a tool still does its thing on the bare surface; a screen reader is told.
        const item = itemById(itemId);
        const fit = item ? fitOf(item) : "thing";
        const o = objectById(onto.id);
        const how = refusalFor(fit, o ?? null, o ? objectState(o.id) : undefined);
        if (how === "tool" && o && !open && (fit === "uv" || fit === "brush")) setTried({ id: o.id, box: o.box, fit, at: Date.now() });
        AccessibilityInfo.announceForAccessibility(refusalSaid(how, fit));
      }
      if (open?.kind === "object") takeAt(onto.id, result);
      else take(result, "room", false, { object: onto.id });
    });
  };

  return (
    <TapAwayView style={[styles.root, { backgroundColor: "#000000" }]} testID="v2-player" onTap={tapAway}>
      <ShownProvider value={roomShown}>
      <HandContext.Provider value={hand}>
      {/* The game view: the room, between the HUD's top band and its hotbar. */}
      <View
        ref={viewRef}
        collapsable={false}
        {...tapMark("room")}
        style={[styles.view, { top: hudTop, bottom: windowHeight - viewBottom }]}
        onLayout={measureView}
      >
        {/* The photos either side, loaded before they're turned to (transitions/Preload). */}
        {sources.kind === "ready" && photos > 1 ? <Neighbours sources={sources.sources} view={view} keyOf={photoKey} size={localFrame} /> : null}
        {ghost && localFrame && sources.kind === "ready" && sources.sources[ghost.view] !== undefined ? (
          <TurnGhost key={`ghost-${ghost.id}`} source={sources.sources[ghost.view]} cacheKey={photoKey(ghost.view)} frame={localFrame} dir={ghost.dir}
            darkness={V2.torch.darkness[def.mode]} onDone={() => setGhost(null)} />
        ) : null}
        {source ? (
          <Stage
            key={view}
            source={source}
            cacheKey={photoKey(view)}
            genre={def.mode}
            objects={stageObjects}
            overlays={overlays}
            patch={patch && removable && removable.photo_index === view && objectState(removable.id).removed ? patch : null}
            glints={glints}
            assist={false}
            uv={uvOn}
            marks={marks}
            traces={traces}
            onTrace={onTrace}
            focus={targetObject && !targetObject.trace && targetObject.photo_index === view ? targetObject.box : null}
            beam={beam}
            onHover={onHover}
            onFrame={setLocalFrame}
            onLook={look}
            onPage={(dir) => { setTurnDir(dir); setView((v) => (v + dir + photos) % photos); }}
            onReady={() => setReadyView(view)}
            signal={signal?.active && signal.source.photo_index === view ? signal.stage : null}
            moved={movedHere ? { ...movedHere, attempt: movedTries, onHome: () => void putBack(movedHere.id), onOpen: () => void look(movedHere.id) } : null}
            enter={turnDir}
            burst={celebrate.stage}
            accessibilityLabel={`View ${view + 1} of ${photos}`}
          />
        ) : null}
        {turnLight ? <TurnLights key={`turn-${turnLight.id}`} ready={readyView === view} fromDark={turnLight.dark} onDone={() => setTurnLight(null)} /> : null}
      </View>

      {/* The rail over the room: the way back (a brass key tab), the case (a slip, a tag, a plate), the casebook (a little book). */}
      <TopRail
        objective={def.objective}
        unread={unread}
        onBack={onExit}
        onCasebook={() => { setCasebookFresh(unread); setCasebook(true); setCluesRead(casebookCards.length); }}
        below={def.mode === "paranormal" && progress.total > 0 ? (
          // The presence answers each step the player takes toward the ritual; at the end it is gone.
          <PresenceMeter presence={{ found: progress.solved, total: progress.total }} gone={completed} />
        ) : undefined}
      />

      {photos > 1 && !open ? (
        <>
          <Press
            onPress={() => { setTurnDir(-1); setView((v) => (v - 1 + photos) % photos); }}
            cue="tick"
            scale={0.86}
            accessibilityRole="button"
            accessibilityLabel={`Previous view (${view + 1} of ${photos})`}
            hitSlop={12}
            testID="v2-prev"
            style={[styles.edge, styles.edgeLeft, { top: middle - 26, marginTop: 0 }]}
          >
            <TurnArrow dir={-1} lit={glintTo === -1} />
          </Press>
          <Press
            onPress={() => { setTurnDir(1); setView((v) => (v + 1) % photos); }}
            cue="tick"
            scale={0.86}
            accessibilityRole="button"
            accessibilityLabel={`Next view (${view + 1} of ${photos})`}
            hitSlop={12}
            testID="v2-next"
            style={[styles.edge, styles.edgeRight, { top: middle - 26, marginTop: 0 }]}
          >
            <TurnArrow dir={1} lit={glintTo === 1} />
          </Press>
        </>
      ) : null}
      <View style={[styles.toasts, { top: hudTop + ref.space.sm }]} pointerEvents="none">
        {toasts.length ? <SlipToast key={`${toasts.length}-${toasts[0]}`} text={toasts[0]} onHide={() => setToasts((t) => t.slice(1))} /> : null}
      </View>


      {/* The tools, in the game view's bottom corners (above the ledge). */}
      {toolsOut && frameHere ? (
        <>
          <Magnifier
            at={{ left: ref.space.sm, top: toolTop }}
            lifted={lensUp}
            carry={lens}
            onDragStart={() => { feedback.tick(); setShown(null); setLensUp(true); setCarried("magnifier"); }}
            onDrop={dropLens}
          />
          <Flashlight at={{ left: screenW - TOOL - ref.space.sm, top: toolTop }} beamX={beam.x} beamY={beam.y} frame={frameHere} uv={uvOn} />
          {uvOn ? (
            // With the UV light on, the flashlight is a switch: a tap turns it back to the normal light.
            <Pressable
              onPress={uvOff}
              accessibilityRole="button"
              accessibilityLabel="Flashlight, UV on"
              accessibilityHint="Tap to switch back to your normal light."
              testID="v2-flashlight-uv-off"
              style={[styles.flashSwitch, { left: flashAt.left, top: flashAt.top }]}
            />
          ) : null}
        </>
      ) : null}

      {/* What's in hand, felt by the room before it's let go: keyholes glint for a key, surfaces take a tool's
          light or sheen; a tool tried on a bare surface still does its thing there (affordance/). */}
      {!open && !casebook && !completed ? (
        <RoomAffordance
          carried={carried}
          x={carried === "magnifier" ? lens.x : carry.x}
          y={carried === "magnifier" ? lens.y : carry.y}
          things={def.objects.filter((o) => o.photo_index === view && visible(o) && !o.trace)}
          states={state.objects}
          frame={frame}
          origin={root}
          top={hudTop}
          height={viewBottom - hudTop}
          flash={toolsOut ? flashAt : null}
          tried={tried}
        />
      ) : null}

      {!open ? (
        <View style={styles.foot} pointerEvents="box-none">
          {/* What the tapped item is (a clean card): above the tools and the cat, clear of them. */}
          {shownItem && !carrying ? (
            <View style={styles.overTools} pointerEvents="box-none">
              {shownItem ? (
                // Its name, and one short line of its own if it has one: never what to do with it.
                <ItemTag item={shownItem} name={capitalise(shownItem.name)} line={shownCard?.text} />
              ) : null}
            </View>
          ) : null}
          <View
            style={[styles.footRow, styles.ledge, { paddingBottom: insets.bottom + ref.space.sm }]}
            pointerEvents="box-none"
            onLayout={(e) => setLedgeTop(windowHeight - e.nativeEvent.layout.height)}
          >
            {/* The shelf under the room: the mode's wood, a brass lip, the felt-lined wells of the tray let into it. */}
            <Shelf height={V2.tray.height + SHELF_LIP + ref.space.sm * 2 + insets.bottom} />
            <View style={styles.trayWrap}>{tray}</View>
          </View>
          {/* The cat, peering over the ledge with its paws on its top edge, eyes on your light (over the close-up's
              sheet while that's up). Drawn after the ledge, at its measured height: a percentage inset on an absolute child of the auto-height
              ledge is dropped on iOS (Yoga), which left it centred in the ledge, under the tray's slots. */}
          {open || casebook ? null : (
            <View
              style={[styles.cat, { bottom: (ledgeTop === null ? V2.tray.height + ref.space.sm * 2 + insets.bottom + 1 : windowHeight - ledgeTop) - CAT_PAWS_OVER }]}
              pointerEvents="box-none"
            >
              {cat}
            </View>
          )}
        </View>
      ) : null}

      {open && targetObject?.trace && traces.some((t) => t.id === targetObject.id) ? (
        // A UV trace looked at closely: the trace itself, big (no sheet, no report).
        <TraceView
          trace={traces.find((t) => t.id === targetObject.id)!}
          genre={def.mode}
          photo={source && localFrame ? { source, cacheKey: photoKey(view), aspect: localFrame.width / localFrame.height } : undefined}
          onClose={() => setOpen(null)}
        />
      ) : null}
      {open && target && !targetObject?.trace ? (
        // The cipher wheel's close-up reads the coded line the player has found.
        <CipherContext.Provider value={target.archetype === "Decoder" ? cipherClues(def.cards, casebookCards) : NO_CIPHER}>
        {/* What the player holds: the balance is worked with the weights; a key's pressing is laid by the lock. */}
        <HeldContext.Provider value={state.inventory.map((id) => {
          const held = itemById(id);
          return { id, name: held?.name ?? id, text: held?.card ? casebookCards.find((c) => c.id === held.card)?.text : undefined };
        })}>
        <SignalContext.Provider value={signal}>
        <InspectView
          target={target}
          state={targetState}
          contents={contents[open.kind === "object" ? open.id : `item:${open.id}`] ?? []}
          game={roomId}
          onPickUp={(itemId) => pickUp(open.kind === "object" ? open.id : `item:${open.id}`, itemId)}
          tray={tray}
          cat={cat}
          item={open.kind === "item" ? itemById(open.id) : undefined}
          // Where the thing stands in the photo (root points): the close-up's table grows out of it.
          from={targetObject && frame && targetObject.photo_index === view
            ? { x: frame.x - root.x + (targetObject.box.x + targetObject.box.w / 2) * frame.width, y: frame.y - root.y + (targetObject.box.y + targetObject.box.h / 2) * frame.height }
            : null}
          busy={busy}
          cooldown={cooldown}
          finale={targetObject?.exit ? def.finale : undefined}
          ritualChoices={ritualChoices}
          onSet={async (control, value) => {
            const id = target!.id;
            const result = await act({ type: "set_control", target: id, control, value });
            takeAt(id, result);
            cues.nothing(id, result, { control, value });
          }}
          onSubmit={async (value) => takeAt(target!.id, await act({ type: "submit", object: target!.id, value }))}
          onTake={takeable ? async () => take(await act({ type: "set_control", target: target!.id, control: "taken", value: true }), "room", false, { object: target!.id }) : undefined}
          onClose={() => setOpen(null)}
          revision={revision}
        />
        </SignalContext.Provider>
        </HeldContext.Provider>
        </CipherContext.Provider>
      ) : null}

      {casebook ? (
        <Casebook
          cat={cat}
          objective={def.objective}
          board={def.finale.kind === "accusation"
            ? [
              { title: "Who", options: def.finale.suspects },
              { title: "Why", options: def.finale.motives },
              { title: "How", options: def.finale.methods },
            ]
            : undefined}
          struck={struck}
          onStrike={strike}
          cards={casebookCards}
          progress={progress}
          fresh={casebookFresh}
          log={threads.log}
          objects={def.objects}
          marks={state.overlays}
          onSeen={threads.seen}
          items={heldItems.map((i) => ({ id: i.id, name: capitalise(i.name), examinable: true, ...(i.torn ? { torn: i.torn } : {}) }))}
          hints={hints}
          canHint={canHint}
          glints={glints}
          onGlints={setGlints}
          onHint={askHint}
          onExamine={openItem}
          onRestart={() => {
            setShown(null);
            setCasebook(false);
            setOpen(null);
            // The player's side starts over with the room.
            setContents({});
            setCluesRead(0);
            setUvChecked([]);
            setUvOn(false);
            setElsewhere(null);
            // A fresh game: its mechanisms are new to her again.
            forgetNudges(roomId);
            restart().then((ok) => {
              if (!ok) toast("Couldn't restart. Check your connection.");
            });
          }}
          onClose={() => setCasebook(false)}
        />
      ) : null}

      {brief.open && !completed ? <Darkness /> : null}
      {lightsOn && !completed ? <LightsOn top={hudTop} bottom={viewBottom} onDone={() => setLightsOn(false)} /> : null}
      {brief.open && !completed ? (
        <Brief def={def} roomId={roomId} onBegin={() => { setLightsOn(true); brief.dismiss(); }} photo={sources.kind === "ready" && sources.sources[0] !== undefined ? { source: sources.sources[0], cacheKey: photoKey(0) } : undefined} />
      ) : null}

      {completed ? (
        <Ending
          text={ending ?? ""}
          door={exitObject && sources.kind === "ready" ? { source: sources.sources[exitObject.photo_index], cacheKey: photoKey(exitObject.photo_index), box: exitObject.box } : undefined}
          genre={def.mode}
          roomId={roomId}
          onDone={() => onComplete(record.finish(sources))}
        />
      ) : null}

      {/* The item in hand, over everything; sparkles where something went in. */}
      {carrying && itemById(carrying.id) ? (
        <CarriedItem item={itemById(carrying.id)!} size={carrying.size} carry={carry} origin={root} uv={uvOn && isUvLight(itemById(carrying.id)!)} />
      ) : null}
      {sparkle ? <Sparkle key={sparkle.at} x={sparkle.x} y={sparkle.y} /> : null}
      {reveal ? <Reveal kind={reveal.kind} title={reveal.title} text={reveal.text} onClose={() => setReveal(null)} /> : null}
      {torn ? (() => {
        const mine = heldItems.filter((i) => i.torn?.seed === torn.seed);
        const whole = mine.find((i) => i.variant === "print") ?? null;
        const look = (whole ?? mine[0])?.torn ?? def.items.find((i) => i.torn?.seed === torn.seed)?.torn;
        if (!look) return null;
        return (
          <TornSheet
            look={look}
            pieces={mine.filter((i) => i.variant === "piece")}
            whole={whole}
            turnOver={torn.whole}
            items={state.items}
            back={whole?.card ? casebookCards.find((c) => c.id === whole.card)?.text ?? null : null}
            onJoin={async (a, b) => {
              const result = await act({ type: "combine", items: [a, b] });
              take(result, "room", true);
              return result;
            }}
            onClose={() => setTorn(null)}
          />
        );
      })() : null}
      <HintTrail hint={hintTrail} objects={def.objects.filter((o) => visible(o) && !o.trace)} seen={state.seen} view={view} frame={frame} head={catHead}
        watching={!open && !casebook && !completed} origin={root} />
      {celebrate.screen?.point ? (
        <Burst key={celebrate.screen.id} x={celebrate.screen.point.x} y={celebrate.screen.point.y} genre={celebrate.screen.genre} strength={celebrate.screen.strength}
          level={celebrate.screen.level} count={celebrate.screen.count} seed={celebrate.screen.seed} />
      ) : null}

      </HandContext.Provider>
      </ShownProvider>
    </TapAwayView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  center: { alignItems: "center", justifyContent: "center", gap: ref.space.lg },
  back: { minHeight: ref.hit.min, justifyContent: "center" },
  view: { position: "absolute", left: 0, right: 0, overflow: "hidden" },
  toasts: { position: "absolute", left: 0, right: 0, alignItems: "center" },
  edge: {
    position: "absolute", top: "50%", marginTop: -26, width: 52, height: 52, borderRadius: 26, alignItems: "center", justifyContent: "center",
    zIndex: 10,
  },
  edgeLeft: { left: ref.space.sm },
  edgeRight: { right: ref.space.sm },
  foot: { position: "absolute", left: 0, right: 0, bottom: 0, gap: ref.space.sm },
  footRow: { flexDirection: "row", alignItems: "center", gap: ref.space.sm },
  ledge: { paddingHorizontal: ref.space.lg, paddingTop: ref.space.sm + SHELF_LIP },
  // Just right of the magnifier (bottom-left of the photo), clear of it.
  // Above everything in the foot (zIndex, and elevation on Android), its bottom on the ledge's top edge.
  cat: { position: "absolute", left: ref.space.sm + TOOL + ref.space.sm, zIndex: 20, elevation: 20 },
  trayWrap: { flex: 1 },
  // Over the flashlight while the UV light is on (the art itself takes no touches).
  flashSwitch: { position: "absolute", width: TOOL, height: TOOL, zIndex: 9 },
  // The item card stands on the tools' row (the magnifier, the cat, the flashlight), never over it.
  overTools: { gap: ref.space.sm, paddingBottom: TOOL + ref.space.sm * 2 },
});

