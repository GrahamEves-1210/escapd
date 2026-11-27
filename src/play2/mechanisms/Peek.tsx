// Peek: something wedged where you'd only see it by looking along (the core's puzzles/peek.ts): in the gap
// behind a picture hanging off its nail, behind the books on a shelf, under a sofa or a bed, down the side
// of a cabinet against the wall. The thing is the player's own, cut out of her photo (a hung picture: its
// print, a rectangle like the picture is), standing in front of the wall or the floor behind it.
//
// Tilting the phone looks along the gap (the home's tilt, parallax/useTilt: DeviceMotion's gravity against
// a rest pose that drifts, so however she holds it is level): the near thing slides one way and what is
// behind it the other, and from the right side the band of wall, floor or shelf it hid opens up, dark in
// its depth, with the thing's own side or underside showing along its edge. What is wedged there lies in
// that band from the first moment (InspectView lays the room's `holds` in it), so it is only seen from the
// right side. A glint at the gap's edge, the light catching it, rides with the least tilt: the lure, with
// no words. A drag on the thing looks the same way (the web, a phone with no motion, or anyone who'd
// rather push the picture aside), and a tap gives a small look that way and back.
//
// Looked into far enough (SEEN_AT), it has been seen: onSet("seen", true), and the view settles open (she
// is holding it aside now), so what is there can be taken: a tap on it, or dragged out of the gap.
// Reduced motion: a shorter slide, no swing, no twinkle; still opens far enough to see and take it. A
// screen reader: the thing is one button, "Look behind the frame".
import { memo, useCallback, useEffect, useMemo, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { GestureDetector, useCompetingGestures, usePanGesture, useTapGesture } from "react-native-gesture-handler";
import Animated, {
  Easing, ReduceMotion, useAnimatedReaction, useAnimatedStyle, useDerivedValue, useSharedValue, withDelay, withRepeat, withSequence, withSpring, withTiming,
} from "react-native-reanimated";
import Svg, { Defs, LinearGradient, Path, RadialGradient, Rect, Stop } from "react-native-svg";
import { scheduleOnRN } from "react-native-worklets";
import { Image } from "expo-image";
import { TreatedImage } from "@/components/noir";
import { peekFrom, peekWhere, type PeekFrom, type Rect as BoxRect } from "@/engine/v2";
import { useFeedback } from "@/game/feedback";
import { useModeTheme } from "@/game/mode";
import { useTilt } from "@/screens/hub/parallax/useTilt";
import { mix } from "@/theme/payoff";
import { useTheme } from "@/theme/ThemeProvider";
import { useBaked } from "../cutout";
import { cropOf, useShown } from "../shown";
import { PHOTO_CACHE, knownAspect } from "../transitions/Preload";
import { STAGE, Stage, activatable, clamp, markTry, tryKey } from "./kit";
import { BRASS, Boards, Fade, hidden, rng, useGradId, useMaterials, type Materials } from "./materials";
import { ART, Sprite } from "./sprites";
import type { MechanismProps } from "./types";

type Variant = "frame" | "books" | "under" | "side";

/** How far it has to be looked into to count as seen (0..1 of the way). */
export const SEEN_AT = 0.6;
/** Where the view settles once it's seen (the floor under the tilt: she is holding it aside). */
const HELD = 0.94;
/** The slide at full tilt (points): the near thing, and what's behind it, along the gap's axis; across it, a little. */
// (A seat stays on the floor: the floor drops away more than it rises, as when you crouch to look under it.)
const ALONG: Record<Variant, { front: number; back: number }> = {
  frame: { front: 44, back: 16 }, side: { front: 44, back: 16 }, books: { front: 38, back: 20 }, under: { front: 22, back: 34 },
};
const ACROSS = { front: 8, back: 3 } as const;
/** Reduced motion: this much of the slide. */
const GENTLE = 0.72;
/** Looking from the wrong side: at most this far the other way (the gap only closes). */
const AWAY = -0.3;
/** A drag this long (points) looks all the way. */
const DRAG = 110;
/** What lies in the gap: InspectView's found things are this size. */
const SLOT = 56;
/** Pulled this far out of the gap, it's taken. */
const REACH = 34;
/** The thing's own side, underside or top showing along its edge as the gap opens (points, at full tilt). */
const FACE: Record<Variant, number> = { frame: 4, side: 16, under: 8, books: 10 };

const DIR: Record<PeekFrom, { axis: "x" | "y"; sign: 1 | -1 }> = {
  right: { axis: "x", sign: 1 }, left: { axis: "x", sign: -1 }, below: { axis: "y", sign: 1 }, above: { axis: "y", sign: -1 },
};

interface Box { x: number; y: number; w: number; h: number }

/** The thing's place on the stage (its own box, not the picture's margins), from its shape. */
function placeOf(variant: Variant, from: PeekFrom, aspect: number, width: number): Box {
  const away = from === "right" ? -1 : from === "left" ? 1 : 0;
  const fit = (maxW: number, maxH: number) => {
    const w = Math.min(maxW, maxH * aspect);
    return { w: Math.round(w), h: Math.round(w / aspect) };
  };
  switch (variant) {
    case "frame": {
      const s = fit(width - 2 * 78, 132);
      return { ...s, x: Math.round((width - s.w) / 2 + away * 22), y: Math.round(26 + (132 - s.h) / 2) };
    }
    case "side": {
      const s = fit(width - 156, 158);
      return { ...s, x: Math.round((width - s.w) / 2 + away * 30), y: STAGE - FLOOR - s.h + 4 };
    }
    case "under": {
      const s = fit(width - 70, 96);
      return { ...s, x: Math.round((width - s.w) / 2), y: STAGE - 64 - s.h };
    }
    case "books": {
      // Its top shelves, close: as wide as a shelf reads, the rest of it going on down out of view.
      const w = Math.round(Math.min(width - 130, 230, Math.max(150, 150 * aspect * 2.2)));
      return { w, h: Math.round(w / aspect), x: Math.round((width - w) / 2), y: 66 };
    }
  }
}
/** The skirting's height along the stage's foot (a cabinet stands on it). */
const FLOOR = 22;

/** Where what's wedged lies at rest (the slot's top left, stage points): just inside the edge, out of sight. */
function slotOf(variant: Variant, from: PeekFrom, t: Box): { x: number; y: number; turn: number } {
  const { axis, sign } = DIR[from];
  if (axis === "x") {
    const x = sign > 0 ? t.x + t.w - SLOT + 2 : t.x - 2;
    // Behind a picture, about two thirds down; down a cabinet's side, slid to the floor.
    const y = variant === "side" ? t.y + t.h - SLOT - 6 : t.y + t.h * 0.62 - SLOT / 2;
    return { x, y, turn: sign * (variant === "side" ? 9 : 6) };
  }
  const y = sign > 0 ? t.y + t.h - SLOT + 2 : t.y - 2;
  // Under a seat, off to one side of the middle; behind the books, toward the left of the shelf.
  const x = variant === "under" ? t.x + t.w * 0.64 - SLOT / 2 : t.x + t.w * 0.34 - SLOT / 2;
  return { x, y, turn: variant === "under" ? 0 : -7 };
}

export function Peek({ target, state, onSet, busy, width, inside, onReach }: MechanismProps) {
  const theme = useModeTheme();
  const mat = useMaterials();
  const feedback = useFeedback();
  const { reducedMotion } = useTheme();
  const shown = useShown();
  const self = shown.objects.find((o) => o.id === target.id);
  const variant: Variant = target.variant === "frame" || target.variant === "books" || target.variant === "under" ? target.variant : "side";
  const from = peekFrom(variant, self?.box ?? { x: 0.2, y: 0.2, w: 0.3, h: 0.3 });
  const { axis, sign } = DIR[from];
  const seen = state.seen === true;
  const k = reducedMotion ? GENTLE : 1;

  // Her own thing: cut out of the photo (a hung picture: its print, a rectangle like the picture), else drawn.
  const crop = target.kind === "object" ? cropOf(shown, target.id) : null;
  const baked = useBaked("cutout", shown.genre, variant === "frame" ? null : crop);
  const photoAspect = crop ? knownAspect(crop.source, crop.cacheKey) : null;
  const cut = baked ?? null;
  const aspect = cut
    ? (cut.aspect * cut.inner.w) / Math.max(0.05, cut.inner.h)
    : crop ? clamp((crop.box.w * (photoAspect ?? 0.75)) / Math.max(0.01, crop.box.h), 0.4, 3.2)
    : { frame: 1.3, side: 0.8, under: 2.3, books: 0.8 }[variant];
  const thing = useMemo(() => placeOf(variant, from, aspect, width), [variant, from, aspect, width]);
  const slot = useMemo(() => slotOf(variant, from, thing), [variant, from, thing]);
  // The edge the gap is behind, and the band along it the gap can open to.
  const edge = axis === "x" ? (sign > 0 ? thing.x + thing.w : thing.x) : sign > 0 ? thing.y + thing.h : thing.y;
  const span = axis === "x" ? { lo: thing.y - 12, hi: thing.y + thing.h + 12 } : { lo: thing.x - 12, hi: thing.x + thing.w + 12 };
  // The gap's shadow: from the thing's edge (the mouth's near side) as far as the gap can open, along the thing.
  const band = Math.ceil((ALONG[variant].front + ALONG[variant].back) * (reducedMotion ? GENTLE : 1)) + 6;
  const depthBox = axis === "x"
    ? { top: 12, height: thing.h, width: band, ...(sign > 0 ? { left: 0 } : { right: 0 }) }
    : { left: 12, width: thing.w, height: band, ...(sign > 0 ? { top: 0 } : { bottom: 0 }) };

  // The tilt: the phone's, a drag's, a tap's small look, and, once seen, held open.
  const tilt = useTilt(true, { pointer: false });
  const dragX = useSharedValue(0), dragY = useSharedValue(0);
  const peep = useSharedValue(0);
  const held = useSharedValue(seen ? 1 : 0);
  const seenSV = useSharedValue(seen);
  const busySV = useSharedValue(busy);
  useEffect(() => {
    seenSV.set(seen);
    busySV.set(busy);
  }, [seen, busy, seenSV, busySV]);
  // How far it is looked into (AWAY..1), and across it (-1..1).
  const s = useDerivedValue(() => {
    const tx = clamp(tilt.x.get() + dragX.get(), -1, 1), ty = clamp(tilt.y.get() + dragY.get(), -1, 1);
    const along = (axis === "x" ? tx : ty) * sign + peep.get();
    return Math.max(clamp(along, AWAY, 1), held.get() * HELD);
  });
  const across = useDerivedValue(() => clamp(axis === "x" ? tilt.y.get() + dragY.get() : tilt.x.get() + dragX.get(), -1, 1));

  // Sent to the engine (and not refused yet): a second crossing sends nothing.
  const committed = useSharedValue(seen);
  useEffect(() => {
    committed.set(seen);
  }, [seen, committed]);
  const settleOpen = useCallback(() => {
    held.set(withTiming(1, { duration: reducedMotion ? 160 : 420, easing: Easing.out(Easing.cubic), reduceMotion: ReduceMotion.Never }));
  }, [held, reducedMotion]);
  const commit = useCallback(() => {
    if (committed.get() || busy) return;
    committed.set(true);
    markTry(tryKey(target));
    feedback.thud();
    settleOpen();
    onSet("seen", true);
  }, [busy, committed, feedback, onSet, settleOpen, target]);
  // Seen far enough: seen, the finger (or the phone) still on it.
  useAnimatedReaction(
    () => s.get() >= SEEN_AT,
    (now, before) => {
      if (now && before === false && !seenSV.get() && !busySV.get()) scheduleOnRN(commit);
    },
  );
  // A request in flight when it was seen: counted once it lands, if it's still being looked into.
  useEffect(() => {
    if (!busy && !seen && s.get() >= SEEN_AT) commit();
  }, [busy, seen, s, commit]);
  // Refused (or put back by the engine): it closes again.
  // (Sent, and the answer is in without it seen: it was refused.)
  useEffect(() => {
    if (!seen && !busy && committed.get()) {
      committed.set(false);
      held.set(withTiming(0, { duration: 220, reduceMotion: ReduceMotion.Never }));
    }
    if (seen && held.get() < 1) settleOpen();
  }, [seen, busy, held, committed, settleOpen]);
  // The first sliver: a touch in the hand.
  const sliver = useCallback(() => feedback.tick(), [feedback]);
  useAnimatedReaction(
    () => s.get() >= 0.22,
    (now, before) => {
      if (now && before === false && !seenSV.get()) scheduleOnRN(sliver);
    },
  );

  // A drag on the thing looks the same way: push the picture aside, lift the skirt, look down over the books.
  const pan = usePanGesture({
    maxPointers: 1,
    minDistance: 4,
    onUpdate: (e) => {
      "worklet";
      dragX.set(clamp(-e.translationX / DRAG, -1, 1));
      dragY.set(clamp(-e.translationY / DRAG, -1, 1));
    },
    onFinalize: () => {
      "worklet";
      const back = { duration: 260, easing: Easing.out(Easing.cubic), reduceMotion: ReduceMotion.Never };
      dragX.set(withTiming(0, back));
      dragY.set(withTiming(0, back));
    },
  });
  // A tap: a small look that way and back, so the way to look is seen.
  const tap = useTapGesture({
    onActivate: () => {
      "worklet";
      if (seenSV.get()) return;
      const t = { reduceMotion: ReduceMotion.Never };
      peep.set(withSequence(withTiming(0.42, { duration: 260, easing: Easing.out(Easing.cubic), ...t }), withDelay(320, withTiming(0, { duration: 380, easing: Easing.inOut(Easing.quad), ...t }))));
    },
  });
  const gesture = useCompetingGestures(pan, tap);

  // The slides: the thing one way, the wall (and what's wedged) the other.
  const af = ALONG[variant].front * k, ab = ALONG[variant].back * k, cf = ACROSS.front * k, cb = ACROSS.back * k;
  const frontStyle = useAnimatedStyle(() => {
    const v = s.get();
    const open = reducedMotion ? 0 : Math.max(0, v);
    const a = -sign * v * af, c = -across.get() * cf;
    // A picture comes off the wall on its nail, its near edge toward you; a seat's skirt lifts a little at its
    // foot. (Reduced motion: it only slides.)
    return {
      transform: [
        { translateX: axis === "x" ? a : c }, { translateY: axis === "x" ? c : a }, { perspective: 700 },
        { rotateY: `${variant === "frame" ? -sign * open * 13 : 0}deg` },
        { rotate: `${variant === "frame" ? -sign * open * 1.6 : 0}deg` }, { scaleY: variant === "under" ? 1 - open * 0.035 : 1 },
      ],
    };
  });
  const backStyle = useAnimatedStyle(() => {
    const a = sign * s.get() * ab * 0.7, c = across.get() * cb;
    return { transform: [{ translateX: axis === "x" ? a : c }, { translateY: axis === "x" ? c : a }] };
  });
  // The band the gap opens to: from the thing's edge, where it is now, to where it was (and a little past).
  const mouthStyle = useAnimatedStyle(() => {
    const v = Math.max(0, s.get());
    const front = edge - sign * v * af, back = edge + sign * v * ab;
    const lo = Math.min(front, back), size = Math.abs(back - front);
    return axis === "x"
      ? { left: lo, width: size, top: span.lo, height: span.hi - span.lo, opacity: size > 0.5 ? 1 : 0 }
      : { top: lo, height: size, left: span.lo, width: span.hi - span.lo, opacity: size > 0.5 ? 1 : 0 };
  });
  // What's in the band is where it lies behind the thing (it moves with the wall), whatever of it shows.
  const deepStyle = useAnimatedStyle(() => {
    const v = Math.max(0, s.get());
    const front = edge - sign * v * af, back = edge + sign * v * ab;
    const lo = Math.min(front, back);
    const along = -lo + sign * v * ab, acrossBy = -span.lo + across.get() * cb;
    return { transform: axis === "x" ? [{ translateX: along }, { translateY: acrossBy }] : [{ translateX: acrossBy }, { translateY: along }] };
  });
  // The thing's own side (or underside, or top) along its edge, widening as the gap opens.
  const faceStyle = useAnimatedStyle(() => {
    const v = Math.max(0, s.get());
    const size = Math.min(v * (af + ab), v * FACE[variant] * k);
    return axis === "x" ? { width: size, [sign > 0 ? "left" : "right"]: 0 } : { height: size, [sign > 0 ? "top" : "bottom"]: 0 };
  });

  // The lure: light catching what's wedged, at the gap's edge, riding with the least tilt; it twinkles now and
  // then (still under reduced motion) and goes once the thing is in plain view.
  const twinkle = useSharedValue(reducedMotion ? 0.8 : 0.55);
  useEffect(() => {
    if (reducedMotion) return;
    twinkle.set(withRepeat(withSequence(
      withTiming(0.55, { duration: 1700 }),
      withTiming(1, { duration: 220, easing: Easing.out(Easing.quad) }),
      withTiming(0.55, { duration: 520, easing: Easing.in(Easing.quad) }),
    ), -1, false));
  }, [reducedMotion, twinkle]);
  const glintAt = axis === "x"
    ? { x: edge, y: slot.y + SLOT * 0.34 }
    : { x: slot.x + SLOT * 0.62, y: edge };
  const glintStyle = useAnimatedStyle(() => {
    const v = s.get();
    const open = Math.max(0, v);
    const along = edge - sign * v * af + sign * (3 + open * 10);
    const by = across.get() * 12 * k + (axis === "x" ? -across.get() * cf : 0);
    const show = (1 - held.get()) * (v < 0 ? Math.max(0, 1 + v * 3) : 1);
    const tw = twinkle.get();
    const x = axis === "x" ? along : glintAt.x + by;
    const y = axis === "x" ? glintAt.y + by : along;
    return {
      opacity: show * Math.min(1, tw * (0.75 + open * 1.2)),
      transform: [{ translateX: x - GLINT / 2 }, { translateY: y - GLINT / 2 }, { scale: 0.7 + tw * 0.45 + open * 0.3 }, { rotate: `${12 + v * 30}deg` }],
    };
  });

  const where = peekWhere(variant, target.label);
  const lookNow = useCallback(() => {
    if (seen || busy) return;
    peep.set(withTiming(1, { duration: reducedMotion ? 0 : 360, reduceMotion: ReduceMotion.Never }));
    commit();
  }, [seen, busy, peep, reducedMotion, commit]);
  const label = seen ? `${capitalised(where)}` : `Look ${where}`;
  const shade = mat.shadow;
  return (
    <Stage width={width}>
      <View style={[styles.room, { height: STAGE }]} testID="mech-peek">
        <GestureDetector gesture={gesture}>
          <Animated.View
            {...activatable(label, seen ? "" : "Looks into the gap", lookNow, busy || seen)}
            style={StyleSheet.absoluteFill}
            testID="mech-peek-thing"
          >
            {/* What's behind it: the wall (the floor, for a seat), lost in the dark at its edges. */}
            <Animated.View style={[styles.back, backStyle]} pointerEvents="none">
              <Behind variant={variant} w={width + 2 * BLEED} h={STAGE + 2 * BLEED} mat={mat} thing={{ ...thing, x: thing.x + BLEED, y: thing.y + BLEED }} />
            </Animated.View>
            {/* Its shadow on what's behind it, deepest along the gap's edge. */}
            <View pointerEvents="none" style={[styles.abs, { left: thing.x - 10, top: thing.y - 6, width: thing.w + 20, height: thing.h + 18 }]}>
              <Shadow w={thing.w + 20} h={thing.h + 18} color={shade} from={from} />
            </View>
            {/* The thing itself, hers. */}
            <Animated.View pointerEvents="none" style={[styles.abs, { left: thing.x, top: thing.y, width: thing.w, height: thing.h }, frontStyle,
              variant === "frame" ? { transformOrigin: sign > 0 ? "left center" : "right center" } : variant === "under" ? { transformOrigin: "center top" } : null]}>
              <Front variant={variant} box={thing} cut={cut} crop={crop} genre={shown.genre} mat={mat} />
            </Animated.View>
          </Animated.View>
        </GestureDetector>
        {/* The gap: the band it opens to, dark in its depth, the thing's own edge along it, and what's wedged there. */}
        <Animated.View
          style={[styles.mouth, mouthStyle, seen ? styles.free : null]}
          pointerEvents={seen ? "box-none" : "none"}
          {...(seen ? {} : hidden)}
          testID="mech-peek-gap"
        >
          <View pointerEvents="none" style={[styles.abs, depthBox]}>
            <Depth from={from} color={shade} w={axis === "x" ? band : thing.w} h={axis === "x" ? thing.h : band} />
          </View>
          <Animated.View pointerEvents="none" style={[styles.face, axis === "x" ? { top: 12 + 3, height: thing.h - 6 } : { left: 12 + 3, width: thing.w - 6 }, faceStyle]}>
            <Face variant={variant} from={from} mat={mat} />
          </Animated.View>
          <Animated.View style={[styles.deep, deepStyle]} pointerEvents="box-none">
            {inside ? (
              <View style={[styles.slot, { left: slot.x, top: slot.y, transform: [{ rotate: `${slot.turn}deg` }] }]} pointerEvents="box-none" testID="mech-inside">
                <Reach enabled={seen} onReach={onReach} reduced={reducedMotion}>{inside}</Reach>
              </View>
            ) : null}
          </Animated.View>
        </Animated.View>
        <Animated.View pointerEvents="none" style={[styles.glint, glintStyle]} testID="mech-peek-glint">
          <Glint color={mix(theme.glow, "#FFFFFF", 0.45)} />
        </Animated.View>
      </View>
    </Stage>
  );
}

const BLEED = 40;
const GLINT = 22;
const capitalised = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/** What's wedged, once seen: a tap takes it (InspectView), or it's drawn out of the gap by hand. */
function Reach({ enabled, onReach, reduced, children }: { enabled: boolean; onReach?: () => void; reduced: boolean; children: ReactNode }) {
  const x = useSharedValue(0), y = useSharedValue(0), lift = useSharedValue(0);
  const on = useSharedValue(enabled);
  useEffect(() => on.set(enabled), [enabled, on]);
  const take = useCallback(() => onReach?.(), [onReach]);
  const pan = usePanGesture({
    maxPointers: 1,
    minDistance: 6,
    onActivate: () => {
      "worklet";
      if (on.get()) lift.set(withTiming(1, { duration: 120 }));
    },
    onUpdate: (e) => {
      "worklet";
      if (!on.get()) return;
      x.set(e.translationX);
      y.set(e.translationY);
    },
    onFinalize: () => {
      "worklet";
      const far = Math.hypot(x.get(), y.get()) >= REACH;
      if (on.get() && far) scheduleOnRN(take);
      const back = reduced ? withTiming(0, { duration: 160 }) : withSpring(0, { mass: 0.6, damping: 12, stiffness: 260 });
      x.set(back);
      y.set(reduced ? withTiming(0, { duration: 160 }) : withSpring(0, { mass: 0.6, damping: 12, stiffness: 260 }));
      lift.set(withTiming(0, { duration: 160 }));
    },
  });
  const style = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() }, { translateY: y.get() }, { scale: 1 + lift.get() * 0.08 }] }));
  return (
    <GestureDetector gesture={pan}>
      <Animated.View style={[styles.reach, style]}>{children}</Animated.View>
    </GestureDetector>
  );
}

