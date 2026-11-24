// Fingerprints in the casebook (the shared core's puzzles/prints.ts): drawn, never written.
//
//   The lift: the print brought away on tape off the thing it was dusted on, pressed onto a lift card (white
//     under black powder, black under grey: tools/prints.ts), the tape's gloss over it.
//   A print on file: a crime scene's ten-print card (a buff form, the suspect's name typed on it, the right
//     index rolled large in its box and the hand's other fingers small beside it), or a noir room's labelled
//     thing (a calling card, a coaster, a luggage tag, a cloakroom ticket) with a name on it, a number in
//     pencil and somebody's inky print where they held it.
//
// Every one of them opens the comparison: the lift and a print on file side by side under the lamp, the
// prints on file to step between below. Nothing says which matches: the player looks. A screen reader hears
// each print's pattern and its mark (tools/prints.ts printLabel).
import { createContext, memo, useContext, useId, useMemo, useState, type ReactNode } from "react";
import { Modal, Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import Svg, { Circle, ClipPath, Defs, Ellipse, G, Line, LinearGradient, Path, Rect, Stop } from "react-native-svg";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { ObjectDef } from "@/engine/v2";
import { LETTER_FONT } from "@/theme/payoff";
import { CloseStud } from "../hud/Table";
import { useShown } from "../shown";
import { ASPECT, LIFT_CARD, POWDER, powderFor, printArt, printLabel, surfaceOf } from "../tools/prints";
import type { HandType, JournalPalette } from "./palette";
import { softShadow } from "./Paper";

/** What a print on file is drawn on, by its title (the room's word for it, copy.ts PRINT_COPY). */
export type PrintThing = "tenprint" | "calling" | "coaster" | "tag" | "ticket";

export type PrintCardInfo =
  | { kind: "lift"; code: string; object?: string }
  | { kind: "file"; code: string; name: string; between: string[]; thing: PrintThing };

interface CardLike { id: string; title: string; text: string }

/** A card that is a print (the lift, or a print on file), or null. */
export function printCardOf(card: CardLike, def: { look?: string; reveal?: string; object?: string } | undefined, genre: string | null): PrintCardInfo | null {
  if (def?.reveal === "dust") return { kind: "lift", code: card.text.trim(), object: def.object };
  if (def?.look !== "prints") return null;
  const lines = card.text.split("\n").map((l) => l.trim()).filter((l) => l.length > 0);
  if (lines.length < 2) return null;
  const t = card.title;
  const thing: PrintThing = /ten-?print|fingerprint|record/i.test(t) ? "tenprint"
    : /calling|visiting|business/i.test(t) ? "calling"
    : /coaster|beer ?mat/i.test(t) ? "coaster"
    : /\btag\b|label/i.test(t) ? "tag"
    : /ticket|stub|cloak|check/i.test(t) ? "ticket"
    : genre === "crime_scene" ? "tenprint" : "calling";
  return { kind: "file", code: lines[lines.length - 1], name: lines[0], between: lines.slice(1, -1), thing };
}

/** The cards found so far (the casebook's "What I found"), so a print can be set beside the others. */
export const FoundPrints = createContext<readonly CardLike[]>([]);

/** The prints drawn at one size and scaled (stroke and all) to any: one tracing per print. */
const TRACED = 100;

/** One print as an impression: its ridges in `ink`, clipped to the fingertip; a scar or a break in `ground`. */
export const Impression = memo(function Impression({ code, width, ink, ground, opacity = 1, weight = 1 }: {
  code: string; width: number; ink: string; ground: string; opacity?: number; weight?: number;
}) {
  const id = `tip${useId().replace(/[^A-Za-z0-9]/g, "")}`;
  const art = useMemo(() => printArt(code, TRACED), [code]);
  if (!art) return null;
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
    <Svg width={width} height={width * ASPECT} viewBox={`0 0 ${art.w} ${art.h}`}>
      <Defs>
        <ClipPath id={id}><Path d={art.outline} /></ClipPath>
      </Defs>
      <G clipPath={`url(#${id})`} opacity={opacity}>
        <Path d={art.ridges} fill="none" stroke={ink} strokeWidth={art.stroke * weight} strokeLinecap="round" strokeLinejoin="round" />
        {art.scar ? <Path d={art.scar} fill="none" stroke={ground} strokeWidth={art.scarWidth} strokeLinecap="round" /> : null}
        {art.pit ? <Circle cx={art.pit.x} cy={art.pit.y} r={art.pit.r} fill={ground} /> : null}
      </G>
    </Svg>
    </View>
  );
});

