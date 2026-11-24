// The signal on the room's photo (useSignal.ts): drawn over the source's own box on the player's own photo,
// in the Stage, under and over its dark.
//
//   lamp    the bulb catches: its light punches a pool out of the dark round the lamp (the wall and the
//           desk under it come up, falling off with distance, as a lit lamp's do), a warm bloom on the
//           shade and a hot core at the bulb; between flashes, only the faintest ember.
//   candle  the flame is a small steady light at the wick, its little pool on what's near; each pulse it
//           flares, the pool swelling and warming, then settles back.
//   frame   the picture itself knocks against the wall: its patch of the photo lifts and swings a degree
//           on its nail, sharp and back, and a pinch of dust drops from its bottom edge. Reduced motion:
//           no swing, the dust and a pale catch along its top edge show each knock instead.
//
// SignalPunch goes inside the Stage's dark layer (it is cut out of the dark, as a lit lamp is);
// SignalGlow over it; SignalShake under the canvas, over the photo.
import { memo, useMemo } from "react";
import { StyleSheet, View } from "react-native";
import { Circle, Group, Line, RadialGradient, Rect, vec } from "@shopify/react-native-skia";
import Animated, { useAnimatedStyle, useDerivedValue, type SharedValue } from "react-native-reanimated";
import type { ObjectType, Rect as Box, SignalVariant } from "@/engine/v2";
import type { Genre } from "@/lib/puzzle-types";
import { TreatedImage } from "@/components/noir";
import { useTheme } from "@/theme/ThemeProvider";
import type { SceneSource } from "@/render/SceneView";
import { PHOTO_CACHE } from "../transitions/Preload";

/** What the Stage needs to draw the signal on its photo. */
export interface StageSignal {
  id: string;
  box: Box;
  type: ObjectType;
  variant: SignalVariant;
  pulse: SharedValue<number>;
  beat: SharedValue<number>;
  since: SharedValue<number>;
}

/** Each mode's bulb: a noir lamp's amber, a crime scene's tired yellow-white, a haunting's pale. A flame is a flame. */
const LIGHT: Record<Genre, string> = { noir: "255,204,138", crime_scene: "240,232,196", paranormal: "236,224,255" };
const FLAME = "255,186,104";

/** Where the light comes from in the source's box (points), and how far its pool reaches. */
export function lightPoint(s: Pick<StageSignal, "box" | "type" | "variant">, w: number, h: number): { x: number; y: number; reach: number; core: number } {
  const bw = s.box.w * w, bh = s.box.h * h;
  const x = (s.box.x + s.box.w / 2) * w;
  if (s.variant === "candle") {
    // The flame sits at the top of the candle.
    return { x, y: s.box.y * h + bh * 0.06, reach: Math.max(w * 0.1, Math.max(bw, bh) * 1.4), core: Math.max(4, bw * 0.22) };
  }
  // A shade: high on a floor lamp, a third of the way down a desk lamp.
  const y = s.box.y * h + bh * (s.type === "floor_lamp" ? 0.16 : 0.32);
  return { x, y, reach: Math.max(bw, bh) * 2.3, core: Math.max(5, Math.min(bw, bh) * 0.18) };
}

/** Cut out of the Stage's dark (blend dstOut): the pool of light, as strong as the pulse; a candle keeps a little pool between. */
export const SignalPunch = memo(function SignalPunch({ signal, w, h }: { signal: StageSignal; w: number; h: number }) {
  const p = useMemo(() => lightPoint(signal, w, h), [signal, w, h]);
  const candle = signal.variant === "candle";
  const { pulse } = signal;
  const pool = useDerivedValue(() => (candle ? 0.42 + 0.58 * pulse.get() : 0.06 + 0.94 * pulse.get()));
  const reach = useDerivedValue(() => p.reach * (candle ? 0.6 + 0.4 * pulse.get() : 1));
  if (signal.variant === "frame") return null;
  return (
    <Circle cx={p.x} cy={p.y} r={reach} blendMode="dstOut" opacity={pool}>
      <RadialGradient c={vec(p.x, p.y)} r={p.reach} colors={["rgba(0,0,0,1)", "rgba(0,0,0,0.82)", "rgba(0,0,0,0.38)", "rgba(0,0,0,0)"]} positions={[0, 0.3, 0.62, 1]} />
    </Circle>
  );
});

