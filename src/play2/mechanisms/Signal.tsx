// Signal: something in the room that, set going, pulses a code to be counted (shared core puzzles/signal.ts,
// play2/signal/useSignal.ts). Up close it is set going by hand; the pulses are then felt (useSignal's haptics)
// and seen here in step with the room's photo above, where the real thing flickers, flares or knocks.
//
//   lamp    the table lamp and its pull chain (Light.tsx): pulled on, the lit lamp flickers with the room's.
//   candle  a cream wax candle in a brass chamberstick, unlit, and a box of matches on the table by it. Drag
//           the match off the box (it strikes as it leaves the striker) to the wick: the candle takes. Its
//           flame then burns low and steady and flares with each pulse, its light swelling on the table.
//   frame   the player's own picture (its crop of her photo) in a gilt frame, hung crooked from a brass nail
//           on papered wall. Push it level: it settles, and a moment later starts knocking against the wall,
//           swinging a degree on its nail with each knock, a pinch of dust dropping from its bottom edge.
//           Reduced motion: no swing; each knock shows as a pale catch along its top edge and the dust.
//
// A screen reader gets one button (light it, straighten it) and, once it is going, the counts in the label.
import { memo, useCallback, useEffect, useMemo } from "react";
import { StyleSheet, View } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, {
  Easing, ReduceMotion, interpolate, useAnimatedStyle, useDerivedValue, useSharedValue, withRepeat, withSequence, withTiming,
} from "react-native-reanimated";
import Svg, { Defs, Ellipse, G, LinearGradient, Path, RadialGradient, Rect, Stop } from "react-native-svg";
import { scheduleOnRN } from "react-native-worklets";
import { TreatedImage } from "@/components/noir";
import { useFeedback } from "@/game/feedback";
import { useModeTheme } from "@/game/mode";
import { useTheme } from "@/theme/ThemeProvider";
import { mix } from "@/theme/payoff";
import { cropOf, useShown } from "../shown";
import { signalLabel, useSignalPulse } from "../signal/useSignal";
import { PHOTO_CACHE, knownAspect } from "../transitions/Preload";
import { STAGE, Stage, activatable, clamp, settle } from "./kit";
import { Light } from "./Light";
import { BRASS, Boards, Fade, SoftShadow, inkRect, useGradId, useMaterials, type Materials } from "./materials";
import { ART, Sprite } from "./sprites";
import type { MechanismProps } from "./types";

export function Signal(props: MechanismProps) {
  if (props.target.variant === "candle") return <Candle {...props} />;
  if (props.target.variant === "frame") return <KnockFrame {...props} />;
  // A lamp is the table lamp, its light following the room's (Light.tsx reads the pulse).
  return <Light {...props} />;
}

// ---------------------------------------------------------------------------
// The candle
// ---------------------------------------------------------------------------
const WAX = { light: "#F4EBD6", mid: "#E2D3B2", deep: "#B8A57E" } as const;
const CANDLE = { w: 26, h: 86 };
/** The chamberstick's saucer, and where the candle stands in the stage. */
const SAUCER = { w: 104, h: 22 };
const TABLE_H = 44;
const BASE_Y = STAGE - TABLE_H + 14;
/** The match: its length, and how near the wick its head must come (points). */
const MATCH_L = 52;
const CATCH_R = 24;
/** The chamberstick's picture: its height, where its top sits so the saucer stands on the table, and the wick's tip. */
const STICK_H = CANDLE.h + SAUCER.h + 20;
const STICK_TOP = BASE_Y - (STICK_H - SAUCER.h / 2 - 2);
const WICK_Y = STICK_TOP + STICK_H - CANDLE.h - SAUCER.h - 7;