/** The hand's other fingers on a ten-print card: small rolled impressions, ridges arching over a core. */
const Rolled = memo(function Rolled({ size, seed, ink }: { size: number; seed: number; ink: string }) {
  const id = `roll${useId().replace(/[^A-Za-z0-9]/g, "")}`;
  const h = size * ASPECT;
  const d = useMemo(() => {
    const out: string[] = [];
    const cx = size * (0.44 + ((seed * 37) % 13) / 100), cy = h * 0.46;
    for (let k = 1; k <= 9; k++) {
      const rx = k * size * 0.06, ry = k * h * 0.055;
      // An arch over the core, its legs running down and out to the sides.
      out.push(`M${cx - rx} ${cy + ry * 0.7} C${cx - rx} ${cy - ry * 1.2} ${cx + rx} ${cy - ry * 1.2} ${cx + rx} ${cy + ry * 0.7}`);
    }
    for (let k = 0; k < 4; k++) out.push(`M0 ${h * (0.78 + k * 0.06)} Q${size / 2} ${h * (0.72 + k * 0.06)} ${size} ${h * (0.79 + k * 0.06)}`);
    return out.join("");
  }, [size, h, seed]);
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
    <Svg width={size} height={h}>
      <Defs><ClipPath id={id}><Ellipse cx={size / 2} cy={h / 2} rx={size * 0.46} ry={h * 0.48} /></ClipPath></Defs>
      <G clipPath={`url(#${id})`} opacity={0.42}>
        <Path d={d} fill="none" stroke={ink} strokeWidth={Math.max(0.8, size * 0.035)} strokeLinecap="round" />
      </G>
    </Svg>
    </View>
  );
});

// Ink and paper.
const FORM = { card: "#EEE6D1", rule: "#5E6B63", ink: "#1E1B1D", type: "#25211F" } as const;
const PENCIL = "#5F5A55";
const SOOT = "#221D20";
const THING: Record<Exclude<PrintThing, "tenprint">, { paper: string; edge: string; print: string }> = {
  calling: { paper: "#F1EADB", edge: "#CDBF9F", print: SOOT },
  coaster: { paper: "#D8C6A2", edge: "#6E2B3A", print: SOOT },
  tag: { paper: "#D9B978", edge: "#A9894A", print: SOOT },
  ticket: { paper: "#C7CFB4", edge: "#8C987B", print: SOOT },
};

/** The lift's powder and card, by what it came off. */
function liftColours(objects: readonly ObjectDef[], object: string | undefined) {
  const powder = powderFor(surfaceOf(objects.find((o) => o.id === object)?.type));
  return { ink: POWDER[powder], card: LIFT_CARD[powder] };
}

/** A small seeded tilt (degrees) for a thing on the page. */
const lean = (code: string, max: number) => ((code.length * 31 + code.charCodeAt(code.length - 1) * 7) % 21 - 10) / 10 * max;

/** For a screen reader: the card, the name on it, what's pencilled there, and the print. */
function spoken(info: PrintCardInfo, title: string): string {
  return info.kind === "lift" ? `${title}: ${printLabel(info.code)}` : `${title}, ${[info.name, ...info.between].join(", ")}: ${printLabel(info.code)}`;
}

// ---------------------------------------------------------------------------
// The things themselves
// ---------------------------------------------------------------------------

