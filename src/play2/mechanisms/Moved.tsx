// Moved (puzzles/moved.ts): looked at closely, the thing somebody moved is hers: cut out of her photo along
// its own shape (the room's moved bake, moved/bake.ts, which is what the room shows; else cutout.ts),
// standing on the boards with its shadow under it. It is put back in the room itself (pressed, held and
// dragged onto its clean patch: moved/MovedLayer); here nothing is worked. What it was put over, once it is
// home, lies on the row above (InspectView), to read or pick up. Drawn when there's no photo.
import { useMemo } from "react";
import { StyleSheet, View } from "react-native";
import { Image } from "expo-image";
import { Canvas, Image as SkiaImage } from "@shopify/react-native-skia";
import { movedOf } from "@/engine/v2";
import { ref } from "@/theme/tokens";
import { STAGE, Stage } from "./kit";
import { Boards, SoftShadow, useMaterials } from "./materials";
import { ART, Sprite } from "./sprites";
import type { MechanismProps } from "./types";
import { useBaked } from "../cutout";
import { useMovedBake } from "../moved/bake";
import { cropOf, useShown } from "../shown";

const FLOOR_H = 156;

export function Moved({ target, width }: MechanismProps) {
  const mat = useMaterials();
  const shown = useShown();
  const o = target.kind === "object" ? shown.objects.find((x) => x.id === target.id) : undefined;
  const photo = o ? shown.photo(o.photo_index) : null;
  const m = o ? movedOf(o) : null;
  const moved = useMovedBake(useMemo(() => (o && m && photo ? {
    id: o.id, type: o.type, variant: m.variant, box: o.box, ...(o.outline ? { outline: o.outline } : {}), look: m.look, source: photo.source, cacheKey: photo.cacheKey,
  } : null), [o, m, photo]));
  const crop = target.kind === "object" && !moved ? cropOf(shown, target.id) : null;
  const cut = useBaked("cutout", shown.genre, crop) ?? null;
  const aspect = moved ? moved.piece.width() / Math.max(1, moved.piece.height()) : cut?.aspect ?? null;
  const maxW = 176, maxH = 132;
  const tw = aspect ? Math.min(maxW, maxH * aspect) : 120;
  const th = aspect ? tw / aspect : 110;
  const floorW = Math.min(width, tw + 110);
  return (
    <Stage width={width}>
      <View style={[styles.room, { height: STAGE }]} accessible accessibilityRole="image" accessibilityLabel={target.label} testID="mech-moved">
        <View style={[styles.floor, { width: floorW }]} pointerEvents="none">
          <Boards w={floorW} h={FLOOR_H} seed={53} tone={mat.floor} board={46} fade={0.42} />
        </View>
        <View style={[styles.shadow, { width: tw, bottom: ref.space.lg - 12 }]} pointerEvents="none">
          <SoftShadow w={tw} h={40} color={mat.shadow} strength={0.85} />
        </View>
        <View style={{ width: Math.round(tw), height: Math.round(th), marginBottom: ref.space.lg }} pointerEvents="none">
          {moved ? (
            <Canvas style={StyleSheet.absoluteFill}>
              <SkiaImage image={moved.piece} x={0} y={0} width={tw} height={th} fit="contain" />
            </Canvas>
          ) : cut ? (
            <Image source={{ uri: cut.uri }} style={StyleSheet.absoluteFill} contentFit="contain" transition={0} accessible={false} />
          ) : (
            <Sprite source={ART.box} w={tw} h={th} />
          )}
        </View>
      </View>
    </Stage>
  );
}

const styles = StyleSheet.create({
  room: { alignItems: "center", justifyContent: "flex-end" },
  floor: { position: "absolute", bottom: 0, height: FLOOR_H, overflow: "hidden" },
  shadow: { position: "absolute", alignItems: "center" },
});
