// A torn photograph (shared core puzzles/torn.ts): an old print of a corner of the player's own room (the
// same sepia print journal/Snapshot.tsx makes, cutout.ts snapshot), torn along lines its seed gives. Drawn
// here, once for every place it shows:
//   TornArt       one or more of its pieces, front or back, at a size: the photo, its cream border and
//                 somebody's ink on it (a ring round one thing, a cross on it) clipped to each piece, the white
//                 core of the paper showing along every torn edge, a soft shadow where it lies;
//   TornPiece     a piece as a thing in hand (the tray, a drawer, a carried item, the item card): the piece
//                 itself, a little askew, scaled to its own outline;
//   TornSnapshot  the print put back together (the casebook, read up close): taped along its tears, turned
//                 over by a tap to its back, where the writing runs across the tears.
// Nothing describes it: the screen reader gets what it is and, turned over, what's written.
import { memo, useEffect, useId, useMemo, useState } from "react";
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import Svg, { ClipPath, Defs, G, Image as SvgImage, Path, Rect } from "react-native-svg";
import { tearPrint, type TornLook, type TornPrint } from "@/engine/v2";
import type { Genre } from "@/lib/puzzle-types";
import { useFeedback } from "@/game/feedback";
import { useModeTheme } from "@/game/mode";
import { useTheme } from "@/theme/ThemeProvider";
import { snapshotBoxFor, useBaked, type Baked, type Crop } from "../cutout";
import { useShown, type RoomShown } from "../shown";
import { handType } from "./palette";
import { softShadow } from "./Paper";
import { PRINT } from "./Snapshot";

/** The ink somebody marked the print with, per book: a wine-dark fountain pen, an oxblood grease pencil, an indigo pen. */
export const TORN_INK: Record<Genre, string> = { noir: "#4A1830", crime_scene: "#7A1E18", paranormal: "#2C2A66" };
/** The paper's white core, showing along a tear; the kraft tape on the back. */
const CORE = "#FBF7EE";
const TAPE = "rgba(201, 172, 122, 0.82)";
const TAPE_EDGE = "rgba(120, 92, 52, 0.35)";
/** The print's border, a share of its width (Snapshot's). */
const BORDER = 0.065;
/** The box to bake so the print shows `frame` (cutout.ts). */
export const bakeBox = snapshotBoxFor;

/** The bake a torn print is drawn from (null: no photo yet). */
export function tornCrop(shown: RoomShown, look: TornLook): Crop | null {
  const p = shown.photo(look.photo);
  return p ? { source: p.source, cacheKey: p.cacheKey, box: bakeBox(look.frame) } : null;
}

/** Where the print's photo area maps a point of the room's photo (fractions of the photo area), from its bake or the frame. */
function photoToPrint(look: TornLook, baked: Baked | null | undefined): (x: number, y: number) => { u: number; v: number } {
  if (baked) {
    const b = bakeBox(look.frame), i = baked.inner;
    return (x, y) => ({ u: i.x + ((x - b.x) / b.w) * i.w, v: i.y + ((y - b.y) / b.h) * i.h });
  }
  const f = look.frame;
  return (x, y) => ({ u: (x - f.x) / f.w, v: (y - f.y) / f.h });
}

/** The print's shape: width over height (its bake's, else the frame's on a 3:4 photo), held to a print's 4:5 .. 5:4. */
export function printAspect(look: TornLook, baked: Baked | null | undefined): number {
  const a = baked?.aspect ?? (look.frame.w * 0.75) / look.frame.h;
  return Math.min(1.25, Math.max(0.8, a));
}

type P = { x: number; y: number };
const onBorder = (p: P) => p.x <= 0 || p.x >= 1 || p.y <= 0 || p.y >= 1;

/** A closed outline as a path, in points (`w` x `h`), mirrored left to right for the back. */
function outlinePath(pts: readonly P[], w: number, h: number, back = false): string {
  return pts.map((p, i) => `${i ? "L" : "M"}${((back ? 1 - p.x : p.x) * w).toFixed(2)} ${(p.y * h).toFixed(2)}`).join(" ") + " Z";
}

/** The torn stretches of an outline (never its straight print edges), as open paths. */
function tornPath(pts: readonly P[], w: number, h: number, back = false): string {
  let d = "";
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const straight = onBorder(a) && onBorder(b) && (a.x === b.x || a.y === b.y);
    if (straight) continue;
    const X = (p: P) => ((back ? 1 - p.x : p.x) * w).toFixed(2);
    d += `M${X(a)} ${(a.y * h).toFixed(2)} L${X(b)} ${(b.y * h).toFixed(2)} `;
  }
  return d;
}