/** The lift: a card, the print on it under a strip of clear tape. */
export function LiftCard({ code, object, width }: { code: string; object?: string; width: number }) {
  const { objects } = useShown();
  const c = liftColours(objects, object);
  const h = Math.round(width * 0.72);
  const pw = Math.round(h * 0.6);
  const tw = pw * 1.34, th = pw * ASPECT * 1.1;
  const dark = c.card === LIFT_CARD.grey;
  return (
    <View style={[{ width, height: h, backgroundColor: c.card, borderRadius: 3 }, softShadow("rgba(0,0,0,0.5)")]}>
      <View style={[styles.center, { top: (h - pw * ASPECT) / 2 - h * 0.04, left: width * 0.38 - pw / 2 }]}>
        <Impression code={code} width={pw} ink={c.ink} ground={c.card} opacity={0.94} />
      </View>
      <Svg width={width} height={h} style={StyleSheet.absoluteFill} pointerEvents="none">
        <Defs>
          <LinearGradient id="liftgloss" x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0.25" stopColor="#FFFFFF" stopOpacity="0" />
            <Stop offset="0.42" stopColor="#FFFFFF" stopOpacity={dark ? 0.16 : 0.5} />
            <Stop offset="0.56" stopColor="#FFFFFF" stopOpacity="0" />
          </LinearGradient>
        </Defs>
        {/* The tape, a shade off the card, its gloss and its edge. */}
        <G transform={`rotate(${lean(code, 2.5)} ${width * 0.38} ${h * 0.46})`}>
          <Rect x={width * 0.38 - tw / 2} y={h * 0.46 - th / 2} width={tw} height={th} fill={dark ? "#FFFFFF" : "#C8D2CE"} fillOpacity={dark ? 0.05 : 0.16} />
          <Rect x={width * 0.38 - tw / 2} y={h * 0.46 - th / 2} width={tw} height={th} fill="url(#liftgloss)" />
          <Rect x={width * 0.38 - tw / 2} y={h * 0.46 - th / 2} width={tw} height={th} fill="none" stroke={dark ? "#FFFFFF" : "#7C8682"} strokeOpacity={0.3} strokeWidth={0.8} />
        </G>
        {/* Where the examiner writes it up: ruled, left blank. */}
        {[0.42, 0.58, 0.74].map((y) => (
          <Line key={y} x1={width * 0.72} x2={width * 0.94} y1={h * y} y2={h * y} stroke={dark ? "#DAD6CC" : "#5E6B63"} strokeOpacity={0.35} strokeWidth={0.8} />
        ))}
      </Svg>
    </View>
  );
}

/** A ten-print card: the form's boxes, the name typed in, the right index rolled large and the others small. */
export function TenPrintCard({ code, name, width }: { code: string; name: string; width: number }) {
  const pad = 10, gap = 8, label = 11, edge = 8;
  const inner = width - pad * 2;
  // The index's box, half the card, and the hand's other four in two rows beside it, as tall as it.
  const bigBox = Math.round(inner * 0.5);
  const big = bigBox - edge;
  const bigH = big * ASPECT + label + edge;
  const smallBox = Math.floor((inner - bigBox - gap - 6) / 2);
  const small = Math.floor(Math.min(smallBox - edge, ((bigH - 6) / 2 - label - edge) / ASPECT));
  const seed = Number(code.split(" ").pop()) || 1;
  const box = (text: string, w: number, h: number, art: ReactNode) => (
    <View style={[styles.formBox, { width: w, height: h, borderColor: FORM.rule }]}>
      <Text style={styles.formLabel} allowFontScaling={false}>{text}</Text>
      <View style={styles.formArt}>{art}</View>
    </View>
  );
  return (
    <View style={[{ width, backgroundColor: FORM.card, padding: pad, borderRadius: 2 }, softShadow("rgba(0,0,0,0.35)")]}>
      <View style={[styles.nameRow, { borderBottomColor: FORM.rule }]}>
        <Text style={[styles.typed, { color: FORM.type }]} numberOfLines={1}>{name.toUpperCase()}</Text>
      </View>
      <View style={[styles.formRow, { gap }]}>
        {box("2. R. INDEX", bigBox, bigH, <Impression code={code} width={big} ink={FORM.ink} ground={FORM.card} opacity={0.9} />)}
        <View style={[styles.formSmalls, { width: smallBox * 2 + 6, height: bigH }]}>
          {["1. R. THUMB", "3. R. MIDDLE", "4. R. RING", "5. R. LITTLE"].map((l, k) => (
            <View key={l}>{box(l, smallBox, (bigH - 6) / 2, <Rolled size={small} seed={seed + k * 7} ink={FORM.ink} />)}</View>
          ))}
        </View>
      </View>
    </View>
  );
}