function Candle({ target, state, onSet, busy, width }: MechanismProps) {
  const mat = useMaterials();
  const theme = useModeTheme();
  const { reducedMotion } = useTheme();
  const feedback = useFeedback();
  const lit = state.lit === true;
  const signal = useSignalPulse(target.id);
  const w = Math.min(width, 300);
  const cx = w / 2 + 26;
  const wick = { x: cx, y: WICK_Y };
  // The matchbox, on the table to the left; the match lies on it, head to the right.
  const box = { x: cx - 128, y: STAGE - TABLE_H - 4, w: 62, h: 30 };
  const rest = { x: box.x + 6, y: box.y + 6 };

  const light = useCallback(() => {
    if (busy || lit) return;
    feedback.press();
    onSet("lit", true);
  }, [busy, lit, feedback, onSet]);
  const strike = useCallback(() => feedback.tick(), [feedback]);

  // The match in the hand: where it is (offset from rest), and whether it's struck.
  const dx = useSharedValue(0);
  const dy = useSharedValue(0);
  const struck = useSharedValue(0);
  const pan = usePanGesture({
    enabled: !lit && !busy,
    maxPointers: 1,
    minDistance: 2,
    onUpdate: (e) => {
      "worklet";
      dx.set(e.translationX);
      dy.set(e.translationY);
      // Struck as it leaves the box's striker.
      if (struck.get() === 0 && Math.hypot(e.translationX, e.translationY) > 14) {
        struck.set(withTiming(1, { duration: 120, reduceMotion: ReduceMotion.Never }));
        scheduleOnRN(strike);
      }
      const hx = rest.x + MATCH_L + e.translationX, hy = rest.y + e.translationY;
      if (struck.get() > 0 && Math.hypot(hx - wick.x, hy - wick.y) < CATCH_R) scheduleOnRN(light);
    },
    onDeactivate: () => {
      "worklet";
      dx.set(withTiming(0, { duration: 260, easing: Easing.out(Easing.cubic) }));
      dy.set(withTiming(0, { duration: 260, easing: Easing.out(Easing.cubic) }));
      struck.set(withTiming(0, { duration: 200 }));
    },
  });
  useEffect(() => {
    if (lit) {
      dx.set(0);
      dy.set(0);
      struck.set(0);
    }
  }, [lit, dx, dy, struck]);
  const matchStyle = useAnimatedStyle(() => ({ transform: [{ translateX: dx.get() }, { translateY: dy.get() }, { rotate: `${interpolate(dy.get(), [-120, 0], [-14, 0], "clamp")}deg` }] }));
  const matchFlame = useAnimatedStyle(() => ({ opacity: struck.get() }));

  // The flame's own life (a slow breathing), and the signal's flare over it.
  const breath = useSharedValue(0);
  useEffect(() => {
    if (!lit || reducedMotion) {
      breath.set(0);
      return;
    }
    breath.set(withRepeat(withSequence(withTiming(1, { duration: 900, easing: Easing.inOut(Easing.sin) }), withTiming(0, { duration: 1100, easing: Easing.inOut(Easing.sin) })), -1, false));
  }, [lit, reducedMotion, breath]);
  const pulse = signal?.pulse;
  const flare = useDerivedValue(() => (pulse ? pulse.get() : 0));
  const flameStyle = useAnimatedStyle(() => {
    const f = flare.get();
    const s = 0.72 + 0.06 * breath.get() + 0.62 * f;
    return { opacity: lit ? 1 : 0, transform: [{ translateY: FLAME.h / 2 }, { scaleY: s }, { scaleX: 0.9 + 0.25 * f }, { translateY: -FLAME.h / 2 }] };
  });
  const glowStyle = useAnimatedStyle(() => ({ opacity: lit ? 0.38 + 0.62 * flare.get() : 0 }));

  const label = lit && signal?.digits ? signalLabel(target.label, "candle", signal.digits) : lit ? `${target.label}, lit` : `Light the ${target.label}`;
  return (
    <Stage width={width}>
      <View style={{ width: w, height: STAGE }}>
        <View style={[styles.table, { width: w }]} pointerEvents="none">
          <Boards w={w} h={TABLE_H} seed={211} tone={mat.floor} board={TABLE_H} fade={0.3} />
        </View>
        {/* Its light on the table and the dark round it. */}
        <Animated.View pointerEvents="none" style={[styles.glow, { left: wick.x - 120, top: wick.y - 100 }, glowStyle]}>
          <SoftShadow w={240} h={200} color="#FFB868" strength={0.55} />
        </Animated.View>
        <Animated.View pointerEvents="none" style={[styles.pool, { left: cx - 110 }, glowStyle]}>
          <SoftShadow w={220} h={40} color="#FFC37E" strength={0.7} />
        </Animated.View>
        <View
          {...activatable(label, lit ? "" : "Strikes a match and lights it", light, busy || lit)}
          testID="mech-candle"
          style={[styles.candle, { left: cx - SAUCER.w / 2, top: STICK_TOP }]}
        >
          <Chamberstick mat={mat} />
        </View>
        <Animated.View pointerEvents="none" style={[styles.flame, { left: wick.x - FLAME.w / 2, top: wick.y - FLAME.h + 3 }, flameStyle]}>
          <Flame />
        </Animated.View>
        {/* The matchbox and its match (gone once the candle has taken). */}
        <View pointerEvents="none" style={[styles.box, { left: box.x, top: box.y }]}>
          <Matchbox w={box.w} h={box.h} label={mix(theme.accent, "#14101A", 0.45)} />
        </View>
        {lit ? null : (
          <GestureDetector gesture={pan}>
            <Animated.View testID="mech-match" style={[styles.match, { left: rest.x - 8, top: rest.y - 14 }, matchStyle]}>
              <Match />
              <Animated.View pointerEvents="none" style={[styles.matchFlame, matchFlame]}><Flame small /></Animated.View>
            </Animated.View>
          </GestureDetector>
        )}
      </View>
    </Stage>
  );
}

