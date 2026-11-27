// The room's moved thing on its photo (puzzles/moved.ts; the pixels from bake.ts). The Stage draws it in two
// parts that share one drag:
//
//   MovedArt     under the room's dark, so the torch lights it like the rest of the photo: where it really
//                stands painted out with its clean patch on it, the thing itself where it was put with a
//                shadow under it (a contact shadow on its shelf, a picture's shadow on its wall), and, once it
//                is home, what it had been put over, lying there.
//   MovedHandle  over everything, where the thing is: a long press picks it up (a quick touch or a sweep is
//                the torch's, a fling turns the room, so neither fights it); dragged, it follows the finger,
//                lifted a little, its shadow spreading and fading, a crooked picture straightening as it
//                nears its patch; let go near enough, it settles home with a soft haptic, else it slides back
//                to where it was put. Reduced motion: no lift, no spring; it simply goes.
//
// A screen reader hears the thing's name and that it is out of place (only there), and has "Put it back" as
// an action; what it uncovers is a button of its own. Nothing is written on screen.
import { memo, useEffect, useMemo } from "react";
import { StyleSheet, View } from "react-native";
import { BlendColor, Blur, BlurMask, Canvas, Group, Image as SkiaImage, Oval } from "@shopify/react-native-skia";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, {
  Easing, useAnimatedStyle, useDerivedValue, useSharedValue, withSpring, withTiming, type SharedValue,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import type { ItemDef, MovedLook, MovedVariant, ObjectType, Rect } from "@/engine/v2";
import { useFeedback } from "@/game/feedback";
import { useTheme } from "@/theme/ThemeProvider";
import type { SceneSource } from "@/render/SceneView";
import { capitalise, ItemIcon } from "../ItemTray";
import { useMovedBake, type MovedBaked } from "./bake";
import type { Pt } from "./fill";

/** What lies where the thing had been put, uncovered once it's home: a note, or an item not yet picked up. */
export type MovedLying = { kind: "card"; id: string; title: string } | { kind: "item"; item: ItemDef };

/** The room's moved thing, as the Stage draws it (PlayerV2 works it out from the room: useMoved.ts). */
export interface StageMoved {
  id: string;
  label: string;
  type: ObjectType;
  variant: MovedVariant;
  /** Where it really stands (photo fractions), its outline when the room has one, how far it was moved. */
  box: Rect;
  outline?: Pt[];
  look: MovedLook;
  /** Put back (the engine says so). */
  home: boolean;
  /** Bumped when a landing wasn't taken (the request didn't go through): it goes back where it was put. */
  attempt?: number;
  /** Where what it covered lies (photo fractions), and what lies there still. */
  spot: Rect;
  lying: MovedLying[];
  /** It landed on its patch: the room is told (set_control home). */
  onHome: () => void;
  /** Looked at: its close-up, where what it uncovered is picked up or read. */
  onOpen: () => void;
}

/** The drag (points, from where it really stands): shared by the art and the handle. */
export interface MovedDrag {
  ox: SharedValue<number>;
  oy: SharedValue<number>;
  rot: SharedValue<number>;
  /** 0 standing, 1 picked up. */
  lift: SharedValue<number>;
  /** 1 where it was put, 0 home: how much of the light where it was put is on it. */
  away: SharedValue<number>;
  /** 1 once it has landed home (until the room says so too). */
  landed: SharedValue<number>;
}

/** How it feels: the hold that picks it up, how near home it must be let go, how it moves. */
export const MOVED_FEEL = {
  holdMs: 320,
  /** Let go within this share of how far it was moved (and within `nearPt` points), it settles home. */
  near: 0.5,
  nearPt: 30,
  /** Lifted: this many points up, this much bigger. */
  liftPt: 6,
  liftScale: 1.035,
  /** A standing thing slides along its shelf: up and down follow the finger only this much. */
  stoodY: 0.3,
  settle: { damping: 16, stiffness: 220, mass: 0.6 },
  backMs: 260,
} as const;

/** The drag's shared values, set where the thing is now (put back or not). */
export function useMovedDrag(moved: StageMoved | null, w: number, h: number): MovedDrag {
  const ox = useSharedValue(0), oy = useSharedValue(0), rot = useSharedValue(0), lift = useSharedValue(0), away = useSharedValue(1), landed = useSharedValue(0);
  const home = moved?.home ?? false;
  const dx = moved ? moved.look.dx * w : 0, dy = moved ? moved.look.dy * h : 0, r = moved?.look.rot ?? 0;
  const attempt = moved?.attempt ?? 0;
  useEffect(() => {
    // Where the room has it: home, or where it was put (and back there if a landing wasn't taken).
    ox.set(home ? 0 : dx);
    oy.set(home ? 0 : dy);
    rot.set(home ? 0 : r);
    away.set(home ? 0 : 1);
    landed.set(home ? 1 : 0);
    lift.set(0);
  }, [home, dx, dy, r, attempt, ox, oy, rot, away, landed, lift]);
  return { ox, oy, rot, lift, away, landed };
}

/** Is a point (photo fractions) on what lies uncovered: a tap there looks at it. */
export function onLying(moved: StageMoved | null | undefined, x: number, y: number): boolean {
  if (!moved?.home || !moved.lying.length) return false;
  const s = moved.spot, pad = Math.max(s.w, s.h) * 0.35;
  return x >= s.x - pad && x <= s.x + s.w + pad && y >= s.y - pad && y <= s.y + s.h + pad;
}

export interface MovedPhoto {
  source: SceneSource;
  cacheKey?: string;
}

/** Under the dark: the patch, the thing where it is (and its shadow), what it uncovered. */
/** The moved thing's bake, for this photo. */
function useBaked(moved: StageMoved, photo: MovedPhoto): MovedBaked | null | undefined {
  return useMovedBake(useMemo(() => ({
    id: moved.id, type: moved.type, variant: moved.variant, box: moved.box, outline: moved.outline, look: moved.look, source: photo.source, cacheKey: photo.cacheKey,
  }), [moved.id, moved.type, moved.variant, moved.box, moved.outline, moved.look, photo.source, photo.cacheKey]));
}

export const MovedArt = memo(function MovedArt({ moved, photo, drag, w, h }: { moved: StageMoved; photo: MovedPhoto; drag: MovedDrag; w: number; h: number }) {
  const baked = useBaked(moved, photo);
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {baked && !moved.home ? <Moving baked={baked} moved={moved} drag={drag} w={w} h={h} /> : null}
      {moved.home ? <Lying moved={moved} w={w} h={h} /> : null}
    </View>
  );
});