/** A labelled thing in a noir room with somebody's print on it: a calling card, a coaster, a tag, a ticket. */
export function PrintedThing({ info, width, hand }: { info: Extract<PrintCardInfo, { kind: "file" }>; width: number; hand: HandType }) {
  const kind = info.thing === "tenprint" ? "calling" : info.thing;
  const t = THING[kind];
  const round = kind === "coaster";
  const w = round ? Math.round(width * 0.78) : width;
  const h = round ? w : kind === "tag" ? Math.round(width * 0.56) : kind === "ticket" ? Math.round(width * 0.5) : Math.round(width * 0.57);
  const pw = Math.round(h * (round ? 0.34 : kind === "calling" ? 0.52 : 0.5));
  const tilt = lean(info.code, 14);
  const name = (
    <Text style={[kind === "calling" ? styles.engraved : [hand.title, styles.inked], { color: kind === "calling" ? "#2A2326" : "#1F2440" }]} numberOfLines={1}>
      {info.name}
    </Text>
  );
  return (
    <View style={{ width: w, height: h }}>
      <Svg width={w} height={h} style={StyleSheet.absoluteFill}>
        {round ? (
          <>
            <Circle cx={w / 2} cy={h / 2} r={w / 2 - 1} fill={t.paper} />
            <Circle cx={w / 2} cy={h / 2} r={w / 2 - 7} fill="none" stroke={t.edge} strokeWidth={2.4} />
            <Circle cx={w / 2} cy={h / 2} r={w / 2 - 12} fill="none" stroke={t.edge} strokeWidth={0.9} />
          </>
        ) : kind === "tag" ? (
          <>
            <Path d={`M${h * 0.32} 0 L${w} 0 L${w} ${h} L${h * 0.32} ${h} L0 ${h * 0.68} L0 ${h * 0.32} Z`} fill={t.paper} />
            <Circle cx={h * 0.26} cy={h / 2} r={h * 0.1} fill="#E9D9AE" stroke={t.edge} strokeWidth={1.5} />
            <Circle cx={h * 0.26} cy={h / 2} r={h * 0.045} fill="#3A2E24" />
            <Path d={`M${h * 0.26} ${h / 2} C${h * 0.05} ${h * 0.2} ${-h * 0.05} ${h * 0.1} ${-h * 0.1} ${-h * 0.05}`} stroke="#8C7350" strokeWidth={1.6} fill="none" />
          </>
        ) : kind === "ticket" ? (
          <>
            <Rect x={0} y={0} width={w} height={h} fill={t.paper} />
            {Array.from({ length: Math.floor(h / 9) }, (_, k) => <Circle key={k} cx={w * 0.22} cy={6 + k * 9} r={1.6} fill="#2A2326" fillOpacity={0.5} />)}
            <Rect x={6} y={6} width={w - 12} height={h - 12} fill="none" stroke={t.edge} strokeWidth={1} />
          </>
        ) : (
          <Rect x={0} y={0} width={w} height={h} rx={2} fill={t.paper} stroke={t.edge} strokeWidth={0.6} />
        )}
      </Svg>
      <View style={[styles.thingWords, round ? { top: h * 0.3, left: w * 0.14, right: w * 0.14 } : kind === "calling" ? { top: h * 0.3, left: w * 0.3, right: 12 } : { top: h * 0.16, left: kind === "tag" ? h * 0.5 : w * 0.28, right: 10 }]}>
        {name}
        {kind === "calling" ? null : info.between.map((l, k) => (
          <Text key={k} style={[hand.body, styles.pencil, { color: PENCIL }]}>{l}</Text>
        ))}
      </View>
      {/* A calling card's number is pencilled in its corner, under the engraved name. */}
      {kind === "calling" ? (
        <View style={[styles.thingWords, { right: 14, bottom: 8, alignItems: "flex-end" }]}>
          {info.between.map((l, k) => <Text key={k} style={[hand.body, styles.pencil, { color: PENCIL }]}>{l}</Text>)}
        </View>
      ) : null}
      {/* Somebody's print where they held it, in what was on their fingers. */}
      <View style={[styles.center, { transform: [{ rotate: `${tilt}deg` }], ...(round ? { left: w * 0.5, top: h * 0.4 } : kind === "calling" ? { left: w * 0.07, top: h * 0.12 } : { right: w * 0.06, top: h * 0.1 }) }]}>
        <Impression code={info.code} width={pw} ink={t.print} ground={t.paper} opacity={0.82} />
      </View>
    </View>
  );
}

