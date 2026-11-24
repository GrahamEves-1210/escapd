// The room's signal (shared core puzzles/signal.ts), as the player screen plays it: which object in the room
// is the source, whether it is going (its lamp switched on, its candle lit, its frame set straight, and the
// engine has shown the signal's card), the counts, and one clock for everything that shows them: the pulse
// on the room's photo (SignalFx), the close-up's lamp, candle or frame (mechanisms/Signal), the haptic taps
// in the close-up. Nothing is ever written: the counts reach a screen reader only through the source's own
// accessibility label (signalLabel).
//
// The clock is a shared value running 0 .. period, round and round, from the moment the source is set going
// (after SIGNAL_TIMING.lead of dark); `pulse` is derived from it on the UI thread: 0 dark, 1 at the height
// of a pulse. Reduced motion keeps the clock running (the pulses are the clue: they are opacity, not motion).
import { createContext, useContext, useEffect, useMemo, useRef } from "react";
import {
  Easing, ReduceMotion, cancelAnimation, useDerivedValue, useSharedValue, withDelay, withRepeat, withTiming, type SharedValue,
} from "react-native-reanimated";
import {
  SIGNAL_CONTROL, SIGNAL_TIMING, signalDigits, signalSchedule, signalSpoken,
  type CardDef, type ObjectDef, type PlayState, type SignalVariant,
} from "@/engine/v2";
import { useFeedback } from "@/game/feedback";
import type { StageSignal } from "./SignalFx";

export interface RoomSignal {
  source: ObjectDef;
  variant: SignalVariant;
  /** The counts, once the engine has shown the signal (else null: nothing plays). */
  digits: number[] | null;
  /** Set going and known: the pulses play. */
  active: boolean;
  /** 0 dark .. 1 the height of a pulse (lamp and candle: its light; frame: its knock, sharp then gone). */
  pulse: SharedValue<number>;
  /** Which pulse of the cycle is playing (-1 none): a knock's dust puff is its own. */
  beat: SharedValue<number>;
  /** Ms since that pulse began (-1 none). */
  since: SharedValue<number>;
  /** What the room's photo draws over the source (signal/SignalFx), the same object from render to render. */
  stage: StageSignal;
}

/** The room's signal source and its card, from the public definition alone (null: the room has none). */
export function signalParts(def: { objects: readonly ObjectDef[]; cards: readonly CardDef[] } | null | undefined): { source: ObjectDef; variant: SignalVariant; card: CardDef } | null {
  const source = def?.objects.find((o) => o.archetype === "Signal");
  const card = def?.cards.find((c) => c.reveal === "signal");
  if (!source || !card || !source.variant || !(source.variant in SIGNAL_CONTROL)) return null;
  return { source, variant: source.variant as SignalVariant, card };
}

/** Whether a card is the signal's: the casebook and the close-up's table never show it as writing. */
export function isSignalCard(def: { cards: readonly CardDef[] } | null | undefined, cardId: string): boolean {
  return def?.cards.some((c) => c.id === cardId && c.reveal === "signal") ?? false;
}

const SAYS: Record<SignalVariant, string> = {
  lamp: "flickering in bursts",
  candle: "its flame flaring in bursts",
  frame: "knocking against the wall in bursts",
};
/** The source's accessibility label while it signals: what it is, and the counts in words. Never on screen. */
export function signalLabel(label: string, variant: SignalVariant, digits: readonly number[]): string {
  return `${label}, ${SAYS[variant]}: ${signalSpoken(digits)}, then a long pause`;
}

/**
 * The light (0..1) at `t` ms into a cycle. Each pulse: a quick catch, held, a quick fall (a candle's flare
 * swells and settles slower); a frame's knock is sharp and gone in a quarter second.
 */
export function pulseAt(t: number, starts: readonly number[], variant: SignalVariant): number {
  "worklet";
  const on = SIGNAL_TIMING.on;
  const rise = variant === "candle" ? 90 : variant === "frame" ? 20 : 35;
  const fall = variant === "candle" ? 150 : variant === "frame" ? 230 : 70;
  for (let i = 0; i < starts.length; i++) {
    const d = t - starts[i];
    if (d < 0 || d > on + fall) continue;
    if (variant === "frame") return d < rise ? d / rise : Math.max(0, 1 - (d - rise) / fall);
    if (d < rise) return d / rise;
    if (d <= on) return variant === "lamp" ? 0.9 + 0.1 * Math.sin(d * 0.09) : 1;
    return Math.max(0, 1 - (d - on) / fall);
  }
  return 0;
}

