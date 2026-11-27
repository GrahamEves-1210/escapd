// The room answering what's in hand, before it's let go (affordance/fit.ts):
// carried over the photo, a key makes every keyhole in view catch a glint of
// brass, brighter the nearer it comes; the fingerprint brush makes the smooth
// things it could dust take a soft sheen of powder; the UV light throws its
// violet pool on whatever it's over, and the flashlight's lens takes the same
// violet as it nears it (that's where it goes); the magnifier's glass catches a
// glint on the thing it's over. Paper and anything else: nothing reaches for
// it. One cue per kind, by what fits, never by what's right.
//
// And a tool tried on a bare surface still does its thing there: the UV light
// shows plain wall in its violet; the brush leaves a breath of powder that
// takes no print. Then it goes back.
//
// Drawn over the game view in the player's root points, under the carried
// thing, touching nothing. Reduced motion: the cues still come and go (light,
// not movement), with no swelling or turning.
import { useEffect } from "react";
import { StyleSheet, View } from "react-native";
import Animated, {
  Easing, ReduceMotion, useAnimatedStyle, useSharedValue, withDelay, withSequence, withTiming, type SharedValue,
} from "react-native-reanimated";
import Svg, { Circle, Defs, Ellipse, LinearGradient, Path, RadialGradient, Stop } from "react-native-svg";
import type { ObjectDef, Rect as Box } from "@/engine/v2";
import { useTheme } from "@/theme/ThemeProvider";
import { useGradId } from "../mechanisms/materials";
import { lensPoint, TOOL } from "../Tools";
import { KEYHOLE_AT, takes, type Fit } from "./fit";
import { nearness } from "./Near";
import { REFUSE } from "../Carry";

/** What's in hand, for the room: a held item's fit, or the magnifier. */
export type Carried = Fit | "magnifier";

type Thing = Pick<ObjectDef, "id" | "box" | "archetype" | "type" | "submit" | "exit" | "trace">;
type Win = { x: number; y: number; width: number; height: number };

/**
 * A tool just tried on a surface that had nothing for it (its effect plays there, then fades); or a key tried in
 * a keyhole it doesn't turn in (the keyhole stays lit while the key is worked in it).
 */
export interface Tried { id: string; box: Box; fit: "uv" | "brush" | "key"; at: number }

export const TRIED_MS = { in: 160, hold: 520, out: 420 } as const;

const UV = { pool: "rgb(150,104,255)", lens: "rgb(176,140,255)" };
const POWDER = "rgb(226,222,214)";
const BRASS_GLINT = { core: "#FFF4D6", glow: "#F2C46A" };
/** The light a lens gathers: the torch's own warm white. */
const GLASS = "rgb(255,236,204)";

export function RoomAffordance({ carried, x, y, things, states, frame, origin, top, height, flash, tried }: {
  carried: Carried | null;
  /** The carried thing's centre (window points): an item's body, or the magnifier's. */
  x: SharedValue<number>;
  y: SharedValue<number>;
  /** The objects on the photo in view (visible, not traces). */
  things: Thing[];
  /** Their state now (a drawer's keyhole shows while it's locked). */
  states: Record<string, Record<string, unknown>>;
  /** The photo's frame (window points). */
  frame: Win | null;
  /** The player's root in the window: these are drawn in its points. */
  origin: { x: number; y: number };
  /** The game view's top and height (root points): nothing is drawn outside it. */
  top: number;
  height: number;
  /** The flashlight in its corner (root points of its square), when the tools are out. */
  flash: { left: number; top: number } | null;
  tried: Tried | null;
}) {
  if (!frame) return null;
  // Window points to this layer's.
  const ox = origin.x, oy = origin.y + top;
  const place = (b: Box) => ({ x: frame.x + b.x * frame.width, y: frame.y + b.y * frame.height, w: b.w * frame.width, h: b.h * frame.height });
  const fit: Fit | null = carried && carried !== "magnifier" ? carried : null;
  const fitting = fit ? things.filter((t) => takes(fit, t, states[t.id])) : [];
  const triedThing = tried ? things.find((t) => t.id === tried.id) : undefined;
  return (
    <View pointerEvents="none" style={[styles.layer, { top, height }]} testID="v2-affordance">
      {fit === "key"
        ? fitting.map((t) => <KeyholeCue key={t.id} box={place(t.box)} ox={ox} oy={oy} x={x} y={y} />)
        : null}
      {fit === "brush"
        ? fitting.map((t) => <SheenCue key={t.id} box={place(t.box)} ox={ox} oy={oy} x={x} y={y} color={POWDER} strength={0.28} />)
        : null}
      {fit === "uv" ? <UvPool ox={ox} oy={oy} x={x} y={y} /> : null}
      {fit === "uv" && flash ? <LensCue flash={flash} oy={top} ox={0} x={x} y={y} origin={origin} /> : null}
      {carried === "magnifier"
        ? things.map((t, i) => <GlassCue key={t.id} index={i} boxes={things.map((o) => place(o.box))} box={place(t.box)} ox={ox} oy={oy} x={x} y={y} />)
        : null}
      {tried && triedThing ? <TriedCue key={tried.at} tried={tried} box={place(triedThing.box)} ox={ox} oy={oy} /> : null}
    </View>
  );
}