// ---------------------------------------------------------------------------
// In the casebook
// ---------------------------------------------------------------------------

/** A print card on the casebook's page: the thing, tilted a little; pressed, it opens the comparison. */
export function PrintCard({ card, info, hand, large = false, testID }: { card: CardLike; info: PrintCardInfo; palette: JournalPalette; hand: HandType; large?: boolean; testID?: string }) {
  const [comparing, setComparing] = useState(false);
  const w = large ? 280 : info.kind === "lift" ? 210 : info.thing === "tenprint" ? 270 : 240;
  const rot = lean(info.code, 2.2);
  return (
    <View style={styles.row} testID={testID}>
      <Pressable
        onPress={() => setComparing(true)}
        accessibilityRole="button"
        accessibilityLabel={spoken(info, card.title)}
        accessibilityHint="Sets it beside the other prints"
        testID={`print-card-${card.id}`}
        style={{ transform: [{ rotate: `${rot}deg` }] }}
      >
        <Drawn info={info} width={w} hand={hand} />
      </Pressable>
      {comparing ? <Compare start={card} hand={hand} onClose={() => setComparing(false)} /> : null}
    </View>
  );
}

function Drawn({ info, width, hand }: { info: PrintCardInfo; width: number; hand: HandType }) {
  if (info.kind === "lift") return <LiftCard code={info.code} object={info.object} width={width} />;
  if (info.thing === "tenprint") return <TenPrintCard code={info.code} name={info.name} width={width} />;
  return <PrintedThing info={info} width={width} hand={hand} />;
}

/**
 * The comparison: the lift and one print on file side by side, each large under the lamp (the lift on its
 * card, the other on its own paper), and the prints on file to step between below, each by the name on it.
 */