/** The thing: her cutout, her picture's print, or (no photo) drawn. */
const Front = memo(function Front({ variant, box, cut, crop, genre, mat }: {
  variant: Variant; box: Box; cut: { uri: string; aspect: number; inner: BoxRect } | null; crop: ReturnType<typeof cropOf>; genre: ReturnType<typeof useShown>["genre"]; mat: Materials;
}) {
  if (cut) {
    // The piece is a little bigger than the thing (its feathered margin): set so the thing fills its box.
    const pw = box.w / cut.inner.w, ph = box.h / cut.inner.h;
    return <Image source={{ uri: cut.uri }} style={{ position: "absolute", left: -cut.inner.x * pw, top: -cut.inner.y * ph, width: pw, height: ph }} contentFit="fill" transition={0} accessible={false} />;
  }
  if (crop) {
    return (
      <View style={[StyleSheet.absoluteFill, styles.print, variant === "frame" ? styles.printFrame : styles.printSoft]}>
        <TreatedImage
          source={crop.source}
          genre={genre}
          cacheKey={crop.cacheKey}
          cachePolicy={PHOTO_CACHE}
          contentFit="fill"
          accessible={false}
          style={{ position: "absolute", left: -crop.box.x * (box.w / crop.box.w), top: -crop.box.y * (box.h / crop.box.h), width: box.w / crop.box.w, height: box.h / crop.box.h }}
        />
      </View>
    );
  }
  return <Drawn variant={variant} w={box.w} h={box.h} mat={mat} />;
});

