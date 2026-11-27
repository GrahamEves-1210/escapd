// The close-up's thing answering a tool carried up to it from the tray: the UV
// light's violet pool on it, wherever the light is held; the fingerprint
// brush's sheen of powder on it, if it's smooth enough to take powder. And a
// tool tried on it that found nothing still does its thing there a moment (the
// bare surface in violet, a breath of powder), then fades. Drawn over the
// mechanism's band, touching nothing. (A key's cue is the keyhole's own glint,
// drawn by the lock: Near.tsx KeyholeGlint.)
import { useCallback, useContext, useEffect, useRef, type ComponentRef } from "react";
import { StyleSheet, View } from "react-native";
import Animated, {
  Easing, ReduceMotion, useAnimatedReaction, useAnimatedStyle, useSharedValue, withDelay, withSequence, withTiming,
} from "react-native-reanimated";
import { measureInWindow } from "@/render/PickupFlight";
import { HandContext, nearness } from "./Near";
import { TRIED_MS, Wash } from "./RoomAffordance";

const UV = "rgb(150,104,255)";
const POWDER = "rgb(226,222,214)";

/** Over a close-up's band (`w` x `h` points); `dustable`: its thing takes powder. */
export function CloseUpCue({ w, h, dustable }: { w: number; h: number; dustable: boolean }) {
  const hand = useContext(HandContext);
  const ref = useRef<ComponentRef<typeof View>>(null);
  const at = useSharedValue({ x: 0, y: 0 });
  const measure = useCallback(() => {
    measureInWindow(ref.current).then((r) => r && at.set({ x: r.x, y: r.y }));
  }, [at]);
  useEffect(() => {
    const t = [450, 1100].map((ms) => setTimeout(measure, ms));
    return () => t.forEach(clearTimeout);
  }, [measure]);
  const fit = hand?.fit, hx = hand?.x, hy = hand?.y, tried = hand?.tried, triedFit = hand?.triedFit;
  const R = 90;
  // The UV light's pool, where it's held over the band.
  const pool = useAnimatedStyle(() => {
    if (!fit || !hx || !hy || fit.get() !== "uv") return { opacity: 0 };
    const o = at.get();
    return { opacity: 0.5 * nearness(hx.get(), hy.get(), o.x, o.y, w, h, 60), transform: [{ translateX: hx.get() - o.x - R }, { translateY: hy.get() - o.y - R }] };
  });
  // The brush's sheen over the thing, the nearer the stronger.
  const sheen = useAnimatedStyle(() => {
    if (!dustable || !fit || !hx || !hy || fit.get() !== "brush") return { opacity: 0 };
    const o = at.get();
    return { opacity: 0.3 * nearness(hx.get(), hy.get(), o.x, o.y, w, h) };
  });
  // A tool tried here that found nothing: its light or powder on the bare thing a moment.
  const k = useSharedValue(0);
  const kind = useSharedValue("");
  useAnimatedReaction(() => tried?.get() ?? 0, (now, before) => {
    if (before === null || now === before) return;
    kind.set(triedFit?.get() ?? "");
    const t = (to: number, duration: number) => withTiming(to, { duration, easing: Easing.inOut(Easing.quad), reduceMotion: ReduceMotion.Never });
    k.set(withSequence(t(1, TRIED_MS.in), withDelay(TRIED_MS.hold, t(0, TRIED_MS.out))));
  });
  const uvTried = useAnimatedStyle(() => ({ opacity: kind.get() === "uv" ? 0.6 * k.get() : 0 }));
  const dustTried = useAnimatedStyle(() => ({ opacity: kind.get() === "brush" ? 0.45 * k.get() : 0 }));
  if (!hand) return null;
  return (
    <View ref={ref} collapsable={false} onLayout={measure} pointerEvents="none" style={[styles.band, { width: w, height: h }]} testID="v2-closeup-cue">
      <Animated.View style={[styles.at, { width: 2 * R, height: 2 * R }, pool]}>
        <Wash w={2 * R} h={2 * R} color={UV} inner={0.95} />
      </Animated.View>
      <Animated.View style={[StyleSheet.absoluteFill, sheen]}>
        <Wash w={w} h={h} color={POWDER} />
      </Animated.View>
      <Animated.View style={[StyleSheet.absoluteFill, uvTried]}>
        <Wash w={w} h={h} color={UV} />
      </Animated.View>
      <Animated.View style={[StyleSheet.absoluteFill, dustTried]}>
        <Wash w={w} h={h} color={POWDER} />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  band: { position: "absolute", left: 0, top: 0, overflow: "hidden" },
  at: { position: "absolute", left: 0, top: 0 },
});