function Compare({ start, hand, onClose }: { start: CardLike; hand: HandType; onClose: () => void }) {
  const found = useContext(FoundPrints);
  const shown = useShown();
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const all = found.length ? found : [start];
  const infos = all.flatMap((c) => {
    const info = printCardOf(c, shown.cards.find((d) => d.id === c.id), shown.genre);
    return info ? [{ card: c, info }] : [];
  });
  const lift = infos.find((x) => x.info.kind === "lift");
  const files = infos.filter((x): x is { card: CardLike; info: Extract<PrintCardInfo, { kind: "file" }> } => x.info.kind === "file");
  const [at, setAt] = useState(() => Math.max(0, files.findIndex((f) => f.card.id === start.id)));
  const file = files[at];
  const lc = liftColours(shown.objects, lift?.info.kind === "lift" ? lift.info.object : undefined);

  const gap = 12;
  const chipW = Math.min(124, Math.floor((width - 32 - 20) / 3));
  const panel = Math.floor(Math.min((width - 32 - gap) / 2, 220));
  const pw = panel - 22;
  const tall = Math.min(pw * ASPECT + 40, height * 0.45);
  const fileGround = file ? (file.info.thing === "tenprint" ? FORM.card : THING[file.info.thing].paper) : FORM.card;
  const fileInk = file ? (file.info.thing === "tenprint" ? FORM.ink : THING[file.info.thing].print) : FORM.ink;
  return (
    <Modal transparent visible animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <View style={[styles.lamp, { paddingTop: insets.top + 12, paddingBottom: insets.bottom + 16 }]} testID="print-compare">
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Back to the casebook" />
        <View style={[styles.closeAt, { top: insets.top + 10 }]}><CloseStud onPress={onClose} testID="print-compare-close" /></View>
        <View style={[styles.pair, { gap }]} pointerEvents="box-none">
          {/* The lift, on its card. */}
          <View style={[styles.panel, { width: panel, height: tall, backgroundColor: lift ? lc.card : "transparent", borderColor: lift ? "transparent" : "rgba(233,225,207,0.3)" }, lift ? softShadow("rgba(0,0,0,0.6)") : null]}
            accessible accessibilityLabel={lift ? spoken(lift.info, lift.card.title) : "No print lifted yet"}>
            {lift ? <Impression code={lift.info.code} width={pw} ink={lc.ink} ground={lc.card} /> : null}
          </View>
          {/* A print on file, on its own paper. */}
          <View style={[styles.panel, { width: panel, height: tall, backgroundColor: fileGround, borderWidth: 0 }, softShadow("rgba(0,0,0,0.6)")]}
            accessible accessibilityLabel={file ? spoken(file.info, file.card.title) : ""}>
            {file ? <Impression code={file.info.code} width={pw} ink={fileInk} ground={fileGround} opacity={0.9} /> : null}
          </View>
        </View>
        {/* The prints on file, by the name on each: the one beside the lift lies uppermost. */}
        <View style={styles.files} pointerEvents="box-none">
          {files.map((f, k) => {
            const on = k === at;
            const paper = f.info.thing === "tenprint" ? FORM.card : THING[f.info.thing].paper;
            return (
              <Pressable
                key={f.card.id}
                onPress={() => setAt(k)}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                accessibilityLabel={`${f.card.title}, ${f.info.name}`}
                testID={`print-compare-${f.card.id}`}
                style={[styles.chip, { width: chipW, backgroundColor: paper, transform: [{ rotate: `${(k - 1) * 3}deg` }, { translateY: on ? -8 : 0 }], opacity: on ? 1 : 0.78 }, softShadow(on ? "rgba(0,0,0,0.65)" : "rgba(0,0,0,0.35)")]}
              >
                <Impression code={f.info.code} width={28} ink={f.info.thing === "tenprint" ? FORM.ink : THING[f.info.thing].print} ground={paper} />
                <Text style={[f.info.thing === "tenprint" ? styles.typedSmall : [hand.small, styles.chipHand], styles.chipText, { color: "#1F1C1E" }]} numberOfLines={2}>
                  {f.info.thing === "tenprint" ? f.info.name.toUpperCase() : f.info.name}
                </Text>
                {on ? <View style={styles.chipMark} /> : null}
              </Pressable>
            );
          })}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  row: { alignItems: "center", paddingVertical: 10 },
  center: { position: "absolute" },
  nameRow: { borderBottomWidth: 1, paddingBottom: 3, marginBottom: 8, minHeight: 24, justifyContent: "flex-end" },
  typed: { fontFamily: LETTER_FONT.typewriter, fontSize: 16, lineHeight: 20, letterSpacing: 1 },
  typedSmall: { fontFamily: LETTER_FONT.typewriter, fontSize: 10, lineHeight: 13, flexShrink: 1 },
  formRow: { flexDirection: "row", gap: 8, alignItems: "flex-start" },
  formSmalls: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  formBox: { borderWidth: 1, paddingHorizontal: 3, paddingTop: 1, paddingBottom: 3 },
  formArt: { flex: 1, alignItems: "center", justifyContent: "center" },
  formLabel: { alignSelf: "flex-start", fontFamily: LETTER_FONT.form, fontSize: 7, lineHeight: 9, letterSpacing: 0.4, color: "#4E5A53" },
  thingWords: { position: "absolute", gap: 0 },
  engraved: { fontFamily: LETTER_FONT.fell, fontSize: 19, lineHeight: 24, textAlign: "center", letterSpacing: 0.6 },
  inked: { fontSize: 19, lineHeight: 24 },
  pencil: { opacity: 0.9 },
  lamp: { flex: 1, backgroundColor: "rgba(12,9,11,0.95)", alignItems: "center", justifyContent: "center", gap: 26 },
  closeAt: { position: "absolute", right: 14 },
  pair: { flexDirection: "row", alignItems: "center", justifyContent: "center" },
  panel: { alignItems: "center", justifyContent: "center", borderRadius: 3, borderWidth: 1, borderStyle: "dashed" },
  files: { flexDirection: "row", gap: 10, justifyContent: "center", paddingHorizontal: 16 },
  chip: { minHeight: 74, flexDirection: "row", alignItems: "center", gap: 6, padding: 6, borderRadius: 2 },
  chipText: { flex: 1 },
  chipHand: { fontSize: 15, lineHeight: 18 },
  chipMark: { position: "absolute", left: 8, right: 8, bottom: 3, height: 2, borderRadius: 1, backgroundColor: "#B08A3E" },
});