/** With no photo: a gilt frame round a dark canvas, a cupboard, a sofa, a shelf of books. */
const Drawn = memo(function Drawn({ variant, w, h, mat }: { variant: Variant; w: number; h: number; mat: Materials }) {
  if (variant === "frame") {
    return (
      <View style={StyleSheet.absoluteFill}>
        <View style={[styles.abs, { left: 12, top: 12, width: w - 24, height: h - 24, backgroundColor: mix(mat.felt.deep, "#000000", 0.35) }]} />
        <Sprite source={ART.frameGilt} w={192 * (w / 180)} h={144 * (h / 116)} style={{ position: "absolute", left: -6 * (w / 180), top: -20 * (h / 116) }} />
      </View>
    );
  }
  if (variant === "side") return <Sprite source={ART.cabinetCarcass} w={w} h={h} />;
  return <DrawnSvg variant={variant} w={w} h={h} mat={mat} />;
});

function DrawnSvg({ variant, w, h, mat }: { variant: "under" | "books"; w: number; h: number; mat: Materials }) {
  const art = useMemo(() => {
    if (variant === "under") {
      return { seat: `M6 ${h * 0.34}Q6 ${h * 0.18} ${w * 0.12} ${h * 0.16}H${w * 0.88}Q${w - 6} ${h * 0.18} ${w - 6} ${h * 0.34}V${h * 0.86}H6Z`, spines: [] as { x: number; w: number; h: number; c: number }[] };
    }
    const rnd = rng(733);
    const spines: { x: number; w: number; h: number; c: number }[] = [];
    for (let x = 4; x < w - 10;) {
      const bw = 9 + rnd() * 9;
      spines.push({ x, w: bw, h: h * (0.62 + rnd() * 0.3), c: Math.floor(rnd() * 3) });
      x += bw + 1;
    }
    return { seat: "", spines };
  }, [variant, w, h]);
  if (variant === "under") {
    return (
      <Svg width={w} height={h}>
        <Path d={art.seat} fill={mat.cloth.mid} stroke={mat.cloth.deep} strokeWidth={2} />
        <Rect x={6} y={h * 0.86} width={w - 12} height={h * 0.08} fill={mat.cloth.deep} />
      </Svg>
    );
  }
  const tones = [mat.cloth.mid, mat.felt.light, mat.wood.light];
  return (
    <Svg width={w} height={h}>
      <Rect x={0} y={0} width={w} height={h} fill={mat.carcass.deep} />
      {art.spines.map((b, i) => <Rect key={i} x={b.x} y={h - 8 - b.h} width={b.w} height={b.h} fill={tones[b.c]} stroke={mat.carcass.deep} strokeWidth={1} />)}
      <Rect x={0} y={h - 8} width={w} height={8} fill={mat.wood.mid} />
    </Svg>
  );
}