/** The patch and the thing itself, while it isn't home. */
function Moving({ baked, moved, drag, w, h }: { baked: MovedBaked; moved: StageMoved; drag: MovedDrag; w: number; h: number }) {
  const { reducedMotion } = useTheme();
  const pr = baked.pieceRect;
  const px = pr.x * w, py = pr.y * h, pw = pr.w * w, ph = pr.h * h;
  // It turns about the middle of where it really stands (as the core's look does).
  const cx = (moved.box.x + moved.box.w / 2) * w, cy = (moved.box.y + moved.box.h / 2) * h;
  const lifted = reducedMotion ? 0 : 1;
  const transform = useDerivedValue(() => {
    const l = drag.lift.get() * lifted;
    return [
      { translateX: drag.ox.get() + cx }, { translateY: drag.oy.get() + cy - l * MOVED_FEEL.liftPt },
      { rotate: (drag.rot.get() * Math.PI) / 180 }, { scale: 1 + l * (MOVED_FEEL.liftScale - 1) },
      { translateX: -cx }, { translateY: -cy },
    ];
  });
  // Its own light where it was put, fading to the photo's own as it comes home (seamless once it's there).
  const litOpacity = useDerivedValue(() => drag.away.get());
  // The shadow: on its shelf under its foot (spreading and fading as it's lifted), or on the wall behind it.
  const stood = moved.variant === "stood";
  const foot = baked.foot;
  const shadowT = useDerivedValue(() => [{ translateX: drag.ox.get() }, { translateY: drag.oy.get() }]);
  const shadowOpacity = useDerivedValue(() => (1 - drag.landed.get()) * (0.62 - 0.32 * drag.lift.get() * lifted) * Math.min(1, 0.25 + drag.away.get()));
  const ovalW = foot.w * w * 1.12;
  const ovalH = Math.max(3, foot.w * w * 0.2);
  const wallT = useDerivedValue(() => {
    const l = drag.lift.get() * lifted;
    return [
      { translateX: drag.ox.get() + cx + 2 + 3 * l }, { translateY: drag.oy.get() + cy + 4 + 5 * l },
      { rotate: (drag.rot.get() * Math.PI) / 180 }, { translateX: -cx }, { translateY: -cy },
    ];
  });
  // Faded in once baked (a bake that lands while she looks is never a jump).
  const shown = useSharedValue(reducedMotion ? 1 : 0);
  useEffect(() => {
    shown.set(withTiming(1, { duration: reducedMotion ? 0 : 420 }));
  }, [shown, reducedMotion]);
  const hideHome = useDerivedValue(() => shown.get() * (1 - drag.landed.get()));
  return (
    <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
      <Group opacity={hideHome}>
        <SkiaImage image={baked.patch} x={baked.rect.x * w} y={baked.rect.y * h} width={baked.rect.w * w} height={baked.rect.h * h} fit="fill" />
      </Group>
      <Group opacity={shown}>
        {stood ? (
          <Group transform={shadowT} opacity={shadowOpacity}>
            <Oval x={foot.x * w - ovalW / 2} y={foot.y * h - ovalH * 0.62} width={ovalW} height={ovalH} color="rgba(8,5,3,1)">
              <BlurMask blur={Math.max(1.5, ovalH * 0.45)} style="normal" />
            </Oval>
          </Group>
        ) : (
          <Group transform={wallT} opacity={shadowOpacity}>
            <SkiaImage image={baked.piece} x={px} y={py} width={pw} height={ph} fit="fill">
              <BlendColor color="rgba(6,4,3,1)" mode="srcIn" />
              <Blur blur={Math.max(2, pw * 0.025)} />
            </SkiaImage>
          </Group>
        )}
        <Group transform={transform}>
          <SkiaImage image={baked.piece} x={px} y={py} width={pw} height={ph} fit="fill" />
          <Group opacity={litOpacity}>
            <SkiaImage image={baked.lit} x={px} y={py} width={pw} height={ph} fit="fill" />
          </Group>
        </Group>
      </Group>
    </Canvas>
  );
}