const FLAME = { w: 18, h: 40 };

const Flame = memo(function Flame({ small = false }: { small?: boolean }) {
  const g = useGradId();
  const [body, core] = [g("fb"), g("fc")];
  const s = small ? 0.45 : 1;
  const fw = FLAME.w * s, fh = FLAME.h * s;
  return (
    <Svg width={fw} height={fh} viewBox={`0 0 ${FLAME.w} ${FLAME.h}`}>
      <Defs>
        <RadialGradient id={body.id} cx="50%" cy="72%" rx="55%" ry="70%">
          <Stop offset="0" stopColor="#FFF8E2" />
          <Stop offset="0.35" stopColor="#FFE39A" />
          <Stop offset="0.75" stopColor="#FF9F3D" stopOpacity={0.92} />
          <Stop offset="1" stopColor="#E0611E" stopOpacity={0} />
        </RadialGradient>
        <LinearGradient id={core.id} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#FFFFFF" stopOpacity={0.9} />
          <Stop offset="1" stopColor="#6F8FD8" stopOpacity={0.75} />
        </LinearGradient>
      </Defs>
      <Path d="M9 1 C11.5 9 17 16 17 26 C17 33.5 13.5 38.5 9 38.5 C4.5 38.5 1 33.5 1 26 C1 16 6.5 9 9 1 Z" fill={body.url} />
      <Path d="M9 18 C10.2 23 11.6 26.5 11.6 30.5 C11.6 34 10.4 36.5 9 36.5 C7.6 36.5 6.4 34 6.4 30.5 C6.4 26.5 7.8 23 9 18 Z" fill={core.url} />
    </Svg>
  );
});