/** What's behind the thing: papered wall (and the skirting under a cabinet), or the floor under a seat. */
const Behind = memo(function Behind({ variant, w, h, mat, thing }: { variant: Variant; w: number; h: number; mat: Materials; thing: Box }) {
  const art = useMemo(() => {
    let stripes = "";
    for (let x = 10; x < w; x += 30) stripes += `M${x} 0V${h}M${x + 4} 0V${h}`;
    return stripes;
  }, [w, h]);
  const g = useGradId();
  const dark = g("dk");
  if (variant === "under") {
    // The floor running back under it into the dark, the wall far behind.
    const floorTop = thing.y + thing.h * 0.55;
    return (
      <View style={{ width: w, height: h }}>
        <Svg width={w} height={h} style={StyleSheet.absoluteFill}>
          <Fade w={w} h={h} side={0.2} top={0.1} bottom={0.1}>
            <Rect width={w} height={floorTop} fill={mix(mat.wall.base, "#000000", 0.35)} />
          </Fade>
        </Svg>
        <View style={{ position: "absolute", left: 0, top: floorTop, width: w, height: h - floorTop }}>
          <Boards w={w} h={h - floorTop} seed={83} tone={mat.floor} board={26} fade={0.5} />
        </View>
      </View>
    );
  }
  const skirt = variant === "side";
  return (
    <Svg width={w} height={h}>
      <Defs>
        <LinearGradient id={dark.id} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor="#000000" stopOpacity={variant === "books" ? 0.4 : 0.15} />
          <Stop offset="1" stopColor="#000000" stopOpacity={0} />
        </LinearGradient>
      </Defs>
      <Fade w={w} h={h} side={0.26} top={0.4} bottom={0.4}>
        <Rect width={w} height={h} fill={mat.wall.base} />
        <Path d={art} stroke={mat.wall.pattern} strokeWidth={1.2} strokeOpacity={0.7} />
        <Rect width={w} height={h} fill={dark.url} />
        {skirt ? <Rect x={0} y={h - BLEED - FLOOR} width={w} height={FLOOR + BLEED} fill={mat.floor.mid} /> : null}
        {skirt ? <Rect x={0} y={h - BLEED - FLOOR - 7} width={w} height={8} fill={mix(mat.wall.base, mat.wood.light, 0.5)} /> : null}
      </Fade>
    </Svg>
  );
});

