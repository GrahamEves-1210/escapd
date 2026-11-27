// The thing in hand, as the world feels it coming: what kind of thing it is
// (affordance/fit.ts) and where it is on screen, shared on the UI thread, so a
// keyhole on a close-up's drawer can catch a glint as a key is carried up to
// it, a padlock's shackle stir, without the drawer knowing anything about the
// tray. A part that a kind of held thing fits measures itself on screen and
// asks how near that thing is (0 far, 1 on it); it also leaves its place, so a
// key that won't turn can be put into that keyhole to jiggle there.
import { createContext, useCallback, useContext, useEffect, useRef, type ComponentRef, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { useAnimatedReaction, useAnimatedStyle, useDerivedValue, useSharedValue, type SharedValue } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import Svg, { Defs, Path, RadialGradient, Circle, Stop } from "react-native-svg";
import { measureInWindow } from "@/render/PickupFlight";
import { useGradId } from "../mechanisms/materials";
import { useTheme } from "@/theme/ThemeProvider";
import type { Fit } from "./fit";

/** The carried thing: its fit ("" while nothing is carried) and its centre (window points). */
export interface Hand {
  fit: SharedValue<string>;
  x: SharedValue<number>;
  y: SharedValue<number>;
  /** Where the parts that take each fit are on screen now (window points), the latest measured. */
  ports: Map<string, { x: number; y: number }>;
  /** Bumped when a tool was just tried on the close-up's thing and found nothing there (`triedFit`: which tool). */
  tried: SharedValue<number>;
  triedFit: SharedValue<string>;
}

export const HandContext = createContext<Hand | null>(null);

/** How far off (points) a carried thing starts to be felt. */
export const REACH = 120;

/** 0..1: how near a point is to a box (1 inside it), eased, over `reach` points. */
export function nearness(x: number, y: number, bx: number, by: number, bw: number, bh: number, reach = REACH): number {
  "worklet";
  const dx = Math.max(bx - x, 0, x - (bx + bw));
  const dy = Math.max(by - y, 0, y - (by + bh));
  const d = Math.hypot(dx, dy);
  const p = Math.max(0, Math.min(1, 1 - d / reach));
  return p * p * (3 - 2 * p);
}

/**
 * A part a kind of held thing fits (a keyhole: "key"): put `ref` and `onLayout` on its view. `near` is how near
 * a carried thing of that kind is (0 while anything else, or nothing, is carried).
 */
export function useFitNear(fit: Fit) {
  const hand = useContext(HandContext);
  const ref = useRef<ComponentRef<typeof View>>(null);
  const box = useSharedValue({ x: -1e4, y: -1e4, w: 0, h: 0 });
  const measure = useCallback(() => {
    measureInWindow(ref.current).then((r) => {
      if (!r) return;
      box.set({ x: r.x, y: r.y, w: r.width, h: r.height });
      hand?.ports.set(fit, { x: r.x + r.width / 2, y: r.y + r.height / 2 });
    });
  }, [box, hand, fit]);
  // Measured again once the close-up's table has grown into place (a measure mid-growth is off).
  useEffect(() => {
    const t = [450, 1100].map((ms) => setTimeout(measure, ms));
    return () => {
      t.forEach(clearTimeout);
      hand?.ports.delete(fit);
    };
  }, [measure, hand, fit]);
  const fx = hand?.fit, hx = hand?.x, hy = hand?.y;
  const near = useDerivedValue(() => {
    if (!fx || !hx || !hy || fx.get() !== fit) return 0;
    const b = box.get();
    return nearness(hx.get(), hy.get(), b.x, b.y, b.w, b.h);
  });
  return { ref, onLayout: measure, near };
}

/**
 * A glint of light caught in a keyhole's brass as a key comes near: a small four-point star, warm white, its
 * glow round it, swelling as the key gets closer. Centred in its parent; nothing when no key is carried.
 */
export function KeyholeGlint({ size = 26 }: { size?: number }) {
  const { ref, onLayout, near } = useFitNear("key");
  return (
    <View ref={ref} onLayout={onLayout} collapsable={false} pointerEvents="none" style={styles.fill} testID="v2-fit-keyhole">
      <KeyholeStar near={near} size={size} />
    </View>
  );
}

/** The glint itself, for a keyhole measured by its own part (useFitNear): its brightness is `near`. */
export function KeyholeStar({ near, size = 26 }: { near: SharedValue<number>; size?: number }) {
  const { reducedMotion } = useTheme();
  const style = useAnimatedStyle(() => {
    const n = near.get();
    return { opacity: n, transform: [{ scale: reducedMotion ? 1 : 0.55 + 0.45 * n }, { rotate: reducedMotion ? "0deg" : `${n * 24}deg` }] };
  });
  return (
    <Animated.View pointerEvents="none" style={[{ width: size, height: size }, style]}>
      <Star size={size} core="#FFF6DE" glow="#FFD98F" />
    </Animated.View>
  );
}

/** The stir of a part as a key nears it (a padlock's shackle lifting in its body a hair): a transform for it. Still under reduced motion. */
export function useStir(near: SharedValue<number>, lift = 2.5) {
  const { reducedMotion } = useTheme();
  return useAnimatedStyle(() => (reducedMotion ? {} : { transform: [{ translateY: -lift * near.get() }] }));
}

/** A four-point star with a soft glow behind it (light on brass or glass). */
export function Star({ size, core, glow }: { size: number; core: string; glow: string }) {
  const g = useGradId()("star");
  const r = size / 2, k = r * 0.16;
  const d = `M${r} 0Q${r + k} ${r - k} ${size} ${r}Q${r + k} ${r + k} ${r} ${size}Q${r - k} ${r + k} 0 ${r}Q${r - k} ${r - k} ${r} 0Z`;
  return (
    <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
      <Defs>
        <RadialGradient id={g.id} cx="50%" cy="50%" r="50%">
          <Stop offset="0" stopColor={glow} stopOpacity={0.85} />
          <Stop offset="1" stopColor={glow} stopOpacity={0} />
        </RadialGradient>
      </Defs>
      <Circle cx={r} cy={r} r={r * 0.62} fill={g.url} />
      <Path d={d} fill={core} />
    </Svg>
  );
}

const styles = StyleSheet.create({
  fill: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center" },
  corner: { position: "absolute" },
});

/** Two held things that go together by hand (fit.ts pairs, on the UI thread). */
export function pairsW(a: string, b: string): boolean {
  "worklet";
  const one = (x: string, y: string) => ((x === "pencil" || x === "lens") && y === "paper") || (x === "piece" && y === "piece");
  return one(a, b) || one(b, a);
}

/**
 * A held item in the tray reaching for what's carried when the two go together by hand (a pencil or a lens
 * carried up to paper, a torn piece to a piece): it lifts a little in its well and catches a glint, more as
 * the carried thing comes nearer. Never for its own self, never for anything else.
 */
export function PairReach({ fit, id, carried, size, children }: {
  fit: Fit; id: string; carried: SharedValue<string>; size: number; children: ReactNode;
}) {
  const hand = useContext(HandContext);
  const { reducedMotion } = useTheme();
  const ref = useRef<ComponentRef<typeof View>>(null);
  const box = useSharedValue({ x: -1e4, y: -1e4, w: 0, h: 0 });
  const measure = useCallback(() => {
    measureInWindow(ref.current).then((r) => r && box.set({ x: r.x, y: r.y, w: r.width, h: r.height }));
  }, [box]);
  // Measured as each carry starts (the tray lays its slots out again as things come and go).
  const fx = hand?.fit, hx = hand?.x, hy = hand?.y;
  useAnimatedReaction(() => fx?.get() ?? "", (now, before) => {
    if (now && now !== before) scheduleOnRN(measure);
  });
  const near = useDerivedValue(() => {
    if (!fx || !hx || !hy || carried.get() === id || !pairsW(fx.get(), fit)) return 0;
    const b = box.get();
    return nearness(hx.get(), hy.get(), b.x, b.y, b.w, b.h, 90);
  });
  const lift = useAnimatedStyle(() => (reducedMotion ? {} : { transform: [{ translateY: -4 * near.get() }] }));
  const glint = useAnimatedStyle(() => ({ opacity: near.get() }));
  const s = Math.round(size * 0.42);
  return (
    <View ref={ref} collapsable={false} onLayout={measure}>
      <Animated.View style={lift}>{children}</Animated.View>
      <Animated.View pointerEvents="none" style={[styles.corner, { width: s, height: s, top: -s * 0.2, right: -s * 0.2 }, glint]} testID={`v2-pair-${id}`}>
        <Star size={s} core="#FFF6DE" glow="#FFD98F" />
      </Animated.View>
    </View>
  );
}