/** What it had been put over, lying where it was: a folded note, or the thing itself (as the tray draws it). */
function Lying({ moved, w, h }: { moved: StageMoved; w: number; h: number }) {
  const { reducedMotion } = useTheme();
  const s = moved.spot;
  const sw = s.w * w, sh = s.h * h;
  const stood = moved.variant === "stood";
  const appear = useSharedValue(reducedMotion ? 1 : 0);
  useEffect(() => {
    appear.set(withTiming(1, { duration: reducedMotion ? 0 : 360, easing: Easing.out(Easing.cubic) }));
  }, [appear, reducedMotion]);
  const style = useAnimatedStyle(() => ({ opacity: appear.get() }));
  if (!moved.lying.length) return null;
  // Lying flat on a shelf it is seen edge-on, squashed; on a wall it hangs as it is.
  const size = Math.max(14, Math.min(sw * (stood ? 0.9 : 0.85), stood ? sw : sh * 0.95));
  return (
    <Animated.View style={[styles.lying, { left: s.x * w, top: s.y * h, width: sw, height: sh }, style]} testID="v2-moved-lying">
      {moved.lying.slice(0, 2).map((l, i) => {
        const turn = (i ? 9 : -7) + (stood ? 0 : 4);
        const flat = stood ? [{ scaleY: 0.5 }] : [];
        return (
          <View key={l.kind === "card" ? l.id : l.item.id} style={[styles.one, { transform: [...flat, { rotate: `${turn}deg` }, { translateX: i * size * 0.25 }] }]}>
            {l.kind === "card"
              ? <Note size={size} />
              : <View style={{ width: size, height: size }}><ItemIcon item={l.item} size={size} /></View>}
          </View>
        );
      })}
    </Animated.View>
  );
}