/** The thing's shadow on what's behind it, soft all round, deepest along the side the gap is on. */
const Shadow = memo(function Shadow({ w, h, color, from }: { w: number; h: number; color: string; from: PeekFrom }) {
  const g = useGradId();
  const r = g("sh");
  const c = { right: { cx: "62%", cy: "55%" }, left: { cx: "38%", cy: "55%" }, below: { cx: "50%", cy: "78%" }, above: { cx: "50%", cy: "30%" } }[from];
  return (
    <Svg width={w} height={h}>
      <Defs>
        <RadialGradient id={r.id} cx={c.cx} cy={c.cy} rx="58%" ry="62%">
          <Stop offset="0.6" stopColor={color} stopOpacity={0.85} />
          <Stop offset="1" stopColor={color} stopOpacity={0} />
        </RadialGradient>
      </Defs>
      <Rect width={w} height={h} fill={r.url} />
    </Svg>
  );
});

/** The gap's depth: darkest along the thing's edge, where its shadow falls into the gap, easing off outward and toward its ends. */
function Depth({ from, color, w, h }: { from: PeekFrom; color: string; w: number; h: number }) {
  const g = useGradId();
  const d = g("dp");
  const v = from === "below" || from === "above";
  const toward = from === "right" || from === "below";
  return (
    <Svg width={w} height={h}>
      <Defs>
        <LinearGradient id={d.id} x1={v ? "0" : toward ? "0" : "1"} y1={v ? (toward ? "0" : "1") : "0"} x2={v ? "0" : toward ? "1" : "0"} y2={v ? (toward ? "1" : "0") : "0"}>
          <Stop offset="0" stopColor={mix(color, "#000000", 0.55)} stopOpacity={0.97} />
          <Stop offset="0.45" stopColor={color} stopOpacity={0.8} />
          <Stop offset="1" stopColor={color} stopOpacity={0} />
        </LinearGradient>
      </Defs>
      <Fade w={w} h={h} side={v ? 0.16 : 0} top={v ? 0 : 0.16} bottom={v ? 0 : 0.16}>
        <Rect width={w} height={h} fill={d.url} />
      </Fade>
    </Svg>
  );
}