/** Over the dark: the light's colour on what it falls on, a bloom round the shade or the flame, a hot core; a knock's dust. */
/** (`reduced`: the Stage's reduced motion, passed in: a Skia canvas's children don't see the app's context.) */
export const SignalGlow = memo(function SignalGlow({ signal, genre, w, h, reduced }: { signal: StageSignal; genre: Genre; w: number; h: number; reduced: boolean }) {
  const p = useMemo(() => lightPoint(signal, w, h), [signal, w, h]);
  const candle = signal.variant === "candle";
  const rgb = candle ? FLAME : LIGHT[genre];
  const { pulse } = signal;
  const tint = useDerivedValue(() => (candle ? 0.3 + 0.7 * pulse.get() : pulse.get()));
  const core = useDerivedValue(() => (candle ? 0.55 + 0.45 * pulse.get() : 0.04 + 0.96 * pulse.get()));
  // The hot core: the circle is its gradient's own size, so nothing cuts it off in a ring.
  const flare = useDerivedValue(() => p.core * 1.9 * (candle ? 1 + 0.9 * pulse.get() : 1));
  if (signal.variant === "frame") return <Dust signal={signal} w={w} h={h} reducedMotion={reduced} />;
  return (
    <Group>
      <Circle cx={p.x} cy={p.y} r={p.reach} opacity={tint}>
        <RadialGradient c={vec(p.x, p.y)} r={p.reach} colors={[`rgba(${rgb},0.34)`, `rgba(${rgb},0.16)`, `rgba(${rgb},0.05)`, `rgba(${rgb},0)`]} positions={[0, 0.25, 0.6, 1]} />
      </Circle>
      <Circle cx={p.x} cy={p.y} r={p.reach * 0.32} opacity={tint} blendMode="screen">
        <RadialGradient c={vec(p.x, p.y)} r={p.reach * 0.32} colors={[`rgba(${rgb},0.55)`, `rgba(${rgb},0.2)`, `rgba(${rgb},0)`]} positions={[0, 0.45, 1]} />
      </Circle>
      <Circle cx={p.x} cy={p.y} r={flare} opacity={core}>
        <RadialGradient c={vec(p.x, p.y)} r={flare} colors={["rgba(255,252,240,0.95)", `rgba(${rgb},0.6)`, `rgba(${rgb},0)`]} positions={[0, 0.3, 1]} />
      </Circle>
    </Group>
  );
});

/** A pinch of dust from a knocked frame's bottom edge: motes that drop and fade over most of a second. */
const MOTES = 7;
function Dust({ signal, w, h, reducedMotion }: { signal: StageSignal; w: number; h: number; reducedMotion: boolean }) {
  const bx = signal.box.x * w, by = signal.box.y * h, bw = signal.box.w * w, bh = signal.box.h * h;
  const motes = useMemo(() => Array.from({ length: MOTES }, (_, i) => {
    const r = (k: number) => {
      const v = Math.sin((i + 1) * 12.9898 + k * 78.233) * 43758.5453;
      return v - Math.floor(v);
    };
    return { x: bx + bw * (0.12 + 0.76 * r(1)), dx: (r(2) - 0.5) * 10, fall: 10 + 22 * r(3), size: 0.9 + 1.3 * r(4), lag: r(5) * 90 };
  }), [bx, bw]);
  return (
    <Group>
      {motes.map((m, i) => <Mote key={i} m={m} y={by + bh} since={signal.since} still={reducedMotion} />)}
      {/* What reduced motion has instead of the swing: the picture catches the light as it lifts off the wall,
          a pale catch along its top edge and its shadow under it, each knock. */}
      {reducedMotion ? <Catch x={bx} y={by} w={bw} h={bh} pulse={signal.pulse} /> : null}
    </Group>
  );
}