/** The candle in its brass chamberstick: the saucer, the cup, a ring handle, the wax with a run or two, the wick. */
const Chamberstick = memo(function Chamberstick({ mat }: { mat: Materials }) {
  const g = useGradId();
  const [brass, rim, wax, top] = [g("br"), g("rm"), g("wx"), g("tp")];
  const W = SAUCER.w, cw = CANDLE.w, ch = CANDLE.h;
  const H = STICK_H;
  const x0 = (W - cw) / 2;
  const sy = H - SAUCER.h / 2 - 2;
  return (
    <Svg width={W + 26} height={H}>
      <Defs>
        <LinearGradient id={brass.id} x1="0" y1="0" x2="1" y2="0">
          <Stop offset="0" stopColor={BRASS.deep} />
          <Stop offset="0.3" stopColor={BRASS.light} />
          <Stop offset="0.55" stopColor={BRASS.mid} />
          <Stop offset="1" stopColor={BRASS.deep} />
        </LinearGradient>
        <LinearGradient id={rim.id} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={BRASS.sheen} />
          <Stop offset="1" stopColor={BRASS.shade} />
        </LinearGradient>
        <LinearGradient id={wax.id} x1="0" y1="0" x2="1" y2="0">
          <Stop offset="0" stopColor={WAX.deep} />
          <Stop offset="0.35" stopColor={WAX.light} />
          <Stop offset="0.7" stopColor={WAX.mid} />
          <Stop offset="1" stopColor={mix(WAX.deep, mat.shadow, 0.3)} />
        </LinearGradient>
        <LinearGradient id={top.id} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={WAX.mid} />
          <Stop offset="1" stopColor={WAX.light} />
        </LinearGradient>
      </Defs>
      {/* Its shadow on the table. */}
      <Ellipse cx={W / 2 + 4} cy={sy + 6} rx={W / 2 + 4} ry={SAUCER.h / 2 - 2} fill={mat.shadow} fillOpacity={0.55} />
      {/* The ring handle, out to the right. */}
      <Path d={`M${W - 10} ${sy - 2} C${W + 18} ${sy - 4} ${W + 22} ${sy + 12} ${W - 4} ${sy + 8}`} stroke={BRASS.shade} strokeWidth={5} fill="none" strokeLinecap="round" />
      <Path d={`M${W - 10} ${sy - 3} C${W + 16} ${sy - 5} ${W + 19} ${sy + 9} ${W - 5} ${sy + 6}`} stroke={BRASS.light} strokeWidth={1.4} fill="none" strokeOpacity={0.7} strokeLinecap="round" />
      {/* The saucer. */}
      <Ellipse cx={W / 2} cy={sy + 3} rx={W / 2} ry={SAUCER.h / 2} fill={brass.url} />
      <Ellipse cx={W / 2} cy={sy} rx={W / 2 - 3} ry={SAUCER.h / 2 - 3} fill={rim.url} />
      <Ellipse cx={W / 2} cy={sy} rx={W / 2 - 9} ry={SAUCER.h / 2 - 6} fill={BRASS.shade} fillOpacity={0.55} />
      {/* The cup the candle stands in. */}
      <Rect x={x0 - 6} y={sy - 16} width={cw + 12} height={16} rx={3} fill={brass.url} />
      <Ellipse cx={W / 2} cy={sy - 16} rx={cw / 2 + 6} ry={3.5} fill={BRASS.light} />
      {/* The wax: a column with a soft melted top, a run down one side, the wick. */}
      <Path d={`M${x0} ${sy - 16} V${H - ch - SAUCER.h - 2 + 6} Q${x0} ${H - ch - SAUCER.h - 2} ${x0 + 5} ${H - ch - SAUCER.h - 2} H${x0 + cw - 5} Q${x0 + cw} ${H - ch - SAUCER.h - 2} ${x0 + cw} ${H - ch - SAUCER.h - 2 + 6} V${sy - 16} Z`} fill={wax.url} />
      <Ellipse cx={W / 2} cy={H - ch - SAUCER.h + 1} rx={cw / 2 - 2} ry={2.6} fill={top.url} />
      <Path d={`M${x0 + cw - 4} ${H - ch - SAUCER.h + 2} q2 8 0.5 16 q-1 4 1 7`} stroke={WAX.light} strokeWidth={3.2} strokeLinecap="round" fill="none" />
      <Path d={`M${x0 + 3} ${H - ch - SAUCER.h + 4} q-1 6 0 10`} stroke={WAX.light} strokeWidth={2.4} strokeLinecap="round" fill="none" strokeOpacity={0.85} />
      <Path d={`M${W / 2} ${H - ch - SAUCER.h} q0.6 -4 -0.4 -7`} stroke="#211812" strokeWidth={1.8} strokeLinecap="round" fill="none" />
    </Svg>
  );
});

