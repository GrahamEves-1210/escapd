// The torn photograph, on the table (shared core puzzles/torn.ts). The pieces in hand lie scattered on the
// close-up's felt, each the piece itself (journal/TornPrint.tsx: its part of the print, its torn edges), some
// turned on their side or upside down. A tap turns a piece a quarter; a drag moves it (a group of joined
// pieces moves as one). Let go the right way up with its torn edge against its partner's, it slides home and
// the two are one: a light paper tap under the finger, nothing said. Only a tear's own partner fits it, so the
// shapes are the clue. With the last tear joined the engine hands over the whole print: it settles in the
// middle of the table and turns over to its back, where the writing runs across the tears; the front keeps
// somebody's ink round one thing in the room.
//
// What's joined is the engine's (each piece's `joined_<k>`), so the table opens as it was left; where loose
// pieces lie is only the table's. One gesture on the felt finds the piece by its paper (never the empty corners
// of its box), so a corner lying under a big piece's box still comes up. Reduced motion: pieces jump home and
// the print turns over without the swing. A screen reader:
// each piece says what it is and how it lies; "Turn it" turns it, "Place it" fits it to a partner in hand.
import { useEffect, useMemo, useRef, useState } from "react";
import { StyleSheet, View, useWindowDimensions } from "react-native";
import { GestureDetector, useCompetingGestures, usePanGesture, useTapGesture } from "react-native-gesture-handler";
import Animated, { Easing, ReduceMotion, useAnimatedReaction, useAnimatedStyle, useDerivedValue, useSharedValue, withTiming, type SharedValue } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { scheduleOnRN } from "react-native-worklets";
import { tearPrint, type ActionResult, type ItemDef, type TornLook, type TornPrint } from "@/engine/v2";
import { useFeedback } from "@/game/feedback";
import { useModeTheme } from "@/game/mode";
import { useTheme } from "@/theme/ThemeProvider";
import { CloseStud, TableTop, TABLE_EDGE } from "../hud/Table";
import { useBaked } from "../cutout";
import { useShown } from "../shown";
import { pieceBox, printAspect, TornArt, tornCrop, TornSnapshot } from "../journal/TornPrint";
import { extentOf, groupsOf, joinedEdges, partnerOf, scatter, snapFor, type Placed } from "./tornTable";

const QUARTER = ["the right way up", "turned on its side", "upside down", "turned on its other side"];
const GLIDE = { duration: 170, easing: Easing.out(Easing.cubic), reduceMotion: ReduceMotion.Never } as const;

