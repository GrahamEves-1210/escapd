// The room's signal as the screen plays it (signal/useSignal.ts): the pulses can be counted off the light
// alone, group by group; the counts reach a screen reader only in the source's label; its card never
// arrives as a note or in the casebook.
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { fireEvent, render, screen } from "@testing-library/react-native";
import { SIGNAL_TIMING, signalSchedule, variantSpec, type ActionResult, type SignalVariant } from "@/engine/v2";
import { Mechanism } from "../mechanisms";
import type { MechanismTarget } from "../mechanisms/types";
import { quietResult } from "../quiet";
import { beatAt, isSignalCard, pulseAt, signalLabel, signalParts } from "../signal/useSignal";

/** Count the flashes in each burst from the light alone: a flash is the light rising past half; a burst ends at a long dark. */
function countOff(digits: number[], variant: SignalVariant): number[] {
  const { pulses, period } = signalSchedule(digits);
  const starts = pulses.map((p) => p.at);
  const groups: number[] = [];
  let lit = false, darkSince = 0, n = 0;
  for (let t = 0; t <= period; t += 5) {
    const on = pulseAt(t, starts, variant) > 0.5;
    if (on && !lit) {
      if (n > 0 && t - darkSince > (SIGNAL_TIMING.between + SIGNAL_TIMING.off) / 2) {
        groups.push(n);
        n = 0;
      }
      n++;
    }
    if (!on && lit) darkSince = t;
    lit = on;
  }
  if (n) groups.push(n);
  return groups;
}

describe("signal", () => {
  it.each(["lamp", "candle", "frame"] as const)("a %s's pulses count off as the code, burst by burst", (variant) => {
    for (const d of [[3, 1, 4], [6, 1, 2], [1, 1, 2], [5, 4, 1]]) expect(countOff(d, variant)).toEqual(d);
  });

  it("goes dark between pulses and for the long pause", () => {
    const { pulses, period } = signalSchedule([2, 3, 1]);
    const starts = pulses.map((p) => p.at);
    expect(pulseAt(starts[0] + 150, starts, "lamp")).toBeGreaterThan(0.85);
    expect(pulseAt(starts[0] + SIGNAL_TIMING.on + 150, starts, "lamp")).toBe(0);
    expect(pulseAt(period - 200, starts, "lamp")).toBe(0);
    expect(beatAt(starts[3] + 10, starts)).toBe(3);
    expect(beatAt(period - 200, starts)).toBe(-1);
  });

  it("says the counts only in the source's own label", () => {
    expect(signalLabel("lamp", "lamp", [3, 1, 4])).toBe("lamp, flickering in bursts: three, one, four, then a long pause");
    expect(signalLabel("framed picture", "frame", [2, 2, 5])).toMatch(/^framed picture, knocking against the wall in bursts: two, two, five/);
  });

  const def = {
    objects: [
      { id: "lamp", label: "lamp", archetype: "Signal", variant: "lamp", controls: [], initial: {} },
      { id: "desk", label: "desk", archetype: null, controls: [], initial: {} },
    ],
    cards: [{ id: "c_sig", title: "Flickering bulb", text: "{{code_1}}", reveal: "signal" }, { id: "c_note", title: "Note", text: "Hi" }],
  } as unknown as Parameters<typeof signalParts>[0];

  it("finds the source and its card from the public room alone", () => {
    const p = signalParts(def)!;
    expect(p.source.id).toBe("lamp");
    expect(p.variant).toBe("lamp");
    expect(p.card.id).toBe("c_sig");
    expect(isSignalCard(def, "c_sig")).toBe(true);
    expect(isSignalCard(def, "c_note")).toBe(false);
    expect(signalParts({ objects: [], cards: [] })).toBeNull();
  });

  it("never hands its card over as a note", () => {
    const result: ActionResult = {
      outcome: "ok",
      effects: [{ do: "show_card", card: "c_sig", title: "Flickering bulb", text: "314" }, { do: "solved", step: "step_2" }],
    };
    const out = quietResult(def as never, { type: "set_control", target: "lamp", control: "on", value: true }, result);
    expect(out.effects).toEqual([{ do: "solved", step: "step_2" }]);
  });
});

describe("setting it going up close", () => {
  const target = (variant: SignalVariant): MechanismTarget => {
    const spec = variantSpec("Signal", variant);
    return { kind: "object", id: `obj-${variant}`, label: "Thing", archetype: "Signal", variant, controls: [...spec.controls], submit: spec.submit };
  };
  async function mount(variant: SignalVariant) {
    const onSet = jest.fn();
    await render(
      <GestureHandlerRootView>
        <Mechanism target={target(variant)} state={{ ...variantSpec("Signal", variant).initial }} onSet={onSet} onSubmit={jest.fn()} onChange={jest.fn()} busy={false} cooldown={0} width={360} />
      </GestureHandlerRootView>,
    );
    return onSet;
  }
  const activate = (label: string) => fireEvent(screen.getByLabelText(label), "accessibilityAction", { nativeEvent: { actionName: "activate" } });

  it("a candle is lit (by a match, or a screen reader's activate)", async () => {
    const onSet = await mount("candle");
    expect(screen.getByTestId("mech-match")).toBeTruthy();
    activate("Light the Thing");
    expect(onSet).toHaveBeenCalledWith("lit", true);
  });

  it("a crooked frame is set straight", async () => {
    const onSet = await mount("frame");
    activate("Thing, hanging crooked");
    expect(onSet).toHaveBeenCalledWith("straight", true);
  });

  it("a lamp is the table lamp and its pull chain", async () => {
    await mount("lamp");
    expect(screen.getByTestId("mech-light")).toBeTruthy();
  });
});
