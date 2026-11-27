// The mechanism for a target: its archetype (and variant) picks the component.
// Scenery (no archetype) and Assemble (worked in the tray) draw nothing here.
import { Balance } from "./Balance";
import { ClockHands } from "./ClockHands";
import { CombinationLock } from "./CombinationLock";
import { Decoder } from "./Decoder";
import { Door } from "./Door";
import { Drawer } from "./Drawer";
import { FrameTilt } from "./FrameTilt";
import { KeyRing } from "./KeyRing";
import { LiftUnder } from "./LiftUnder";
import { Light } from "./Light";
import { Moved } from "./Moved";
import { Peek } from "./Peek";
import { Readable } from "./Readable";
import { SafeDial } from "./SafeDial";
import { Signal } from "./Signal";
import { Telephone } from "./Telephone";
import { useEffect } from "react";
import { warmSprites } from "./sprites";
import { TuningDial } from "./TuningDial";
import { gadgetDomain, type MechanismProps } from "./types";

export type { MechanismProps, MechanismTarget } from "./types";

// The mechanisms' rendered parts, read into memory a moment after the game's code loads (never in a test).
if (process.env.NODE_ENV !== "test") setTimeout(warmSprites, 1200);

export function Mechanism(props: MechanismProps) {
  // (And at the first close-up, if that comes sooner.)
  useEffect(warmSprites, []);
  switch (props.target.archetype) {
    case "Drawer": return <Drawer {...props} />;
    case "LiftUnder": return <LiftUnder {...props} />;
    case "Readable": return <Readable {...props} />;
    case "FrameTilt": return <FrameTilt {...props} />;
    case "ClockHands": return <ClockHands {...props} />;
    case "TuningDial": return <TuningDial {...props} />;
    // A lock is its wheels, or, by what its submit takes, a safe's dial or a padlock and a ring of keys.
    case "CombinationLock": {
      const kind = gadgetDomain(props.target.submit)?.kind;
      return kind === "dial" ? <SafeDial {...props} /> : kind === "keys" ? <KeyRing {...props} /> : <CombinationLock {...props} />;
    }
    case "Light": return <Light {...props} />;
    case "Decoder": return <Decoder {...props} />;
    case "Door": return <Door {...props} />;
    case "Balance": return <Balance {...props} />;
    case "Telephone": return <Telephone {...props} />;
    // Something in the room that signals a code once it's set going: a lamp, a candle, a crooked picture.
    case "Signal": return <Signal {...props} />;
    // Something wedged in a gap only seen at an angle: tilt the phone (or drag the thing) to look along it.
    case "Peek": return <Peek {...props} />;
    // A thing somebody moved: put back in the room itself; here, only itself.
    case "Moved": return <Moved {...props} />;
    case "Assemble":
    case null:
    default:
      return null;
  }
}