/** A folded note, a few lines of ink on it, as a find lying somewhere. */
function Note({ size }: { size: number }) {
  const W = size * 0.82, H = size * 0.62;
  return (
    <View style={[styles.note, { width: W, height: H, paddingTop: H * 0.22, paddingLeft: W * 0.14, gap: Math.max(2, H * 0.12) }]}>
      {[0.62, 0.5, 0.56].map((k, i) => <View key={i} style={[styles.ink, { width: W * k, height: Math.max(1, H * 0.05) }]} />)}
      <View style={[styles.fold, { borderTopWidth: H * 0.24, borderRightWidth: H * 0.24 }]} />
    </View>
  );
}

/**
 * Over everything, where the thing is: the long press that picks it up, and what a screen reader has
 * (the thing, out of place, "Put it back"; once home, what it uncovered).
 */
export function MovedHandle({ moved, photo, drag, w, h }: { moved: StageMoved; photo: MovedPhoto; drag: MovedDrag; w: number; h: number }) {
  const feedback = useFeedback();
  // (Still baking: nothing to pick up yet. Couldn't be baked: a long press puts it back.)
  const bake = useBaked(moved, photo);
  const baked = !!bake;
  const { reducedMotion } = useTheme();
  const bw = moved.box.w * w, bh = moved.box.h * h;
  const dx = moved.look.dx * w, dy = moved.look.dy * h;
  const far = Math.hypot(dx, dy);
  const near = Math.min(MOVED_FEEL.nearPt, Math.max(12, far * MOVED_FEEL.near));
  const stood = moved.variant === "stood";
  const start = useSharedValue({ x: 0, y: 0 });
  const picked = () => feedback.lensUp();
  const landed = () => {
    feedback.press();
    moved.onHome();
  };
  const missed = () => feedback.tick();
  // Home in one movement (a screen reader's "Put it back"; or a long press when the photo couldn't be baked).
  const putBack = () => {
    drag.landed.set(1);
    drag.ox.set(0);
    drag.oy.set(0);
    drag.rot.set(0);
    drag.away.set(0);
    landed();
  };
  const pan = usePanGesture({
    enabled: !moved.home && baked,
    maxPointers: 1,
    activateAfterLongPress: MOVED_FEEL.holdMs,
    onActivate: () => {
      "worklet";
      start.set({ x: drag.ox.get(), y: drag.oy.get() });
      drag.lift.set(reducedMotion ? 1 : withTiming(1, { duration: 140 }));
      scheduleOnRN(picked);
    },
    onUpdate: (e) => {
      "worklet";
      const s = start.get();
      const x = s.x + e.translationX, y = s.y + e.translationY * (stood ? MOVED_FEEL.stoodY : 1);
      drag.ox.set(x);
      drag.oy.set(y);
      const k = far > 0 ? Math.min(1, Math.hypot(x, y) / far) : 0;
      // A crooked picture straightens as it nears where it hung; its light becomes the light there.
      drag.rot.set(moved.look.rot * k);
      drag.away.set(k);
    },
    onDeactivate: () => {
      "worklet";
      const x = drag.ox.get(), y = drag.oy.get();
      drag.lift.set(reducedMotion ? 0 : withTiming(0, { duration: 160 }));
      if (Math.hypot(x, y) <= near) {
        // Home: it settles onto its patch.
        const t = reducedMotion ? { duration: 0 } : null;
        drag.ox.set(t ? withTiming(0, t) : withSpring(0, MOVED_FEEL.settle));
        drag.oy.set(t ? withTiming(0, t) : withSpring(0, MOVED_FEEL.settle));
        drag.rot.set(t ? withTiming(0, t) : withSpring(0, MOVED_FEEL.settle));
        drag.away.set(withTiming(0, { duration: reducedMotion ? 0 : 200 }));
        drag.landed.set(withTiming(1, { duration: reducedMotion ? 0 : 260 }, () => scheduleOnRN(landed)));
        return;
      }
      // Not there: it goes back where it was put.
      const t = { duration: reducedMotion ? 0 : MOVED_FEEL.backMs, easing: Easing.out(Easing.cubic) };
      drag.ox.set(withTiming(dx, t));
      drag.oy.set(withTiming(dy, t));
      drag.rot.set(withTiming(moved.look.rot, t));
      drag.away.set(withTiming(1, t));
      scheduleOnRN(missed);
    },
  });
  // (The photo couldn't be baked: it stands where it belongs, and a long press is putting it back.)
  const hold = usePanGesture({
    enabled: !moved.home && bake === null,
    maxPointers: 1,
    activateAfterLongPress: MOVED_FEEL.holdMs,
    onActivate: () => {
      "worklet";
      scheduleOnRN(putBack);
    },
  });
  const at = useAnimatedStyle(() => ({ transform: [{ translateX: drag.ox.get() }, { translateY: drag.oy.get() }] }));
  const lyingAt = moved.spot;
  return (
    <>
      {!moved.home ? (
        <GestureDetector gesture={baked ? pan : hold}>
          <Animated.View
            collapsable={false}
            style={[styles.handle, { left: moved.box.x * w, top: moved.box.y * h, width: bw, height: bh }, baked ? at : null]}
            accessible
            accessibilityRole="button"
            accessibilityLabel={`${moved.label}, out of place`}
            accessibilityActions={[{ name: "activate" }, { name: "putBack", label: "Put it back" }]}
            onAccessibilityAction={(e) => {
              if (e.nativeEvent.actionName === "putBack") putBack();
              else moved.onOpen();
            }}
            testID={`v2-moved-${moved.id}`}
          />
        </GestureDetector>
      ) : (
        <View
          accessible
          accessibilityRole="button"
          accessibilityLabel={moved.label}
          onAccessibilityTap={moved.onOpen}
          testID={`v2-moved-${moved.id}`}
          style={[styles.handle, { left: moved.box.x * w, top: moved.box.y * h, width: bw, height: bh }]}
        />
      )}
      {moved.home ? moved.lying.map((l) => (
        <View
          key={l.kind === "card" ? l.id : l.item.id}
          accessible
          accessibilityRole="button"
          accessibilityLabel={l.kind === "card" ? capitalise(l.title) : capitalise(l.item.name)}
          onAccessibilityTap={moved.onOpen}
          testID={`v2-moved-lying-${l.kind === "card" ? l.id : l.item.id}`}
          style={[styles.handle, { left: lyingAt.x * w, top: lyingAt.y * h, width: lyingAt.w * w, height: lyingAt.h * h }]}
        />
      )) : null}
    </>
  );
}

const styles = StyleSheet.create({
  handle: { position: "absolute" },
  lying: { position: "absolute", alignItems: "center", justifyContent: "flex-end" },
  one: { position: "absolute", bottom: 0, alignItems: "center", justifyContent: "flex-end", shadowColor: "#000000", shadowOpacity: 0.45, shadowRadius: 2, shadowOffset: { width: 0, height: 1 } },
  note: { backgroundColor: "#E4D8BC", borderRadius: 1.5 },
  ink: { backgroundColor: "#4A3A2C", opacity: 0.65, borderRadius: 1 },
  fold: { position: "absolute", top: 0, right: 0, width: 0, height: 0, borderTopColor: "#B9AA8A", borderLeftColor: "transparent", borderBottomColor: "transparent", borderRightColor: "transparent", borderLeftWidth: 0, borderBottomWidth: 0 },
});
