// Gameplay v2 core: schema, archetypes, engine, validator, simulator, planner.
// Pure TypeScript shared by the Deno edge functions and the app (via src/engine/v2.ts).
export * from "./types.ts";
export * from "./taxonomy.ts";
export * from "./archetypes.ts";
export * from "./motifs.ts";
export { applyAction, initialState, renderCard } from "./engine.ts";
export { slotRefs, validateDefinition } from "./validate.ts";
export { heldIn, photographed, withShown } from "./shown.ts";
export { simulate, type SimMetrics, type SimOptions, type SimReport } from "./simulate.ts";
export { DUSTABLE, isDustable, parsePrint, type Print, printCode, type PrintFlow, PRINT_FLOWS, type PrintMark, PRINT_MARKS, PRINT_PATTERNS } from "./puzzles/prints.ts";
export { PEEK_CONTROL, PEEK_PLACES, PEEK_VARIANTS, peekFrom, type PeekFrom, type PeekVariant, peekWhere } from "./puzzles/peek.ts";
export { MOVED_CONTROL, MOVED_VARIANTS, movedBox, movedLookOk, movedOf, movedSpot, type MovedVariant } from "./puzzles/moved.ts";
export { SIGNAL_CONTROL, SIGNAL_TIMING, signalDigits, signalSchedule, signalSpoken, type SignalVariant } from "./puzzles/signal.ts";
export {
  analyzeInventory, FEATURED, type Featured, featuredKinds, type Gadget, GADGETS, MAX_OBJECTS, PLAYABLE, MIN_POOL, MIN_SALIENCE, type PlanFailure, type PlanOptions, type PlanResult, planRoom, type PlanSummary,
  recentWeights, seededRandom, STEP_BAND, THREE_THREAD_POOL, usableObjects,
} from "./planner.ts";
export {
  COOLDOWN_MS, cooldownFor, type FoundCardV2, MAX_COOLDOWN_MS, nextStep, play, type PlayRequest, type PlayResponse, type PlaySave, storedState,
  type StoredStateV2,
} from "./play.ts";
export {
  joinedKey, type Pt, tearPrint, TORN_COPY, TORN_SIZES, type TornEdge, tornGroups, type TornPiece, type TornPrint, tornTree,
} from "./puzzles/torn.ts";