/** A box of matches lying on the table: a tray in a sleeve, a label in the mode's colour, a striker down its side. */
const Matchbox = memo(function Matchbox({ w, h, label }: { w: number; h: number; label: string }) {
  const g = useGradId()("mb");
  const d = useMemo(() => inkRect(1, 1, w - 2, h - 2, 2.5, 331, 0.5), [w, h]);
  return (
    <Svg width={w} height={h + 4}>
      <Defs>
        <LinearGradient id={g.id} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={mix(label, "#FFFFFF", 0.12)} />
          <Stop offset="1" stopColor={mix(label, "#000000", 0.35)} />
        </LinearGradient>
      </Defs>
      <Rect x={3} y={4} width={w - 2} height={h - 2} rx={3} fill="#000000" fillOpacity={0.35} />
      <Path d={d} fill={g.url} stroke="#1A100C" strokeWidth={1} />
      {/* The striker, down its far edge. */}
      <Rect x={2} y={h - 7} width={w - 4} height={5} rx={1.5} fill="#5A3324" />
      <Path d={`M4 ${h - 5}H${w - 4}`} stroke="#2E1A12" strokeWidth={1.2} strokeDasharray="1 1.6" />
      {/* A printed panel and a keyline, no words. */}
      <Rect x={9} y={5} width={w - 18} height={h - 15} rx={2} fill="none" stroke="#F1E2C0" strokeOpacity={0.55} strokeWidth={0.9} />
      <Path d={`M${w / 2 - 6} ${(h - 10) / 2 + 1} l6 -5 l6 5 l-6 5 z`} fill="#F1E2C0" fillOpacity={0.6} />
    </Svg>
  );
});

const Match = memo(function Match() {
  return (
    <Svg width={MATCH_L + 12} height={16}>
      <Rect x={8} y={7} width={MATCH_L - 4} height={3} rx={1.2} fill="#D8B98A" />
      <Rect x={8} y={7} width={MATCH_L - 4} height={1} fill="#F0DDB8" fillOpacity={0.8} />
      <Ellipse cx={MATCH_L + 5} cy={8.5} rx={4.4} ry={3.4} fill="#7A231C" />
      <Ellipse cx={MATCH_L + 4} cy={7.4} rx={1.8} ry={1.1} fill="#C2564A" fillOpacity={0.8} />
    </Svg>
  );
});

// ---------------------------------------------------------------------------
// The frame that knocks
// ---------------------------------------------------------------------------
const GILT = { w: 192, h: 144, x: 6, y: 20 };
const MOULD = 13;
const CROOKED = -9;
const NAIL_Y = 14;
const WIRE = 16;

