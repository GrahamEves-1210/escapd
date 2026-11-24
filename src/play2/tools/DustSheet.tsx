// Dusting for prints: the smooth thing the brush was dragged onto, up close (its glaze, its brass, its
// bakelite or varnish, by what the room object is), a jar of powder and the brush lying by it. The player
// brushes with a finger: the brush comes to it, powder goes down where it passes, soft and patchy, and
// where it crosses the latent print the ridges catch it, a little more with every pass, until the print
// stands out whole (the code on the card: tools/prints.ts draws it). Then a strip of lifting tape comes
// to hand: drawn up over the print, pressed and peeled, it brings the print away and lays it on a lift
// card. That's the moment it's read (the card is in the casebook already). Light haptics as the brush goes;
// a snap as the tape seats.
//
// Black powder on a light surface (glass, a glaze, brass), grey on a dark one (bakelite, varnish, painted
// steel), as an examiner would; the lift card is white for the black and black for the grey. Reduced
// motion, or a screen reader's activate, shows it brushed and lifted at once.
import { useEffect, useMemo, useRef, useState } from "react";
import { PixelRatio, View } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import { Easing, ReduceMotion, useAnimatedReaction, useDerivedValue, useSharedValue, withDelay, withSequence, withTiming, type SharedValue } from "react-native-reanimated";
import {
  BlendColor, BlendMode, Blur, BlurMask, BlurStyle, Canvas, Circle, ClipOp, createPicture, Group, Image as SkImage, Line, LinearGradient, Oval, Paint, PaintStyle, Path, Picture,
  Rect, RoundedRect, Shadow, Skia, type SkImage as SkImageT, type SkPath, StrokeCap, StrokeJoin, TileMode, vec,
} from "@shopify/react-native-skia";
import { scheduleOnRN } from "react-native-worklets";
import { alpha } from "@/theme/payoff";

import { useShown } from "../shown";
import { ASPECT, LIFT_CARD, POWDER, powderFor, printArt, printLabel, surfaceOf, type Surface } from "./prints";
import type { SheetProps } from "./sheet";

export { LIFT_CARD, POWDER, powderFor, surfaceOf, type Surface } from "./prints";

const MATERIAL: Record<Surface, { stops: string[]; sheen: number; grain: "none" | "brushed" | "wood" | "speckle" }> = {
  glass: { stops: ["#C7D0D2", "#93A2A8", "#6E7D85"], sheen: 0.34, grain: "none" },
  ceramic: { stops: ["#EFE7D4", "#D9CDB2", "#B9AA8B"], sheen: 0.3, grain: "speckle" },
  brass: { stops: ["#EBCB80", "#C39446", "#80592A"], sheen: 0.3, grain: "brushed" },
  bakelite: { stops: ["#2B2426", "#191416", "#0C0A0B"], sheen: 0.16, grain: "none" },
  wood: { stops: ["#6A452A", "#4B2F1C", "#2E1C12"], sheen: 0.14, grain: "wood" },
  steel: { stops: ["#4A5753", "#36403D", "#212826"], sheen: 0.16, grain: "speckle" },
};

const TOP = 18;
/** The brush's head (its diameter: how wide a pass of powder is), and how near a pass must come to dust a spot. */
const HEAD = 40;
const REACH = 20;
/** Each pass leaves this much powder; passes overlap and build. */
const PASS = 0.3;
/** Brushed this much (each spot of the print gone over twice), the print stands out: the tape comes. */
const DEVELOPED = 0.72;
/** A pass is a stroke one way: a turn back (or this many points) starts the next. */
const PASS_POINTS = 14;