type Placed = { x: number; y: number; w: number; h: number };

/** Where a thing's keyhole mark goes, and how big (points). */
function keyholeAt(box: Placed) {
  const h = Math.max(18, Math.min(28, Math.min(box.w, box.h) * 0.3));
  return { cx: box.x + box.w * KEYHOLE_AT.x, cy: box.y + box.h * KEYHOLE_AT.y, w: h * 0.72, h };
}

/** A keyhole catching the light as a key comes near: its brass escutcheon lit, the hole dark in it, brighter the nearer. */
function KeyholeCue({ box, ox, oy, x, y }: { box: Placed; ox: number; oy: number; x: SharedValue<number>; y: SharedValue<number> }) {
  const { reducedMotion } = useTheme();
  const k = keyholeAt(box);
  const style = useAnimatedStyle(() => {
    const n = nearness(x.get(), y.get(), box.x, box.y, box.w, box.h);
    return { opacity: n, transform: [{ scale: reducedMotion ? 1 : 0.8 + 0.2 * n }] };
  });
  return (
    <Animated.View style={[styles.at, { left: k.cx - ox - k.w, top: k.cy - oy - k.h, width: k.w * 2, height: k.h * 2 }, style]} testID="v2-cue-keyhole">
      <KeyholeMark w={k.w} h={k.h} />
    </Animated.View>
  );
}

/** A small brass escutcheon with its keyhole, lit warm, a soft glow round it (drawn twice its size, centred). */
function KeyholeMark({ w, h }: { w: number; h: number }) {
  const g = useGradId();
  const glow = g("kg"), brass = g("kb");
  const W = w * 2, H = h * 2, cx = W / 2, cy = H / 2;
  const r = w * 0.17;
  const hole = `M${cx - r * 0.55} ${cy - h * 0.02}L${cx - r * 0.95} ${cy + h * 0.28}H${cx + r * 0.95}L${cx + r * 0.55} ${cy - h * 0.02}Z`;
  return (
    <Svg width={W} height={H}>
      <Defs>
        <RadialGradient id={glow.id} cx="50%" cy="50%" r="50%">
          <Stop offset="0" stopColor={BRASS_GLINT.glow} stopOpacity={0.55} />
          <Stop offset="1" stopColor={BRASS_GLINT.glow} stopOpacity={0} />
        </RadialGradient>
        <LinearGradient id={brass.id} x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor={BRASS_GLINT.core} />
          <Stop offset="0.45" stopColor="#E2B865" />
          <Stop offset="1" stopColor="#8A6529" />
        </LinearGradient>
      </Defs>
      <Ellipse cx={cx} cy={cy} rx={w} ry={h} fill={glow.url} />
      <Ellipse cx={cx} cy={cy} rx={w / 2} ry={h / 2} fill={brass.url} stroke="#3A2810" strokeWidth={0.8} />
      <Circle cx={cx} cy={cy - h * 0.08} r={r} fill="#1E1418" />
      <Path d={hole} fill="#1E1418" />
    </Svg>
  );
}

/** A soft sheen over a surface (light on it, no edge): stronger the nearer the tool is. */
function SheenCue({ box, ox, oy, x, y, color, strength }: {
  box: Placed; ox: number; oy: number; x: SharedValue<number>; y: SharedValue<number>; color: string; strength: number;
}) {
  const style = useAnimatedStyle(() => ({ opacity: strength * nearness(x.get(), y.get(), box.x, box.y, box.w, box.h, 70) }));
  return (
    <Animated.View style={[styles.at, { left: box.x - ox, top: box.y - oy, width: box.w, height: box.h }, style]} testID="v2-cue-sheen">
      <Wash w={box.w} h={box.h} color={color} />
    </Animated.View>
  );
}

/** Light with no edge across a box: an oval, full at its middle, gone at its rim. */
export function Wash({ w, h, color, inner = 0.9 }: { w: number; h: number; color: string; inner?: number }) {
  const g = useGradId()("wash");
  return (
    <Svg width={w} height={h}>
      <Defs>
        <RadialGradient id={g.id} cx="50%" cy="50%" rx="50%" ry="50%">
          <Stop offset="0" stopColor={color} stopOpacity={inner} />
          <Stop offset="0.55" stopColor={color} stopOpacity={inner * 0.55} />
          <Stop offset="1" stopColor={color} stopOpacity={0} />
        </RadialGradient>
      </Defs>
      <Ellipse cx={w / 2} cy={h / 2} rx={w / 2} ry={h / 2} fill={g.url} />
    </Svg>
  );
}

/** The UV light carried over the room: its violet pool on what's under it. */
function UvPool({ ox, oy, x, y }: { ox: number; oy: number; x: SharedValue<number>; y: SharedValue<number> }) {
  const R = 70;
  const style = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() - ox - R }, { translateY: y.get() - oy - R }] }));
  return (
    <Animated.View style={[styles.at, { left: 0, top: 0, width: 2 * R, height: 2 * R, opacity: 0.5 }, style]} testID="v2-cue-uv">
      <Wash w={2 * R} h={2 * R} color={UV.pool} />
    </Animated.View>
  );
}