/** Its own edge, turned toward you as you look: a picture's moulding, a cabinet's side, a seat's underside, the books' tops. */
function Face({ variant, from, mat }: { variant: Variant; from: PeekFrom; mat: Materials }) {
  const g = useGradId();
  const f = g("fc");
  const v = from === "below" || from === "above";
  const [near, far] = variant === "frame" ? [mix(BRASS.shade, mat.carcass.deep, 0.35), BRASS.deep]
    : variant === "side" ? [mat.carcass.light, mat.carcass.deep]
    : variant === "under" ? [mat.cloth.deep, mix(mat.cloth.deep, "#000000", 0.5)]
    : [mix(mat.carcass.light, "#E6D8BC", 0.35), mix(mat.carcass.deep, "#000000", 0.2)];
  const toward = from === "right" || from === "below";
  return (
    <Svg width="100%" height="100%" preserveAspectRatio="none">
      <Defs>
        <LinearGradient id={f.id} x1={v ? "0" : toward ? "0" : "1"} y1={v ? (toward ? "0" : "1") : "0"} x2={v ? "0" : toward ? "1" : "0"} y2={v ? (toward ? "1" : "0") : "0"}>
          <Stop offset="0" stopColor={near} />
          <Stop offset="1" stopColor={far} />
        </LinearGradient>
      </Defs>
      <Rect width="100%" height="100%" fill={f.url} />
    </Svg>
  );
}