export function DustSheet({ text, title, width, shown, reduced, onRead, feedback, labels }: SheetProps) {
  // The thing it's lifted off: the room's one lift card says (puzzles/prints.ts).
  const room = useShown();
  const lift = room.cards.find((c) => c.reveal === "dust");
  const thing = room.objects.find((o) => o.id === lift?.object);
  const surface = surfaceOf(thing?.type);
  const powder = powderFor(surface);
  const mat = MATERIAL[surface];

  const pw = Math.min(width - 44, 330);
  const ph = Math.round(pw * 0.9);
  const ox = (width - pw) / 2;
  const sceneH = TOP + ph + 128;
  // The print: about half the panel wide, a little crooked (as a finger lands), a touch above the middle.
  const prW = Math.round(pw * 0.44);
  const prH = prW * ASPECT;
  const pcx = ox + pw * 0.5, pcy = TOP + ph * 0.47;
  const tilt = useMemo(() => ((text.length * 37 + text.charCodeAt(text.length - 1)) % 23 - 11) * (Math.PI / 180), [text]);
  const art = useMemo(() => printArt(text.trim(), prW), [text, prW]);
  const ridges = useMemo(() => (art ? Skia.Path.MakeFromSVGString(art.ridges) : null), [art]);
  const outline = useMemo(() => (art ? Skia.Path.MakeFromSVGString(art.outline) : null), [art]);
  const scar = useMemo(() => (art?.scar ? Skia.Path.MakeFromSVGString(art.scar) : null), [art]);
  const printAt = [{ translateX: pcx }, { translateY: pcy }, { rotate: tilt }, { translateX: -prW / 2 }, { translateY: -prH / 2 }];

  // Spots across the print (canvas points), each counting the passes that have gone over it.
  const samples = useMemo(() => {
    const out: number[] = [];
    const c = Math.cos(tilt), s = Math.sin(tilt);
    for (let j = 0; j < 11; j++) for (let i = 0; i < 9; i++) {
      const u = -0.85 + (1.7 * i) / 8, v = -1.0 + (2.0 * j) / 10;
      if (u * u / 0.8 + v * v > 1) continue;
      const x = (u * prW) / 2, y = (v * prH) / 2;
      out.push(pcx + x * c - y * s, pcy + x * s + y * c);
    }
    return out;
  }, [tilt, prW, prH, pcx, pcy]);

  // The passes so far (flat points; NaN, NaN starts the next pass), and how each spot has been gone over.
  const pts = useSharedValue<number[]>([]);
  const passes = useSharedValue<number[]>([]);
  const lastPass = useSharedValue<number[]>([]);
  const passNo = useSharedValue(0);
  const inPass = useSharedValue(0);
  const dir = useSharedValue({ x: 0, y: 0 });
  const last = useSharedValue({ x: 0, y: 0 });
  const travel = useSharedValue(0);
  // 0 brushing, 1 developed (the tape comes), 2 the tape seated and peeling, 3 lifted.
  const phase = useSharedValue(reduced ? 3 : 0);
  const devel = useSharedValue(reduced ? 1 : 0);
  // The brush: where its head is, and whether it's in hand.
  const rest = { x: ox + 52, y: TOP + ph + 66 };
  const bx = useSharedValue(rest.x);
  const by = useSharedValue(rest.y);
  const inHand = useSharedValue(0);
  // The tape: its centre's lift above its rest (0 resting .. 1 over the print), pressed, peeled; the card.
  const tapeRest = { x: ox + pw - 70, y: TOP + ph + 56 };
  const tape = useSharedValue(reduced ? 1 : 0);
  const pressed = useSharedValue(reduced ? 1 : 0);
  const peel = useSharedValue(reduced ? 1 : 0);
  const card = useSharedValue(reduced ? 1 : 0);
  const [done, setDone] = useState(reduced);

  // (Reveal gives the paper's rustle as it's read.)
  const lifted = () => {
    setDone(true);
    onRead();
  };
  // Brushed and lifted at once (reduced motion, a screen reader).
  const fill = () => {
    phase.set(3);
    devel.set(1);
    tape.set(1);
    pressed.set(1);
    peel.set(1);
    card.set(1);
    shown.set(1);
  };
  useEffect(() => {
    if (reduced) fill();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reduced]);

  const brushed = useRef(0);
  const tick = () => {
    const now = Date.now();
    if (now - brushed.current < 90) return;
    brushed.current = now;
    feedback.tick();
  };
  const developed = () => feedback.detent();
  const seated = () => feedback.snap();

  // The tape, pressed: a beat held down, then peeled, the lift card slid under it, and it's laid down.
  const t = (v: number, ms: number) => withTiming(v, { duration: ms, easing: Easing.inOut(Easing.quad), reduceMotion: ReduceMotion.Never });
  const press = () => {
    "worklet";
    phase.set(2);
    tape.set(t(1, 160));
    pressed.set(withSequence(t(1, 220), withDelay(120, t(1, 1))));
    peel.set(withDelay(420, t(1, 620)));
    card.set(withDelay(560, t(1, 520)));
    shown.set(withDelay(900, t(1, 300)));
    scheduleOnRN(seated);
  };

  const pan = usePanGesture({
    minDistance: 0,
    maxPointers: 1,
    testID: "v2-reveal-pan",
    onBegin: (e) => {
      "worklet";
      const p = phase.get();
      if (p === 0) {
        // The brush comes to the finger; a new pass begins.
        last.set({ x: e.x, y: e.y });
        dir.set({ x: 0, y: 0 });
        inPass.set(0);
        passNo.set(passNo.get() + 1);
        pts.modify((a) => {
          "worklet";
          a.push(NaN, NaN, e.x, e.y);
          return a;
        });
        const quick = { duration: 120, easing: Easing.out(Easing.quad), reduceMotion: ReduceMotion.Never };
        bx.set(withTiming(e.x, quick));
        by.set(withTiming(e.y, quick));
        inHand.set(withTiming(1, quick));
      }
    },
    onUpdate: (e) => {
      "worklet";
      const p = phase.get();
      if (p === 1) {
        // Drawing the tape up over the print.
        const reach = tapeRest.y - pcy;
        tape.set(Math.min(1, Math.max(0, -e.translationY / reach)));
        return;
      }
      if (p !== 0) return;
      const from = last.get();
      const dx = e.x - from.x, dy = e.y - from.y;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d < 3) return;
      last.set({ x: e.x, y: e.y });
      bx.set(e.x);
      by.set(e.y);
      // A turn back, or a long sweep, is a new pass: passes overlap and the powder builds.
      const was = dir.get();
      const back = was.x * dx + was.y * dy < 0;
      dir.set({ x: dx, y: dy });
      const n = inPass.get() + 1;
      if (back || n > PASS_POINTS) {
        inPass.set(0);
        passNo.set(passNo.get() + 1);
        pts.modify((a) => {
          "worklet";
          a.push(NaN, NaN, from.x, from.y, e.x, e.y);
          return a;
        });
      } else {
        inPass.set(n);
        pts.modify((a) => {
          "worklet";
          a.push(e.x, e.y);
          return a;
        });
      }
      // Which spots of the print this went over (once per pass).
      const id = passNo.get();
      const steps = Math.max(1, Math.ceil(d / 8));
      let twice = 0;
      const ns = samples.length / 2;
      // (Copied, counted and set back: the count must be in hand before the check below.)
      const was0 = passes.get();
      const c = was0.length === ns ? was0.slice() : new Array<number>(ns).fill(0);
      const prev = lastPass.get();
      const seen = prev.length === ns ? prev.slice() : new Array<number>(ns).fill(0);
      for (let k = 1; k <= steps; k++) {
        const x = from.x + (dx * k) / steps, y = from.y + (dy * k) / steps;
        for (let i = 0; i < ns; i++) {
          if (seen[i] === id) continue;
          const ex = samples[2 * i] - x, ey = samples[2 * i + 1] - y;
          if (ex * ex + ey * ey < REACH * REACH) {
            seen[i] = id;
            c[i] += 1;
          }
        }
      }
      for (let i = 0; i < ns; i++) if (c[i] >= 2) twice++;
      passes.set(c);
      lastPass.set(seen);
      const far = travel.get() + d;
      if (far > 34) {
        travel.set(0);
        scheduleOnRN(tick);
      } else travel.set(far);
      if (ns > 0 && twice / ns >= DEVELOPED) {
        // It stands out whole: the brush goes back to the jar, the tape comes to hand.
        phase.set(1);
        devel.set(t(1, 520));
        inHand.set(t(0, 260));
        bx.set(t(rest.x, 420));
        by.set(t(rest.y, 420));
        scheduleOnRN(developed);
      }
    },
    onFinalize: () => {
      "worklet";
      if (phase.get() === 1) {
        if (tape.get() >= 0.72) press();
        else tape.set(t(0, 260));
      } else if (phase.get() === 0) {
        inHand.set(withTiming(0.55, { duration: 200, reduceMotion: ReduceMotion.Never }));
      }
    },
  });
  // Once peeled and laid on its card, it's read.
  useAnimatedReaction(() => card.get() >= 1 && phase.get() === 2, (now, before) => {
    if (now && !before) {
      phase.set(3);
      scheduleOnRN(lifted);
    }
  });

  // The powder: every pass drawn on its own, so passes over the same place build up.
  const dust = useDerivedValue(() => {
    return createPicture((canvas) => {
      const paint = Skia.Paint();
      paint.setColor(Skia.Color("#FFFFFF"));
      paint.setAlphaf(PASS);
      paint.setStyle(PaintStyle.Stroke);
      paint.setStrokeWidth(HEAD);
      paint.setStrokeCap(StrokeCap.Round);
      paint.setStrokeJoin(StrokeJoin.Round);
      const p = pts.get();
      let b = Skia.PathBuilder.Make();
      let open = false;
      for (let i = 0; i < p.length; i += 2) {
        if (Number.isNaN(p[i])) {
          if (open) canvas.drawPath(b.detach(), paint);
          b = Skia.PathBuilder.Make();
          open = false;
        } else if (open) b.lineTo(p[i], p[i + 1]);
        else {
          b.moveTo(p[i], p[i + 1]);
          b.lineTo(p[i] + 0.5, p[i + 1] + 0.5);
          open = true;
        }
      }
      if (open) canvas.drawPath(b.detach(), paint);
    });
  });

  const brushAt = useDerivedValue(() => [{ translateX: bx.get() }, { translateY: by.get() }]);
  const brushTilt = useDerivedValue(() => [{ rotate: -0.65 + 0.25 * inHand.get() }]);
  const residue = useDerivedValue(() => 1 - 0.72 * peel.get());
  // The tape: from its rest up over the print; peeled, it lifts a little and casts a longer shadow.
  const tapeAt = useDerivedValue(() => {
    const k = tape.get();
    const lift = peel.get() * (1 - card.get()) * 14;
    // (Lying by the jar it's a short strip on its tab; drawn up, it's laid full length over the print.)
    return [{ translateX: tapeRest.x + (pcx - tapeRest.x) * k }, { translateY: tapeRest.y + (pcy - tapeRest.y) * k - lift }, { rotate: tilt * k }, { scale: 0.42 + 0.58 * k }];
  });
  const onTape = useDerivedValue(() => peel.get());
  const tapeGloss = useDerivedValue(() => 0.18 + 0.22 * pressed.get());
  const cardAt = useDerivedValue(() => [{ translateY: (1 - card.get()) * (ph * 0.9) }]);
  const cardOpacity = useDerivedValue(() => Math.min(1, card.get() * 2.5));
  const tapeShown = useDerivedValue(() => (phase.get() >= 1 ? 1 : 0));
  const jarAt = { x: rest.x - 8, y: rest.y + 18 };

  const ground = useMemo(
    () => paintGround(mat, pw, ph, { ox, top: TOP, pcx, pcy, prW, prH, tilt }, ridges, outline, art ? art.stroke * 1.12 : 1, powder === "black" ? "#000000" : "#FFFFFF"),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [surface, pw, ph, ox, pcx, pcy, prW, prH, tilt, ridges, outline],
  );
  const ink = POWDER[powder];
  const panel = Skia.RRectXY(Skia.XYWHRect(ox, TOP, pw, ph), 20, 20);
  const tw = prW * 1.24, th = prH * 1.14;
  const cw = prW * 1.62, ch = prH * 1.36;

  const theRidges = (color: string, op: number | SharedValue<number>) =>
    ridges && outline && art ? (
      <Group opacity={op}>
        <Group layer clip={outline}>
        <Path path={ridges} style="stroke" strokeWidth={art.stroke * 1.12} strokeCap="round" strokeJoin="round" color={color} />
        {scar ? <Path path={scar} style="stroke" strokeWidth={art.scarWidth!} strokeCap="round" color={color} blendMode="dstOut" /> : null}
        {art.pit ? <Circle cx={art.pit.x} cy={art.pit.y} r={art.pit.r} color={color} blendMode="dstOut" /> : null}
        </Group>
      </Group>
    ) : null;

  const label = done && art ? `${title}: ${printLabel(text)}` : labels.label;
  return (
    <GestureDetector gesture={pan}>
      <View
        style={{ width, height: sceneH }}
        accessible
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityActions={[{ name: "activate", label: "Dust for the print and lift it" }]}
        onAccessibilityAction={() => {
          if (done) return;
          fill();
          lifted();
        }}
        testID="v2-reveal-page"
      >
        <Canvas style={{ width, height: sceneH }} pointerEvents="none">
          {/* The surface, up close. */}
          <Group clip={panel}>
            {/* The surface up close, the faint latent print on it (painted once: tools/DustSheet ground). */}
            {ground ? <SkImage image={ground} x={ox} y={TOP} width={pw} height={ph} fit="fill" /> : null}
            {/* Powder where the brush has been. */}
            <Group layer={<Paint><BlendColor color={ink} mode="srcIn" /><Blur blur={6} /></Paint>} opacity={0.42}>
              <Picture picture={dust} />
            </Group>
            {/* The ridges catch it: where brushed, more with every pass; whole once it's developed; a ghost once lifted. */}
            <Group layer opacity={residue}>
              <Group transform={printAt}>{theRidges(ink, 1)}</Group>
              <Group layer={<Paint blendMode="dstIn"><Blur blur={3} /></Paint>}>
                <Picture picture={dust} />
                <Rect x={0} y={0} width={width} height={sceneH} color="#FFFFFF" opacity={devel} />
              </Group>
            </Group>
            {/* The lift card, slid in under the tape as it's peeled. */}
            <Group transform={cardAt} opacity={cardOpacity}>
              <RoundedRect x={pcx - cw / 2} y={pcy - ch / 2} width={cw} height={ch} r={4} color={LIFT_CARD[powder]}>
                <Shadow dx={0} dy={6} blur={12} color={alpha("#000000", 0.45)} />
              </RoundedRect>
              <Rect x={pcx - cw / 2 + 10} y={pcy + ch / 2 - 16} width={cw - 20} height={1} color={alpha(powder === "black" ? "#1B1716" : "#DAD6CC", 0.35)} />
            </Group>
          </Group>
          <RoundedRect x={ox} y={TOP} width={pw} height={ph} r={20} style="stroke" strokeWidth={1.5} color="rgba(0,0,0,0.35)" />

          {/* The jar of powder, its lid off. */}
          <Group>
            <Oval x={jarAt.x - 30} y={jarAt.y + 20} width={60} height={14} color={alpha("#000000", 0.4)}>
              <BlurMask blur={5} style="normal" />
            </Oval>
            <RoundedRect x={jarAt.x - 24} y={jarAt.y - 18} width={48} height={44} r={9}>
              <LinearGradient start={vec(jarAt.x - 24, 0)} end={vec(jarAt.x + 24, 0)} colors={["#8F9A9C", "#D7DEDF", "#9AA5A7", "#6B7577"]} positions={[0, 0.3, 0.6, 1]} />
            </RoundedRect>
            <RoundedRect x={jarAt.x - 21} y={jarAt.y - 4} width={42} height={27} r={7} color={ink} opacity={0.9} />
            <Oval x={jarAt.x - 24} y={jarAt.y - 24} width={48} height={12} color="#5D6668" />
            <Oval x={jarAt.x - 20} y={jarAt.y - 22} width={40} height={8} color={ink} />
          </Group>

          {/* The lifting tape: a clear strip with a paper tab, off its roll; drawn up over the print. */}
          <Group opacity={tapeShown} transform={tapeAt}>
            <RoundedRect x={-tw / 2 + 4} y={-th / 2 + 8} width={tw} height={th} r={3} color={alpha("#000000", 0.32)}>
              <BlurMask blur={6} style="normal" />
            </RoundedRect>
            <Group opacity={onTape}>
              <Group transform={[{ translateX: -prW / 2 }, { translateY: -prH / 2 }]}>{theRidges(ink, 1)}</Group>
            </Group>
            <RoundedRect x={-tw / 2} y={-th / 2} width={tw} height={th} r={2} color="rgba(236, 240, 236, 0.16)" />
            <Rect x={-tw / 2} y={-th / 2} width={tw} height={th} opacity={tapeGloss}>
              <LinearGradient start={vec(-tw / 2, -th / 2)} end={vec(tw / 2, th / 2)} colors={["rgba(255,255,255,0)", "rgba(255,255,255,0.9)", "rgba(255,255,255,0)"]} positions={[0.25, 0.4, 0.55]} />
            </Rect>
            <RoundedRect x={-tw / 2} y={-th / 2} width={tw} height={th} r={2} style="stroke" strokeWidth={1} color="rgba(255,255,255,0.45)" />
            {/* The tab: a fold of paper to hold it by. */}
            <Rect x={-tw / 2} y={th / 2 - 2} width={tw} height={20} color="#E9E1CF" />
            <Line p1={vec(-tw / 2 + 8, th / 2 + 9)} p2={vec(tw / 2 - 8, th / 2 + 9)} color="rgba(60,48,40,0.25)" strokeWidth={1} />
          </Group>

          {/* The brush: a round head of fine fibre, a brass ferrule, a black handle up and away from the finger. */}
          <Group transform={brushAt}>
            <Group transform={brushTilt}>
              <RoundedRect x={-5} y={-HEAD / 2 - 112} width={10} height={86} r={5}>
                <LinearGradient start={vec(-5, 0)} end={vec(5, 0)} colors={["#2A2224", "#5A4D50", "#1A1416"]} />
              </RoundedRect>
              <RoundedRect x={-7} y={-HEAD / 2 - 30} width={14} height={20} r={3}>
                <LinearGradient start={vec(-7, 0)} end={vec(7, 0)} colors={["#8A6328", "#F0CF84", "#9C7230"]} />
              </RoundedRect>
              <Fibres head={HEAD} color={powder === "black" ? "#2C2627" : "#BDB8AE"} />
            </Group>
          </Group>
        </Canvas>
      </View>
    </GestureDetector>
  );
}