/** The flashlight's lens taking the UV light's violet as it comes near: that's where it goes. */
function LensCue({ flash, ox, oy, origin, x, y }: {
  flash: { left: number; top: number }; ox: number; oy: number; origin: { x: number; y: number }; x: SharedValue<number>; y: SharedValue<number>;
}) {
  const r = TOOL * 0.3;
  // Its lens, high on its centre line (Tools LIGHT_LENS_Y).
  const cx = flash.left + TOOL / 2, cy = flash.top + TOOL * 0.167;
  const wx = origin.x + flash.left, wy = origin.y + flash.top;
  const style = useAnimatedStyle(() => ({ opacity: 0.85 * nearness(x.get(), y.get(), wx, wy, TOOL, TOOL, 140) }));
  return (
    <Animated.View style={[styles.at, { left: cx - ox - r, top: cy - oy - r, width: 2 * r, height: 2 * r }, style]} testID="v2-cue-flashlight">
      <Wash w={2 * r} h={2 * r} color={UV.lens} inner={1} />
    </Animated.View>
  );
}

/** The magnifier's glass gathering the light onto the one thing under its lens (the smallest, as a drop would pick). */
function GlassCue({ index, boxes, box, ox, oy, x, y }: {
  index: number; boxes: Placed[]; box: Placed; ox: number; oy: number; x: SharedValue<number>; y: SharedValue<number>;
}) {
  const flat = boxes.map((b) => [b.x, b.y, b.w, b.h] as const);
  const style = useAnimatedStyle(() => {
    const p = lensPoint(x.get(), y.get());
    let hit = -1;
    for (let i = 0; i < flat.length; i++) {
      const b = flat[i];
      if (p.x >= b[0] && p.x <= b[0] + b[2] && p.y >= b[1] && p.y <= b[1] + b[3] && (hit < 0 || b[2] * b[3] < flat[hit][2] * flat[hit][3])) hit = i;
    }
    return { opacity: withTiming(hit === index ? 0.32 : 0, { duration: 160 }) };
  });
  return (
    <Animated.View style={[styles.at, { left: box.x - ox, top: box.y - oy, width: box.w, height: box.h }, style]} testID="v2-cue-glass">
      <Wash w={box.w} h={box.h} color={GLASS} />
    </Animated.View>
  );
}

/** A tool tried on a surface with nothing for it: its light, or its powder, on the bare thing, a moment, then gone. */
function TriedCue({ tried, box, ox, oy }: { tried: Tried; box: Placed; ox: number; oy: number }) {
  if (tried.fit === "key") return <KeyTried box={box} ox={ox} oy={oy} />;
  return <ToolTried tried={tried} box={box} ox={ox} oy={oy} />;
}

/** A key in a keyhole it won't turn: the keyhole stays lit while the key is worked in it, then goes back to the dark. */
function KeyTried({ box, ox, oy }: { box: Placed; ox: number; oy: number }) {
  const k = useSharedValue(1);
  useEffect(() => {
    k.set(withDelay(REFUSE.jiggleMs, withTiming(0, { duration: 300, reduceMotion: ReduceMotion.Never })));
  }, [k]);
  const style = useAnimatedStyle(() => ({ opacity: k.get() }));
  const m = keyholeAt(box);
  return (
    <Animated.View style={[styles.at, { left: m.cx - ox - m.w, top: m.cy - oy - m.h, width: m.w * 2, height: m.h * 2 }, style]} testID="v2-tried-key">
      <KeyholeMark w={m.w} h={m.h} />
    </Animated.View>
  );
}

function ToolTried({ tried, box, ox, oy }: { tried: Tried; box: Placed; ox: number; oy: number }) {
  const k = useSharedValue(0);
  useEffect(() => {
    const t = (to: number, duration: number) => withTiming(to, { duration, easing: Easing.inOut(Easing.quad), reduceMotion: ReduceMotion.Never });
    k.set(withSequence(t(1, TRIED_MS.in), withDelay(TRIED_MS.hold, t(0, TRIED_MS.out))));
  }, [k]);
  const uv = tried.fit === "uv";
  const style = useAnimatedStyle(() => ({ opacity: k.get() * (uv ? 0.62 : 0.5) }));
  // Kept to about the size a light's pool or a brush's sweep would cover on it.
  const w = Math.max(72, Math.min(box.w, 220)), h = Math.max(72, Math.min(box.h, 220));
  return (
    <Animated.View
      style={[styles.at, { left: box.x + (box.w - w) / 2 - ox, top: box.y + (box.h - h) / 2 - oy, width: w, height: h }, style]}
      testID={uv ? "v2-tried-uv" : "v2-tried-powder"}
    >
      <Wash w={w} h={h} color={uv ? UV.pool : POWDER} inner={uv ? 0.95 : 0.8} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  layer: { position: "absolute", left: 0, right: 0, overflow: "hidden", zIndex: 12 },
  at: { position: "absolute" },
});