function KnockFrame({ target, state, onSet, busy, width }: MechanismProps) {
  const mat = useMaterials();
  const theme = useModeTheme();
  const { reducedMotion } = useTheme();
  const feedback = useFeedback();
  const shown = useShown();
  const straight = state.straight === true;
  const signal = useSignalPulse(target.id);
  const crop = cropOf(shown, target.id);

  // The frame's size: its picture's own shape, about 180 across, never taller than the stage allows.
  const aspect = (() => {
    const a = crop ? knownAspect(crop.source, crop.cacheKey) : null;
    const r = crop ? (crop.box.w * (a ?? 0.5625)) / Math.max(0.01, crop.box.h) : 1.4;
    return clamp(r, 0.7, 1.8);
  })();
  const fh = Math.min(STAGE - NAIL_Y - WIRE - 26, 140);
  const fw = Math.min(Math.round(fh * aspect), Math.min(width - 60, 220));
  const fhFit = Math.round(Math.min(fh, fw / aspect));
  const left = (width - fw) / 2;
  const pivot = fhFit / 2 + WIRE;

  const settleNow = useCallback(() => {
    if (busy || straight) return;
    feedback.thud();
    onSet("straight", true);
  }, [busy, straight, feedback, onSet]);
  const nudge = useCallback(() => feedback.tick(), [feedback]);

  // How crooked it hangs (degrees): pushed level by a drag either way; let go short of level, it swings back.
  const angle = useSharedValue(straight ? 0 : CROOKED);
  useEffect(() => {
    angle.set(withTiming(straight ? 0 : CROOKED, settle(reducedMotion, 260)));
  }, [straight, reducedMotion, angle]);
  const enabled = useSharedValue(!straight && !busy);
  useEffect(() => enabled.set(!straight && !busy), [straight, busy, enabled]);
  const pan = usePanGesture({
    enabled,
    maxPointers: 1,
    minDistance: 4,
    onUpdate: (e) => {
      "worklet";
      const a = clamp(CROOKED + e.translationX * 0.12, CROOKED, 4);
      if (Math.abs(a) < 1.2 && Math.abs(angle.get()) >= 1.2) scheduleOnRN(nudge);
      angle.set(a);
    },

    onDeactivate: () => {
      "worklet";
      if (Math.abs(angle.get()) < 1.6) {
        angle.set(withTiming(0, { duration: 140, reduceMotion: ReduceMotion.Never }));
        scheduleOnRN(settleNow);
      } else angle.set(withTiming(CROOKED, { duration: 380, easing: Easing.out(Easing.back(1.4)), reduceMotion: ReduceMotion.Never }));
    },
  });

  // Each knock: a swing to one side and back, lifting it a point off the wall (never under reduced motion).
  const pulse = signal?.pulse, beat = signal?.beat, sinceSv = signal?.since;
  const knock = useDerivedValue(() => (pulse ? pulse.get() : 0));
  const side = useDerivedValue(() => (beat && beat.get() % 2 === 1 ? -1 : 1));
  const frameStyle = useAnimatedStyle(() => {
    const k = reducedMotion ? 0 : knock.get();
    return { transform: [{ translateY: -pivot }, { rotate: `${angle.get() + side.get() * k * 2.4}deg` }, { translateY: pivot }, { translateY: -k * 2 }] };
  });
  const catchStyle = useAnimatedStyle(() => ({ opacity: (reducedMotion ? 0.9 : 0.7) * knock.get() }));
  // Reduced motion: no swing; the picture catches the light as it lifts, each knock.
  const washStyle = useAnimatedStyle(() => ({ opacity: reducedMotion ? 0.2 * knock.get() : 0 }));
  const since = useDerivedValue(() => (sinceSv ? sinceSv.get() : -1));

  const iw = fw - 2 * MOULD, ih = fhFit - 2 * MOULD;
  const label = straight && signal?.digits ? signalLabel(target.label, "frame", signal.digits) : straight ? `${target.label}, hanging straight` : `${target.label}, hanging crooked`;
  return (
    <Stage width={width}>
      <View style={{ height: STAGE, alignSelf: "stretch" }}>
        <View style={StyleSheet.absoluteFill} pointerEvents="none">
          <Paper w={width} h={STAGE} mat={mat} />
        </View>
        <GestureDetector gesture={pan}>
          <Animated.View
            {...activatable(label, straight ? "" : "Sets it straight", settleNow, busy || straight)}
            testID="mech-knock-frame"
            style={[styles.frame, { left, top: NAIL_Y + WIRE, width: fw, height: fhFit }, frameStyle]}
          >
            {/* Her own picture, as it hangs in her photo. */}
            {/* (Never a target itself: on the web an image would start a drag of its own and cancel the push.) */}
            <View pointerEvents="none" style={[styles.canvas, { left: MOULD, top: MOULD, width: iw, height: ih, backgroundColor: mix(mat.felt.deep, "#000000", 0.4) }]}>
              {crop ? (
                <TreatedImage
                  source={crop.source}
                  genre={null}
                  cacheKey={crop.cacheKey}
                  cachePolicy={PHOTO_CACHE}
                  contentFit="fill"
                  accessible={false}
                  style={{ position: "absolute", left: -crop.box.x * (iw / crop.box.w), top: -crop.box.y * (ih / crop.box.h), width: iw / crop.box.w, height: ih / crop.box.h }}
                />
              ) : null}
            </View>
            <Sprite source={ART.frameGilt} w={GILT.w * (fw / 180)} h={GILT.h * (fhFit / 116)} style={{ position: "absolute", left: -GILT.x * (fw / 180), top: -GILT.y * (fhFit / 116) }} />
            <Animated.View pointerEvents="none" style={[styles.wash, washStyle]} />
            {/* The pale catch along its top edge as it lifts off the wall. */}
            <Animated.View pointerEvents="none" style={[styles.catch, { width: fw - 12, backgroundColor: mix(theme.ink, "#FFFFFF", 0.4) }, catchStyle]} />
          </Animated.View>
        </GestureDetector>
        <View style={[styles.nail, { left: width / 2 - 7 }]} pointerEvents="none"><Sprite source={ART.frameNail} w={14} h={14} /></View>
        {/* The dust that drops from its bottom edge at each knock. */}
        {[0.2, 0.35, 0.52, 0.66, 0.8].map((at, i) => (
          <Mote key={i} x={left + fw * at} y={NAIL_Y + WIRE + fhFit} since={since} lag={i * 37} drift={(i % 2 ? 1 : -1) * (2 + i)} still={reducedMotion} />
        ))}
      </View>
    </Stage>
  );
}