export function TornSheet({ look, pieces, whole, turnOver = false, items, back, onJoin, onClose }: {
  /** The print (any of its items' looks). */
  look: TornLook;
  /** Its pieces in hand. */
  pieces: ItemDef[];
  /** The whole print, once it is (in hand). */
  whole: ItemDef | null;
  /** Opened the moment it became whole (its last tear joined in the tray): it turns over at once. */
  turnOver?: boolean;
  /** Held items' state: which tears are joined. */
  items: Record<string, Record<string, unknown>>;
  /** What its back says, once it's whole. */
  back: string | null;
  onJoin: (a: string, b: string) => Promise<ActionResult | null>;
  onClose: () => void;
}) {
  const theme = useModeTheme();
  const { reducedMotion } = useTheme();
  const feedback = useFeedback();
  const insets = useSafeAreaInsets();
  const { width: screenW, height: screenH } = useWindowDimensions();
  const shown = useShown();
  const baked = useBaked("snapshot", shown.genre, tornCrop(shown, look));
  const print = useMemo(() => tearPrint(look.seed, look.of), [look.seed, look.of]);
  const top = insets.top + 58;
  const table = { w: screenW, h: screenH - top - TABLE_EDGE };
  const W = Math.round(Math.min(290, screenW * 0.66, table.h * 0.55));
  const H = Math.round(W / printAspect(look, baked));

  // The pieces in hand, by their place in the print.
  const ids = useMemo(() => print.pieces.map((_, i) => pieces.find((p) => p.torn?.piece === i)?.id), [print, pieces]);
  const present = useMemo(() => new Set(ids.flatMap((id, i) => (id ? [i] : []))), [ids]);
  // Joined: the engine's, and any join sent and not yet answered.
  const [pending, setPending] = useState<number[]>([]);
  const joined = useMemo(() => [...new Set([...joinedEdges(print, ids, items), ...pending])], [print, ids, items, pending]);
  const groups = useMemo(() => groupsOf(print, joined, present), [print, joined, present]);
  const groupId = useMemo(() => print.pieces.map((_, i) => groups.findIndex((g) => g.includes(i))), [print, groups]);

  // Where each lies (shared: a drag moves its group on the UI thread) and how it's turned.
  const [initial] = useState(() => scatter(print, groupsOf(print, joinedEdges(print, ids, items), present), look.seed, table, W, H));
  const pos = useSharedValue<{ x: number; y: number }[]>(initial.map(({ x, y }) => ({ x, y })));
  const start = useSharedValue<{ x: number; y: number }[]>(initial.map(({ x, y }) => ({ x, y })));
  const group = useSharedValue<number[]>(groupId);
  useEffect(() => {
    group.set(groupId);
  }, [group, groupId]);
  const [turns, setTurns] = useState<number[]>(() => initial.map((p) => p.r));
  // The order they lie in, the last one moved on top.
  const [stack, setStack] = useState<number[]>(() => print.pieces.map((_, i) => i));
  // A group sliding home: its members and how far they came (each piece eases the last bit itself).
  const [glide, setGlide] = useState<{ n: number; by: Record<number, { dx: number; dy: number }> } | null>(null);

  const placed = (): Placed[] => pos.get().map((p, i) => ({ ...p, r: turns[i] }));
  // What the table's gesture needs on the UI thread: how each lies, the pieces in hand top first, the outlines.
  const turnsUI = useSharedValue<number[]>(turns);
  const topFirst = useSharedValue<number[]>([]);
  useEffect(() => {
    turnsUI.set(turns);
  }, [turnsUI, turns]);
  useEffect(() => {
    topFirst.set([...stack].reverse().filter((i) => present.has(i)));
  }, [topFirst, stack, present]);
  const shapes = useMemo(() => print.pieces.map((p) => ({ pts: p.outline.map((q) => [q.x * W, q.y * H]), c: [p.centre.x * W, p.centre.y * H] })), [print, W, H]);
  // The piece under the finger (its paper, not the empty corners of its box), -1 for none.
  const held = useSharedValue(-1);
  const down = useSharedValue({ x: 0, y: 0 });
  const lift = useSharedValue(-1);
  const raise = (i: number) => {
    const g = groups.find((x) => x.includes(i)) ?? [i];
    setStack((s) => [...s.filter((k) => !g.includes(k)), ...g]);
  };
  const turn = (i: number) => {
    const g = groups.find((x) => x.includes(i)) ?? [i];
    // A group already joined lies the right way up: it doesn't turn.
    if (g.length > 1) {
      feedback.tick();
      return;
    }
    feedback.tick();
    raise(i);
    const next = turns.map((r, k) => (k === i ? r + 1 : r));
    setTurns(next);
    // Turned, it still lies on the table: a long piece stood on end comes in from the edge.
    const k = keepOn([i], next);
    if (k.dx || k.dy) {
      const now = pos.get();
      pos.set(now.map((p, j) => (j === i ? { x: p.x + k.dx, y: p.y + k.dy } : p)));
      if (!reducedMotion) setGlide((x) => ({ n: (x?.n ?? 0) + 1, by: { [i]: k } }));
    }
  };
  /** How far a group must move so none of it hangs off the table, as it lies (zero when it's on it). */
  const keepOn = (g: readonly number[], r: readonly number[], at = pos.get()) => {
    const e = extentOf(print, g, r, W, H);
    const ex = at[g[0]].x + e.x0, ey = at[g[0]].y + e.y0;
    return { dx: Math.min(table.w - 6 - e.w, Math.max(6, ex)) - ex, dy: Math.min(table.h - 6 - e.h, Math.max(6, ey)) - ey };
  };
  /** Joins the group of `a` onto `b` (b stays put), sends the tear to the engine. */
  const join = (edge: number, a: number, b: number) => {
    const g = groups.find((x) => x.includes(a)) ?? [a];
    const gb = groups.find((x) => x.includes(b)) ?? [b];
    const now = pos.get();
    const dx = now[b].x - now[a].x, dy = now[b].y - now[a].y;
    // The two as one, then the whole of it kept on the table (a print joined at the edge comes in a little).
    const all = [...g, ...gb];
    const { dx: kx, dy: ky } = keepOn([b, ...all], print.pieces.map(() => 0), now);
    pos.set(now.map((p, k) => (g.includes(k) ? { x: p.x + dx + kx, y: p.y + dy + ky } : gb.includes(k) ? { x: p.x + kx, y: p.y + ky } : p)));
    setJoinedAt({ x: now[b].x + kx, y: now[b].y + ky });
    setTurns((t) => t.map((r, k) => (all.includes(k) ? 0 : r)));
    if (!reducedMotion) {
      const by: Record<number, { dx: number; dy: number }> = {};
      for (const k of g) by[k] = { dx: dx + kx, dy: dy + ky };
      if (kx || ky) for (const k of gb) by[k] = { dx: kx, dy: ky };
      setGlide((x) => ({ n: (x?.n ?? 0) + 1, by }));
    }
    // The two halves of the tear press together: a light paper tap, no sound.
    feedback.paperFold();
    setPending((p) => [...p, edge]);
    const [ia, ib] = [ids[a], ids[b]];
    if (ia && ib) {
      void onJoin(ia, ib).then(() => setPending((p) => p.filter((k) => k !== edge)));
    }
  };
  const dropped = (i: number) => {
    const g = groups.find((x) => x.includes(i)) ?? [i];
    const hit = snapFor(print, g, placed(), present, W);
    if (hit) {
      join(hit.edge, hit.a, hit.b);
      return;
    }
    // Kept on the table: nothing of it hangs off the edge.
    const now = pos.get();
    const { dx: kx, dy: ky } = keepOn(g, turns, now);
    if (kx || ky) pos.set(now.map((p, k) => (g.includes(k) ? { x: p.x + kx, y: p.y + ky } : p)));
  };
  /** The screen reader's "Place it": fits the piece's group to a partner in hand. */
  const place = (i: number) => {
    const g = groups.find((x) => x.includes(i)) ?? [i];
    const hit = partnerOf(print, g, present);
    if (!hit) {
      feedback.tick();
      return;
    }
    join(hit.edge, hit.a, hit.b);
  };

  // Whole: the print settles in the middle of the table and turns over to its back (opened whole, it lies there front up).
  const wholeNow = !!whole;
  const [openedWhole] = useState(wholeNow && !turnOver);
  const turning = wholeNow && !openedWhole;
  const settle = useSharedValue(wholeNow ? 1 : 0);
  // Where the joined print lay when it became whole (its pieces' place), to come from.
  const [joinedAt, setJoinedAt] = useState<{ x: number; y: number } | null>(null);
  const from = openedWhole || turnOver ? null : joinedAt;
  useEffect(() => {
    if (!wholeNow) return;
    settle.set(reducedMotion ? 1 : withTiming(1, { duration: 520, easing: Easing.inOut(Easing.cubic), reduceMotion: ReduceMotion.Never }));
  }, [wholeNow, reducedMotion, settle]);
  const centre = { x: (table.w - W) / 2, y: Math.max(16, (table.h - H) / 2 - 24) };
  const f = from ?? centre;
  const wholeStyle = useAnimatedStyle(() => {
    const t = settle.get();
    return { transform: [{ translateX: f.x + (centre.x - f.x) * t }, { translateY: f.y + (centre.y - f.y) * t }] };
  });

  // The gesture's worklets call back through these, so they always reach this render's pieces and turns.
  const latest = useRef({ raise, dropped, turn });
  useEffect(() => {
    latest.current = { raise, dropped, turn };
  });
  const [call] = useState(() => ({
    raise: (i: number) => latest.current.raise(i),
    dropped: (i: number) => latest.current.dropped(i),
    turn: (i: number) => latest.current.turn(i),
  }));
  const pan = usePanGesture({
    minDistance: 3,
    maxPointers: 1,
    testID: "torn-pan",
    onBegin: (e) => {
      "worklet";
      held.set(pieceAt(e.x, e.y, topFirst.get(), pos.get(), turnsUI.get(), shapes));
      // Where the finger came down (the drag is measured from there, not from where it was first seen to move).
      down.set({ x: e.absoluteX, y: e.absoluteY });
      start.set(pos.get());
    },
    onActivate: () => {
      "worklet";
      const i = held.get();
      if (i < 0) return;
      lift.set(i);
      scheduleOnRN(call.raise, i);
    },
    onUpdate: (e) => {
      "worklet";
      const i = held.get();
      if (i < 0) return;
      const g = group.get(), s = start.get(), d = down.get();
      const dx = e.absoluteX - d.x, dy = e.absoluteY - d.y;
      pos.set(s.map((p, k) => (g[k] === g[i] ? { x: p.x + dx, y: p.y + dy } : p)));
    },
    onDeactivate: () => {
      "worklet";
      const i = held.get();
      lift.set(-1);
      if (i >= 0) scheduleOnRN(call.dropped, i);
    },
    onFinalize: () => {
      "worklet";
      held.set(-1);
      lift.set(-1);
    },
  });
  const tap = useTapGesture({
    onActivate: (e) => {
      "worklet";
      const i = pieceAt(e.x, e.y, topFirst.get(), pos.get(), turnsUI.get(), shapes);
      if (i >= 0) scheduleOnRN(call.turn, i);
    },
  });
  // A drag moves a piece (and whatever is joined to it); a tap, no drag, turns it a quarter.
  const gesture = useCompetingGestures(pan, tap);

  return (
    <View style={[StyleSheet.absoluteFill, styles.root, { backgroundColor: theme.ground }]} testID="torn-sheet">
      <View style={[styles.table, { top }]}>
        <TableTop />
        <GestureDetector gesture={gesture}>
          <View style={[styles.felt, { top: TABLE_EDGE }]} testID="torn-felt">
            {wholeNow && whole?.torn ? (
              <Animated.View style={[styles.whole, wholeStyle]} testID="torn-whole">
                <TornSnapshot
                  key={turning ? 1 : 0}
                  look={whole.torn}
                  back={back ?? ""}
                  width={W}
                  rotate={-1.5}
                  flipped={false}
                  autoTurnAfter={turning ? 900 : undefined}
                  testID="torn-print"
                />
              </Animated.View>
            ) : (
              // (Always in the same order, lifted by z: moving a view in the middle of a drag would drop the touch.)
              print.pieces.map((_, i) => i).filter((i) => present.has(i)).map((i) => (
                <Piece
                  key={i}
                  index={i}
                  z={stack.indexOf(i)}
                  look={look}
                  print={print}
                  W={W}
                  H={H}
                  pos={pos}
                  lift={lift}
                  group={group}
                  turn={turns[i]}
                  glide={glide?.by[i] ? { n: glide.n, ...glide.by[i] } : null}
                  reduced={reducedMotion}
                  name={pieces.find((p) => p.id === ids[i])?.name ?? "Torn photograph"}
                  joinedTo={(groups.find((g) => g.includes(i))?.length ?? 1) - 1}
                  onTurn={turn}
                  onPlace={place}
                />
              ))
            )}
          </View>
        </GestureDetector>
      </View>
      <View style={[styles.close, { top: insets.top + 12 }]}>
        <CloseStud onPress={onClose} label="Put it away" testID="torn-close" />
      </View>
    </View>
  );
}