/**
 * The surface, up close, painted once into an image (it never changes as the brush goes): the material's
 * gradient, its own texture (brushed metal, wood grain, a fine speckle; glass and bakelite plain), the lamp's
 * sheen, the faintest trace of the latent print, and a vignette so the edges fall away.
 */
function paintGround(
  mat: (typeof MATERIAL)[Surface], pw: number, ph: number,
  at: { ox: number; top: number; pcx: number; pcy: number; prW: number; prH: number; tilt: number },
  ridges: SkPath | null, outline: SkPath | null, stroke: number, latent: string,
): SkImageT | null {
  const k = Math.min(3, PixelRatio.get());
  const surf = Skia.Surface.Make(Math.ceil(pw * k), Math.ceil(ph * k));
  if (!surf) return null;
  const c = surf.getCanvas();
  c.scale(k, k);
  const all = Skia.XYWHRect(0, 0, pw, ph);
  const base = Skia.Paint();
  base.setShader(Skia.Shader.MakeLinearGradient(vec(0, 0), vec(pw * 0.7, ph), mat.stops.map((x) => Skia.Color(x)), null, TileMode.Clamp));
  c.drawRect(all, base);
  if (mat.grain !== "none") {
    const f = mat.grain === "brushed" ? [0.9, 0.012] : mat.grain === "wood" ? [0.008, 0.16] : [0.8, 0.8];
    const g = Skia.Paint();
    g.setShader(Skia.Shader.MakeFractalNoise(f[1], f[0], 3, 4, 0, 0));
    g.setBlendMode(BlendMode.Overlay);
    g.setAlphaf(mat.grain === "speckle" ? 0.12 : mat.grain === "brushed" ? 0.22 : 0.3);
    c.drawRect(all, g);
  }
  // A broad sheen from the lamp, and a thin hard one.
  const sheen = Skia.Paint();
  sheen.setShader(Skia.Shader.MakeLinearGradient(vec(pw * 0.1, 0), vec(pw * 0.6, ph * 0.8),
    [Skia.Color("rgba(255,255,255,0)"), Skia.Color("rgba(255,255,255,0.55)"), Skia.Color("rgba(255,255,255,0)")], [0.2, 0.42, 0.62], TileMode.Clamp));
  sheen.setAlphaf(mat.sheen);
  c.drawRect(all, sheen);
  const glint = Skia.Paint();
  glint.setColor(Skia.Color(alpha("#FFFFFF", mat.sheen * 0.7)));
  glint.setStyle(PaintStyle.Stroke);
  glint.setStrokeWidth(3);
  glint.setMaskFilter(Skia.MaskFilter.MakeBlur(BlurStyle.Normal, 2, true));
  c.drawLine(pw * 0.62, -4, pw * 1.02, ph * 0.55, glint);
  // The latent print: only the faintest sheen of it, at this angle.
  if (ridges && outline) {
    c.save();
    c.translate(at.pcx - at.ox, at.pcy - at.top);
    c.rotate((at.tilt * 180) / Math.PI, 0, 0);
    c.translate(-at.prW / 2, -at.prH / 2);
    c.clipPath(outline, ClipOp.Intersect, true);
    const r = Skia.Paint();
    r.setColor(Skia.Color(latent));
    r.setAlphaf(0.022);
    r.setStyle(PaintStyle.Stroke);
    r.setStrokeWidth(stroke);
    r.setStrokeCap(StrokeCap.Round);
    r.setStrokeJoin(StrokeJoin.Round);
    c.drawPath(ridges, r);
    c.restore();
  }
  const vignette = Skia.Paint();
  vignette.setShader(Skia.Shader.MakeRadialGradient(vec(at.pcx - at.ox, at.pcy - at.top), pw * 0.78,
    [Skia.Color("rgba(0,0,0,0)"), Skia.Color("rgba(0,0,0,0.42)")], [0.55, 1], TileMode.Clamp));
  c.drawRect(all, vignette);
  surf.flush();
  return surf.makeImageSnapshot();
}

/** The brush's head: fine fibres splayed from the ferrule, dense and soft. */
function Fibres({ head, color }: { head: number; color: string }) {
  const fibres = useMemo(() => {
    const b = Skia.PathBuilder.Make();
    for (let i = 0; i < 46; i++) {
      const a = Math.PI * (0.12 + (0.76 * i) / 45);
      const r = head * (0.42 + ((i * 37) % 11) / 60);
      b.moveTo(((i % 7) - 3) * 1.2, -head / 2 - 12);
      b.quadTo(Math.cos(a) * r * 0.4, -head * 0.1, -Math.cos(a) * r, Math.sin(a) * r * 0.55 - head * 0.05);
    }
    return b.detach();
  }, [head]);
  return (
    <Group>
      <Circle cx={0} cy={-2} r={head / 2} color={alpha(color, 0.55)}>
        <BlurMask blur={5} style="normal" />
      </Circle>
      <Path path={fibres} style="stroke" strokeWidth={1.1} color={color} opacity={0.75} />
      <Circle cx={-6} cy={-8} r={head / 3.4} color="rgba(255,255,255,0.12)">
        <BlurMask blur={6} style="normal" />
      </Circle>
    </Group>
  );
}