function Mote({ m, y, since, still }: { m: { x: number; dx: number; fall: number; size: number; lag: number }; y: number; since: SharedValue<number>; still: boolean }) {
  const k = useDerivedValue(() => {
    const t = since.get() - m.lag;
    return t < 0 ? -1 : Math.min(1, t / 700);
  });
  const cx = useDerivedValue(() => m.x + m.dx * Math.max(0, k.get()));
  // (Reduced motion: it barely drops, and fades where it fell.)
  const fall = still ? 3 : m.fall;
  const cy = useDerivedValue(() => y + 2 + fall * Math.max(0, k.get()) * Math.max(0, k.get()));
  const opacity = useDerivedValue(() => (k.get() < 0 ? 0 : 0.7 * (1 - k.get())));
  return <Circle cx={cx} cy={cy} r={m.size} color="rgba(226,216,196,1)" opacity={opacity} />;
}

function Catch({ x, y, w, h, pulse }: { x: number; y: number; w: number; h: number; pulse: SharedValue<number> }) {
  const wash = useDerivedValue(() => 0.16 * pulse.get());
  const edge = useDerivedValue(() => 0.85 * pulse.get());
  const under = useDerivedValue(() => 0.55 * pulse.get());
  return (
    <Group>
      <Rect x={x} y={y} width={w} height={h} color="rgba(240,232,214,1)" opacity={wash} />
      <Line p1={vec(x + w * 0.06, y + 1)} p2={vec(x + w * 0.94, y + 1)} strokeWidth={3} color="rgba(246,240,226,1)" opacity={edge} />
      <Line p1={vec(x + 3, y + h + 1.5)} p2={vec(x + w - 3, y + h + 1.5)} strokeWidth={3} color="rgba(0,0,0,1)" opacity={under} />
    </Group>
  );
}

/**
 * The knocked frame: its own patch of the photo, cut out and swung on its nail (top centre) a degree or two
 * with each knock, the side it swings to changing knock by knock, lifting a point off the wall. A thin
 * shadow under its bottom edge as it lifts. Under the Stage's dark, so it shows where the light falls.
 */
export const SignalShake = memo(function SignalShake({ signal, source, cacheKey, w, h }: {
  signal: StageSignal; source: SceneSource; cacheKey?: string; w: number; h: number;
}) {
  const { reducedMotion } = useTheme();
  const bx = signal.box.x * w, by = signal.box.y * h, bw = signal.box.w * w, bh = signal.box.h * h;
  const { pulse, beat } = signal;
  const swing = useAnimatedStyle(() => {
    const p = pulse.get();
    const side = beat.get() % 2 === 0 ? 1 : -1;
    return {
      transform: [
        { translateY: -bh / 2 }, { rotate: `${side * p * 2.4}deg` }, { translateY: bh / 2 },
        { translateY: -p * 1.6 },
      ],
    };
  });
  const shadow = useAnimatedStyle(() => ({ opacity: 0.5 * pulse.get() }));
  if (reducedMotion) return null;
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Animated.View style={[styles.shadow, { left: bx + 2, top: by + bh - 1, width: bw - 4 }, shadow]} />
      <Animated.View style={[{ position: "absolute", left: bx, top: by, width: bw, height: bh, overflow: "hidden" }, swing]}>
        <TreatedImage
          source={source}
          genre={null}
          cacheKey={cacheKey}
          cachePolicy={PHOTO_CACHE}
          contentFit="fill"
          accessible={false}
          style={{ position: "absolute", left: -bx, top: -by, width: w, height: h }}
        />
      </Animated.View>
    </View>
  );
});

const styles = StyleSheet.create({
  shadow: { position: "absolute", height: 3, borderRadius: 2, backgroundColor: "#000000" },
});
