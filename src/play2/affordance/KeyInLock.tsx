// A key left in the lock it opened: seen from the front, its brass bow standing
// out of the keyhole, turned the quarter turn that opened it (so the lock reads
// as done with: nothing more to find there). Drawn over the keyhole plate.
import { memo } from "react";
import { StyleSheet, View } from "react-native";
import Svg, { Circle, Path, Rect } from "react-native-svg";
import { BRASS, INK } from "../mechanisms/materials";

/** The key's bow and shank, about this big (points); its shank's end sits in the keyhole's middle. */
export const KEY_IN_LOCK = { w: 44, h: 22 } as const;

/**
 * Laid over a keyhole plate `plate` points big, the keyhole about `hole` (fractions) down it; its bow out to the
 * right, or to the left (`left`: a plate near a door's free right edge, so the key stays on the door).
 */
export const KeyInLock = memo(function KeyInLock({ plate, hole = 0.4, left = false }: { plate: { w: number; h: number }; hole?: number; left?: boolean }) {
  const { w, h } = KEY_IN_LOCK;
  const cy = h / 2;
  return (
    <View
      pointerEvents="none"
      style={[styles.at, { left: left ? plate.w / 2 + 2 - w : plate.w / 2 - 2, top: plate.h * hole - h / 2 }, left ? styles.flip : null]}
      testID="v2-key-in-lock"
    >
      <Svg width={w} height={h} viewBox={`0 0 ${w} ${h}`}>
        {/* The shank, from the keyhole out to the bow, turned flat; a collar where it meets the bow. */}
        <Rect x={2} y={cy - 2.2} width={22} height={4.4} rx={1.4} fill={BRASS.mid} stroke={INK} strokeWidth={1} />
        <Path d={`M3 ${cy - 1.2}H23`} stroke={BRASS.sheen} strokeOpacity={0.7} strokeWidth={0.9} />
        <Rect x={21} y={cy - 4} width={4} height={8} rx={1} fill={BRASS.shade} stroke={INK} strokeWidth={1} />
        {/* The bow: a brass ring, its hole dark, a line of light on its top. */}
        <Circle cx={33} cy={cy} r={8.6} fill={BRASS.mid} stroke={INK} strokeWidth={1.2} />
        <Circle cx={33} cy={cy} r={3.6} fill={INK} fillOpacity={0.85} />
        <Path d={`M27 ${cy - 4.6}A7.2 7.2 0 0 1 38.6 ${cy - 4.8}`} stroke={BRASS.sheen} strokeWidth={1.4} fill="none" strokeLinecap="round" />
      </Svg>
    </View>
  );
});

const styles = StyleSheet.create({
  at: { position: "absolute" },
  flip: { transform: [{ scaleX: -1 }] },
});