/** Somebody's ink round (or across) the marked thing, by hand: a loop that overshoots where it closes, or two strokes. */
function inkPath(kind: TornLook["ink"], cx: number, cy: number, rx: number, ry: number, seed: number): string {
  const j = (k: number) => Math.sin(seed * 12.9898 + k * 78.233) * 0.5;
  if (kind === "cross") {
    const r = Math.max(rx, ry) * 0.8;
    return `M${cx - r} ${cy - r * (0.9 + j(1) * 0.2)} Q${cx + j(2) * r * 0.2} ${cy + j(3) * r * 0.2} ${cx + r * 1.05} ${cy + r * 0.95} ` +
      `M${cx + r * 0.95} ${cy - r} Q${cx + j(4) * r * 0.15} ${cy} ${cx - r * 1.02} ${cy + r * (1 + j(5) * 0.15)}`;
  }
  let d = "";
  const turns = 1.12, n = 30, a0 = -Math.PI * 0.62 + j(6) * 0.4;
  for (let i = 0; i <= n; i++) {
    const t = (i / n) * turns * Math.PI * 2 + a0;
    const wob = 1 + 0.06 * Math.sin(t * 3 + seed) + (i / n) * 0.1;
    const x = cx + Math.cos(t) * rx * wob, y = cy + Math.sin(t) * ry * wob;
    d += `${i ? "L" : "M"}${x.toFixed(2)} ${y.toFixed(2)} `;
  }
  return d;
}

interface ArtProps {
  look: TornLook;
  /** Which of its pieces are drawn (each in its place on the print). */
  pieces: readonly number[];
  /** The print's width in points (the pieces are drawn at that scale). */
  width: number;
  side?: "front" | "back";
  /** The back's writing (once the print is whole). */
  writing?: string;
  /** The part of the print to show, in print fractions (default: all of it). */
  view?: { x: number; y: number; w: number; h: number };
  /** Kraft tape across the tears (the back of the print put back together). */
  taped?: boolean;
  shadow?: boolean;
}