function Mote({ x, y, since, lag, drift, still }: { x: number; y: number; since: { get: () => number }; lag: number; drift: number; still: boolean }) {
  const style = useAnimatedStyle(() => {
    const t = since.get() - lag;
    const k = t < 0 ? -1 : Math.min(1, t / 700);
    const p = Math.max(0, k);
    return { opacity: k < 0 ? 0 : 0.75 * (1 - k), transform: [{ translateX: still ? 0 : drift * p }, { translateY: 4 + (still ? 3 : 26) * p * p }] };
  });
  return <Animated.View pointerEvents="none" style={[styles.mote, { left: x - 1.2, top: y }, style]} />;
}

/** The wall it hangs on: the room's paper, a faint stripe, lost in the dark at its edges. */
const Paper = memo(function Paper({ w, h, mat }: { w: number; h: number; mat: Materials }) {
  const stripes = useMemo(() => {
    let d = "";
    for (let x = 14; x < w; x += 30) d += `M${x} 0V${h}`;
    return d;
  }, [w, h]);
  return (
    <Svg width={w} height={h}>
      <Fade w={w} h={h} side={0.22} top={0.12} bottom={0.16}>
        <Rect width={w} height={h} fill={mat.wall.base} />
        <G>
          <Path d={stripes} stroke={mat.wall.pattern} strokeWidth={5} strokeOpacity={0.55} />
        </G>
      </Fade>
    </Svg>
  );
});

const styles = StyleSheet.create({
  table: { position: "absolute", left: 0, bottom: 0, height: TABLE_H, overflow: "hidden" },
  glow: { position: "absolute", width: 240, height: 200 },
  pool: { position: "absolute", bottom: 6, width: 220, height: 40 },
  candle: { position: "absolute" },
  flame: { position: "absolute", width: FLAME.w, height: FLAME.h },
  box: { position: "absolute" },
  match: { position: "absolute", padding: 8 },
  matchFlame: { position: "absolute", left: MATCH_L + 8 + 5 - FLAME.w * 0.45 / 2, top: 8 + 8.5 - FLAME.h * 0.45 + 2 },
  frame: { position: "absolute" },
  canvas: { position: "absolute", overflow: "hidden" },
  catch: { position: "absolute", left: 6, top: 2, height: 2, borderRadius: 1 },
  wash: { position: "absolute", left: MOULD, top: MOULD, right: MOULD, bottom: MOULD, backgroundColor: "#F0E8D6" },
  nail: { position: "absolute", top: NAIL_Y - 7 },
  mote: { position: "absolute", width: 2.4, height: 2.4, borderRadius: 1.2, backgroundColor: "#E6DAC2" },
});