/** Light caught on something in the dark: a small four-point star with a soft halo. */
const Glint = memo(function Glint({ color }: { color: string }) {
  const g = useGradId();
  const h = g("gl");
  const c = GLINT / 2;
  return (
    <Svg width={GLINT} height={GLINT}>
      <Defs>
        <RadialGradient id={h.id} cx="50%" cy="50%" rx="50%" ry="50%">
          <Stop offset="0" stopColor={color} stopOpacity={0.9} />
          <Stop offset="1" stopColor={color} stopOpacity={0} />
        </RadialGradient>
      </Defs>
      <Rect width={GLINT} height={GLINT} fill={h.url} />
      <Path d={`M${c} 1.5Q${c + 1.2} ${c - 1.2} ${GLINT - 1.5} ${c}Q${c + 1.2} ${c + 1.2} ${c} ${GLINT - 1.5}Q${c - 1.2} ${c + 1.2} 1.5 ${c}Q${c - 1.2} ${c - 1.2} ${c} 1.5Z`} fill="#FFFFFF" />
    </Svg>
  );
});

const styles = StyleSheet.create({
  room: { alignSelf: "stretch", overflow: "hidden" },
  abs: { position: "absolute" },
  back: { position: "absolute", left: -BLEED, top: -BLEED },
  print: { overflow: "hidden" },
  printFrame: { borderRadius: 2 },
  printSoft: { borderRadius: 10 },
  mouth: { position: "absolute", overflow: "hidden" },
  free: { overflow: "visible" },
  face: { position: "absolute" },
  deep: { position: "absolute", left: 0, top: 0, width: 1, height: 1, overflow: "visible" },
  slot: { position: "absolute", width: SLOT, height: SLOT, alignItems: "center", justifyContent: "center" },
  reach: { alignItems: "center", justifyContent: "center" },
  glint: { position: "absolute", left: 0, top: 0, width: GLINT, height: GLINT },
});