/** Which pulse is under way at `t` (from its start until the next one starts), or -1 in a gap. */
export function beatAt(t: number, starts: readonly number[]): number {
  "worklet";
  for (let i = starts.length - 1; i >= 0; i--) {
    if (t >= starts[i] && t - starts[i] < SIGNAL_TIMING.on + SIGNAL_TIMING.off) return i;
  }
  return -1;
}

/**
 * The room's signal, played. `cards`: the casebook's rendered cards (the signal's among them once shown);
 * `feel`: the player is in the source's close-up, so each pulse is felt as well (a knock firmer).
 */
export function useSignal(
  def: { objects: readonly ObjectDef[]; cards: readonly CardDef[] } | null | undefined,
  cards: readonly { id: string; text: string }[],
  state: PlayState | null | undefined,
  feel: boolean,
): RoomSignal | null {
  const parts = useMemo(() => signalParts(def), [def]);
  const text = parts ? cards.find((c) => c.id === parts.card.id)?.text : undefined;
  const digits = useMemo(() => signalDigits(text), [text]);
  const going = !!parts && state?.objects[parts.source.id]?.[SIGNAL_CONTROL[parts.variant]] === true;
  const active = going && !!digits;
  const schedule = useMemo(() => (digits ? signalSchedule(digits) : null), [digits]);
  const starts = useMemo(() => schedule?.pulses.map((p) => p.at) ?? [], [schedule]);
  const variant = parts?.variant ?? "lamp";

  // The clock: -1 while it isn't going; then round and round its period.
  const clock = useSharedValue(-1);
  const startedAt = useRef(0);
  useEffect(() => {
    cancelAnimation(clock);
    if (!active || !schedule) {
      clock.set(-1);
      return;
    }
    startedAt.current = Date.now() + SIGNAL_TIMING.lead;
    clock.set(0);
    const lap = withTiming(schedule.period, { duration: schedule.period, easing: Easing.linear, reduceMotion: ReduceMotion.Never });
    clock.set(withDelay(SIGNAL_TIMING.lead, withRepeat(lap, -1, false, undefined, ReduceMotion.Never), ReduceMotion.Never));
    return () => cancelAnimation(clock);
  }, [active, schedule, clock]);
  const pulse = useDerivedValue(() => {
    const t = clock.get();
    return t < 0 ? 0 : pulseAt(t, starts, variant);
  });
  const beat = useDerivedValue(() => {
    const t = clock.get();
    return t < 0 ? -1 : beatAt(t, starts);
  });
  const since = useDerivedValue(() => {
    const t = clock.get();
    const b = t < 0 ? -1 : beatAt(t, starts);
    return b < 0 ? -1 : t - starts[b];
  });

  // Felt in the close-up: a light tap on each flash or flare, a firmer one on each knock, on the clock's beat.
  const feedback = useFeedback();
  useEffect(() => {
    if (!feel || !active || !schedule) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const next = () => {
      const t = Date.now() - startedAt.current;
      const phase = t < 0 ? t : t % schedule.period;
      const ahead = schedule.pulses.map((p) => p.at - phase).filter((d) => d >= 0);
      const wait = ahead.length ? Math.min(...ahead) : schedule.period - phase + schedule.pulses[0].at;
      timer = setTimeout(() => {
        if (variant === "frame") feedback.thud();
        else feedback.press();
        // Past this pulse before asking for the next.
        timer = setTimeout(next, 40);
      }, Math.max(0, wait));
    };
    next();
    return () => {
      if (timer) clearTimeout(timer);
    };
  }, [feel, active, schedule, variant, feedback]);

  return useMemo(() => {
    if (!parts) return null;
    const stage: StageSignal = { id: parts.source.id, box: parts.source.box, type: parts.source.type, variant: parts.variant, pulse, beat, since };
    return { source: parts.source, variant: parts.variant, digits, active, pulse, beat, since, stage };
  }, [parts, digits, active, pulse, beat, since]);
}

/** The room's signal, for what draws the source up close (mechanisms/Signal, the lamp). */
export const SignalContext = createContext<RoomSignal | null>(null);

/** The pulse for the thing in this close-up, when it is the signal's source and going; else null. */
export function useSignalPulse(targetId: string | undefined): RoomSignal | null {
  const signal = useContext(SignalContext);
  return signal && signal.active && signal.source.id === targetId ? signal : null;
}