/** Whether a point (print points) is on a piece's paper, or within a fingertip of its edge. */
function onPaper(x: number, y: number, pts: number[][]): boolean {
  "worklet";
  let inside = false, near = Infinity;
  for (let k = 0, j = pts.length - 1; k < pts.length; j = k++) {
    const [xi, yi] = pts[k], [xj, yj] = pts[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    const dx = xj - xi, dy = yj - yi, L = dx * dx + dy * dy || 1;
    const t = Math.min(1, Math.max(0, ((x - xi) * dx + (y - yi) * dy) / L));
    near = Math.min(near, Math.hypot(x - xi - t * dx, y - yi - t * dy));
  }
  return inside || near <= 9;
}

/** The topmost piece in hand whose paper is under a point of the table, or -1. */
function pieceAt(x: number, y: number, topFirst: number[], at: { x: number; y: number }[], turns: number[], shapes: { pts: number[][]; c: number[] }[]): number {
  "worklet";
  for (const i of topFirst) {
    // Back into the print's own points: off its place, and unturned about its middle.
    const [cx, cy] = shapes[i].c;
    const dx = x - at[i].x - cx, dy = y - at[i].y - cy;
    const r = (((turns[i] ?? 0) % 4) + 4) % 4;
    const [ux, uy] = r === 1 ? [dy, -dx] : r === 2 ? [-dx, -dy] : r === 3 ? [-dy, dx] : [dx, dy];
    if (onPaper(cx + ux, cy + uy, shapes[i].pts)) return i;
  }
  return -1;
}

function Piece({ index: i, z, look, print, W, H, pos, lift: liftUI, group, turn, glide, reduced, name, joinedTo, onTurn, onPlace }: {
  index: number; z: number; look: TornLook; print: TornPrint; W: number; H: number;
  pos: SharedValue<{ x: number; y: number }[]>; lift: SharedValue<number>; group: SharedValue<number[]>;
  turn: number; glide: { n: number; dx: number; dy: number } | null; reduced: boolean; name: string; joinedTo: number;
  onTurn: (i: number) => void; onPlace: (i: number) => void;
}) {
  const box = useMemo(() => pieceBox(print, i), [print, i]);
  const c = print.pieces[i].centre;
  const lift = useSharedValue(0);
  const spin = useSharedValue(turn * 90);
  useEffect(() => {
    spin.set(reduced ? turn * 90 : withTiming(turn * 90, { duration: 200, easing: Easing.out(Easing.quad), reduceMotion: ReduceMotion.Never }));
  }, [turn, reduced, spin]);
  // The last bit home, eased (the group's place has already moved there).
  const nx = useSharedValue(0), ny = useSharedValue(0);
  const glideN = glide?.n;
  useEffect(() => {
    if (!glide) return;
    nx.set(-glide.dx);
    ny.set(-glide.dy);
    nx.set(withTiming(0, GLIDE));
    ny.set(withTiming(0, GLIDE));
    // (Only a new glide restarts it.)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [glideN]);
  // Lifted while its group is in hand.
  const lifted = useDerivedValue(() => {
    const h = liftUI.get();
    return h >= 0 && group.get()[h] === group.get()[i] ? 1 : 0;
  });
  useAnimatedReaction(() => lifted.get(), (v, was) => {
    if (v !== was) lift.set(withTiming(v, { duration: v ? 90 : 140 }));
  });
  const style = useAnimatedStyle(() => {
    const p = pos.get()[i];
    return {
      left: p.x + box.x * W + nx.get(),
      top: p.y + box.y * H + ny.get(),
      transform: [{ rotate: `${spin.get()}deg` }, { scale: 1 + 0.04 * lift.get() }],
    };
  });
  const lies = QUARTER[((turn % 4) + 4) % 4];
  return (
      <Animated.View
        pointerEvents="none"
        style={[styles.piece, { zIndex: z + 1, width: box.w * W, height: box.h * H, transformOrigin: `${((c.x - box.x) / box.w) * 100}% ${((c.y - box.y) / box.h) * 100}%` }, style]}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={`${name}, ${lies}${joinedTo ? `, joined to ${joinedTo === 1 ? "another piece" : `${joinedTo} other pieces`}` : ""}`}
        accessibilityHint="Drag it so its torn edge meets the edge it was torn from."
        accessibilityActions={[{ name: "activate", label: "Turn it" }, { name: "place", label: "Place it against its torn edge" }]}
        onAccessibilityAction={(e) => (e.nativeEvent.actionName === "place" ? onPlace(i) : onTurn(i))}
        testID={`torn-piece-${i}`}
      >
        <TornArt look={look} pieces={[i]} width={W} view={box} />
      </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: { zIndex: 70 },
  table: { position: "absolute", left: 0, right: 0, bottom: 0 },
  felt: { position: "absolute", left: 0, right: 0, bottom: 0 },
  piece: { position: "absolute" },
  whole: { position: "absolute", left: 0, top: 0 },
  close: { position: "absolute", right: 16 },
});