/** One or more pieces of a torn print, at a size (see the top of the file). */
export function TornArt({ look, pieces, width, side = "front", writing, view, taped = false, shadow = true }: ArtProps) {
  const shown = useShown();
  const theme = useModeTheme();
  const uid = `tp${useId().replace(/[^A-Za-z0-9]/g, "")}`;
  const crop = tornCrop(shown, look);
  const baked = useBaked("snapshot", shown.genre, crop);
  const tear = useMemo(() => tearPrint(look.seed, look.of), [look.seed, look.of]);
  const W = width, H = Math.round(width / printAspect(look, baked));
  const v = view ?? { x: 0, y: 0, w: 1, h: 1 };
  const vb = `${(v.x * W).toFixed(2)} ${(v.y * H).toFixed(2)} ${(v.w * W).toFixed(2)} ${(v.h * H).toFixed(2)}`;
  const back = side === "back";
  const b = W * BORDER;
  const photo = { x: b, y: b, w: W - 2 * b, h: H - 2 * b - b * 0.5 };
  const map = photoToPrint(look, baked);
  const mark = shown.objects.find((o) => o.id === look.mark);
  const ink = TORN_INK[shown.genre ?? "noir"];
  const markPath = mark && !back ? (() => {
    const c = map(mark.box.x + mark.box.w / 2, mark.box.y + mark.box.h / 2);
    const a = map(mark.box.x, mark.box.y), z = map(mark.box.x + mark.box.w, mark.box.y + mark.box.h);
    const rx = Math.max(10, ((z.u - a.u) * photo.w) / 2 * 1.18), ry = Math.max(10, ((z.v - a.v) * photo.h) / 2 * 1.18);
    return inkPath(look.ink, photo.x + c.u * photo.w, photo.y + c.v * photo.h, Math.min(rx, photo.w * 0.48), Math.min(ry, photo.h * 0.48), look.seed % 97);
  })() : null;
  const p = shown.photo(look.photo);
  const fallback = !baked && p ? { href: p.source, x: photo.x - (look.frame.x / look.frame.w) * photo.w, y: photo.y - (look.frame.y / look.frame.h) * photo.h, w: photo.w / look.frame.w, h: photo.h / look.frame.h } : null;
  const outline = (i: number) => outlinePath(tear.pieces[i].outline, W, H, back);
  const hand = handType(theme);
  const size = Math.max(12, Math.min(W * 0.13, (W * 0.84) / Math.max(4, (writing ?? "").length * 0.55)));
  const svgW = v.w * W, svgH = v.h * H;
  return (
    <View style={{ width: svgW, height: svgH }} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Svg width={svgW} height={svgH} viewBox={vb}>
        <Defs>
          {pieces.map((i) => (
            <ClipPath key={i} id={`${uid}c${i}`}>
              <Path d={outline(i)} />
            </ClipPath>
          ))}
        </Defs>
        {/* Where it lies: its shadow, a little down and to the right. */}
        {shadow ? pieces.map((i) => <Path key={`s${i}`} d={outline(i)} fill="#000000" fillOpacity={0.26} transform={`translate(${W * 0.008} ${W * 0.014})`} />) : null}
        {pieces.map((i) => (
          <G key={i} clipPath={`url(#${uid}c${i})`}>
            <Rect x={0} y={0} width={W} height={H} fill={back ? PRINT.back : PRINT.border} />
            {back ? (
              <Path d={watermark(W, H)} stroke={PRINT.watermark} strokeWidth={0.7} strokeDasharray="10 5 2 5" />
            ) : (
              <>
                <Rect x={photo.x} y={photo.y} width={photo.w} height={photo.h} fill="#3A2E22" />
                {baked ? (
                  <SvgImage href={{ uri: baked.uri }} x={photo.x} y={photo.y} width={photo.w} height={photo.h} preserveAspectRatio="none" />
                ) : fallback ? (
                  <>
                    <SvgImage href={fallback.href} x={fallback.x} y={fallback.y} width={fallback.w} height={fallback.h} preserveAspectRatio="none" />
                    <Rect x={photo.x} y={photo.y} width={photo.w} height={photo.h} fill="#9A6A32" fillOpacity={0.36} />
                  </>
                ) : null}
                {markPath ? <Path d={markPath} stroke={ink} strokeWidth={Math.max(1.6, W * 0.011)} strokeOpacity={0.88} fill="none" strokeLinecap="round" strokeLinejoin="round" /> : null}
              </>
            )}
            {/* The paper's white core where it tore, on this piece's own torn edges. */}
            <Path d={tornPath(tear.pieces[i].outline, W, H, back)} stroke={CORE} strokeWidth={Math.max(1.4, W * 0.012)} fill="none" strokeLinejoin="round" />
          </G>
        ))}
        {taped && back ? tear.edges.map((e, k) => <Path key={`t${k}`} d={tapeAlong(e.path, W, H, k)} fill={TAPE} stroke={TAPE_EDGE} strokeWidth={0.6} />) : null}
      </Svg>
      {back && writing ? (
        // The writing, across the tears: centred where the first tear runs through it.
        <View style={[StyleSheet.absoluteFill, { left: -v.x * W, top: -v.y * H, width: W, height: H }]} pointerEvents="none">
          <Text
            style={[styles.writing, { fontFamily: hand.family, fontSize: size, lineHeight: Math.round(size * 1.3), color: PRINT.pencil, top: tear.writing.y * H - size * 0.75, width: W * 0.86, left: W * 0.07 }]}
            numberOfLines={2}
            adjustsFontSizeToFit
            allowFontScaling={false}
          >
            {writing}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

function watermark(w: number, h: number): string {
  let d = "";
  for (let y = -w; y < h + w; y += 14) d += `M0 ${y} L${w} ${y + w * 0.35}`;
  return d;
}

/** Short strips of tape laid across a tear on the back (mirrored, as the back is). */
function tapeAlong(path: readonly P[], w: number, h: number, k: number): string {
  let d = "";
  const at = [0.22, 0.58, 0.88].map((f) => Math.min(path.length - 2, Math.max(1, Math.round(f * (path.length - 1)) - (k % 2))));
  for (const i of at) {
    const a = path[i - 1], b = path[i + 1], c = path[i];
    const x = (1 - c.x) * w, y = c.y * h;
    // Across the tear: perpendicular to its run there.
    const dx = -(b.x - a.x) * w, dy = (b.y - a.y) * h, len = Math.hypot(dx, dy) || 1;
    const ux = dx / len, uy = dy / len, nx = -uy, ny = ux;
    const L = w * 0.075, T = w * 0.028;
    const pts = [[-L, -T], [L, -T], [L, T], [-L, T]].map(([s, t]) => `${(x + nx * s + ux * t).toFixed(2)} ${(y + ny * s + uy * t).toFixed(2)}`);
    d += `M${pts[0]} L${pts[1]} L${pts[2]} L${pts[3]} Z `;
  }
  return d;
}

/** A piece's box on the print (fractions), with a margin for its shadow. */
export function pieceBox(print: TornPrint, i: number, margin = 0.025): { x: number; y: number; w: number; h: number } {
  const o = print.pieces[i].outline;
  const x0 = Math.max(0, Math.min(...o.map((p) => p.x)) - margin), x1 = Math.min(1, Math.max(...o.map((p) => p.x)) + margin);
  const y0 = Math.max(0, Math.min(...o.map((p) => p.y)) - margin), y1 = Math.min(1, Math.max(...o.map((p) => p.y)) + margin);
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** A piece as a thing in hand: the piece itself fitted to `size`, a little askew. */
export const TornPiece = memo(function TornPiece({ look, size }: { look: TornLook; size: number }) {
  const print = tearPrint(look.seed, look.of);
  const i = look.piece ?? -1;
  const pieces = i >= 0 ? [i] : print.pieces.map((_, k) => k);
  const box = i >= 0 ? pieceBox(print, i) : { x: 0, y: 0, w: 1, h: 1 };
  // The print as wide as fits the piece's box in the square (its height assumed a print's, about square).
  const width = size / Math.max(box.w, box.h * 1.02);
  const tilt = ((look.seed + (i + 2) * 37) % 13) - 6;
  return (
    <View style={[styles.icon, { width: size, height: size }]} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View style={{ transform: [{ rotate: `${tilt}deg` }] }}>
        <TornArt look={look} pieces={pieces} width={width} view={box} taped={false} />
      </View>
    </View>
  );
});

/**
 * The print put back together: its front (the room, the ink on it, its tears closed), turned over by a tap to
 * its back (taped, the writing across the tears). In the casebook it's mounted like any snapshot; read up close, loose.
 */
export function TornSnapshot({ look, back, width, rotate = 0, flipped = false, turns = true, autoTurnAfter, style, testID }: {
  look: TornLook; back: string; width: number; rotate?: number; flipped?: boolean; turns?: boolean;
  /** Turns itself over to its back this long after it shows (ms): the moment it's whole. */
  autoTurnAfter?: number;
  style?: StyleProp<ViewStyle>; testID?: string;
}) {
  const theme = useModeTheme();
  const { reducedMotion } = useTheme();
  const feedback = useFeedback();
  const shown = useShown();
  const baked = useBaked("snapshot", shown.genre, tornCrop(shown, look));
  const all = useMemo(() => tearPrint(look.seed, look.of).pieces.map((_, i) => i), [look.seed, look.of]);
  const height = Math.round(width / printAspect(look, baked));
  const [over, setOver] = useState(flipped);
  const turn = useSharedValue(flipped ? 1 : 0);
  const frontStyle = useAnimatedStyle(() => ({ transform: [{ perspective: 900 }, { rotateY: `${turn.get() * 180}deg` }] }));
  const backStyle = useAnimatedStyle(() => ({ transform: [{ perspective: 900 }, { rotateY: `${turn.get() * 180 - 180}deg` }] }));
  const flip = () => {
    const next = !over;
    setOver(next);
    feedback.paper();
    turn.set(withTiming(next ? 1 : 0, { duration: reducedMotion ? 0 : 420 }));
  };
  useEffect(() => {
    if (autoTurnAfter === undefined) return;
    const t = setTimeout(() => {
      setOver(true);
      turn.set(withTiming(1, { duration: reducedMotion ? 0 : 520 }));
    }, autoTurnAfter);
    return () => clearTimeout(t);
  }, [autoTurnAfter, reducedMotion, turn]);
  const body = (
    <View style={{ width, height }}>
      <Animated.View style={[styles.face, softShadow(theme.ground), frontStyle]}>
        <TornArt look={look} pieces={all} width={width} shadow={false} />
      </Animated.View>
      <Animated.View style={[styles.face, softShadow(theme.ground), backStyle]}>
        <TornArt look={look} pieces={all} width={width} side="back" writing={back} taped shadow={false} />
      </Animated.View>
    </View>
  );
  const label = `Photograph, torn and taped back together. ${over ? `On the back: ${back}` : "Turn it over to read the back."}`;
  return (
    <View style={[{ transform: [{ rotate: `${rotate}deg` }] }, style]} testID={testID}>
      {turns ? (
        <Pressable onPress={flip} accessibilityRole="button" accessibilityLabel={label} accessibilityHint="Turns it over" testID={testID ? `${testID}-turn` : "torn-turn"}>
          {body}
        </Pressable>
      ) : (
        <View accessible accessibilityLabel={`Photograph, torn and taped back together. On the back: ${back}`}>{body}</View>
      )}
    </View>
  );
}

/** The item a photograph card belongs to, when it is a torn print (its look), else null. */
export function tornOfCard(shown: RoomShown, card: string | undefined): TornLook | null {
  if (!card) return null;
  return shown.items.find((i) => i.card === card && i.torn)?.torn ?? null;
}

const styles = StyleSheet.create({
  icon: { alignItems: "center", justifyContent: "center" },
  face: { position: "absolute", left: 0, top: 0, backfaceVisibility: "hidden" },
  writing: { position: "absolute", textAlign: "center", transform: [{ rotate: "-3deg" }] },
});
