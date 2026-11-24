// Fingerprints in the app (tools/prints.ts, journal/PrintCard.tsx): every print drawn from its code, the same
// code the same print; the decoy (same pattern, same flow) told apart by its mark; cards drawn, never written;
// pressed, a print is set beside the lift; a screen reader hears each one's pattern and mark.
import { fireEvent, render, screen } from "@testing-library/react-native";
import { mintPrints, printCode } from "../../../supabase/functions/_shared/v2/puzzles/prints";
import { itemIcon } from "../ItemTray";
import { ItemIcons } from "../icons/ItemIcons";
import { FoundPrints, printCardOf } from "../journal/PrintCard";
import { JournalCard } from "../journal/JournalCard";
import { handType, journalPalette } from "../journal/palette";
import { ShownProvider, type RoomShown } from "../shown";
import { KINDS, LIFT_CARD, POWDER, powderFor, printArt, printLabel, surfaceOf } from "../tools/prints";
import { modeThemes } from "@/theme/tokens";

const codes = KINDS.patterns.flatMap((p) => KINDS.flows.flatMap((f) => KINDS.marks.map((m) => `${p} ${f} ${m} 4821`)));

describe("a print, drawn from its code", () => {
  it("every pattern, flow and mark draws ridges inside its fingertip, the same code stroke for stroke", () => {
    for (const code of codes) {
      const a = printArt(code, 100)!;
      expect(a.ridges.length).toBeGreaterThan(4000);
      expect(a.outline.endsWith("Z")).toBe(true);
      expect(printArt(code, 100)).toBe(a);
      // A scar is a pale line, a break a round gap, an edge a corner that isn't there.
      expect(Boolean(a.scar)).toBe(code.includes("scar"));
      expect(Boolean(a.pit)).toBe(code.includes("break"));
    }
    expect(printArt("not a print", 100)).toBeNull();
  });

  it("the decoy shares the pattern and flow but neither the mark nor the ridges; a screen reader hears the difference", () => {
    for (let k = 0; k < 30; k++) {
      let n = k * 7919;
      const { match, decoy, other } = mintPrints((max) => (n = (n * 1103515245 + 12345) >>> 0) % max);
      const [m, d, o] = [match, decoy, other].map(printCode);
      expect(printArt(m, 100)!.ridges).not.toBe(printArt(d, 100)!.ridges);
      expect(printLabel(m)).not.toBe(printLabel(d));
      expect(printLabel(m).split(",")[0]).toBe(printLabel(d).split(",")[0]);
      expect(printLabel(o).split(",")[0]).not.toBe(printLabel(m).split(",")[0]);
    }
  });

  it("black powder on a light surface lifts onto a white card; grey on a dark one onto a black card", () => {
    expect(powderFor(surfaceOf("bottle"))).toBe("black");
    expect(powderFor(surfaceOf("telephone"))).toBe("grey");
    expect(LIFT_CARD.black).not.toBe(POWDER.black);
    expect(surfaceOf(undefined)).toBe("wood");
  });

  it("the brush has its own picture, never a note's", () => {
    expect(itemIcon({ name: "Fingerprint brush", kind: "tool", archetype: "Dust" })).toBe(ItemIcons.brush);
    expect(itemIcon({ name: "Dusting brush", kind: "tool" })).toBe(ItemIcons.brush);
  });
});

describe("prints in the casebook", () => {
  const lift = { id: "card_2", title: "Lift card", text: "loop right scar 4821" };
  const files = [
    { id: "card_3", title: "Ten-print card", text: "Ida Rourke\nloop right scar 4821" },
    { id: "card_4", title: "Ten-print card", text: "Leo Danner\nloop right break 5932" },
    { id: "card_5", title: "Calling card", text: "Vic Sorrell\n▲ 472\nwhorl left edge 1209" },
  ];
  const shown: RoomShown = {
    genre: "crime_scene",
    cards: [
      { id: "card_2", title: "Lift card", text: "{{print_1}}", reveal: "dust", object: "lamp" },
      ...files.map((f) => ({ id: f.id, title: f.title, text: "{{x}}", look: "prints" as const })),
    ],
    objects: [{ id: "lamp", label: "lamp", type: "desk_lamp", photo_index: 0, box: { x: 0, y: 0, w: 0.1, h: 0.1 }, archetype: null, controls: [] } as never],
    items: [],
    photo: () => null,
    found: new Set(),
  };
  const theme = modeThemes.crime_scene;
  const p = journalPalette(theme);
  const hand = handType(theme);

  it("reads which card is which: the lift, a ten-print card, a labelled thing with a number pencilled on it", () => {
    expect(printCardOf(lift, shown.cards[0], "crime_scene")).toEqual({ kind: "lift", code: "loop right scar 4821", object: "lamp" });
    expect(printCardOf(files[0], shown.cards[1], "crime_scene")).toMatchObject({ kind: "file", name: "Ida Rourke", thing: "tenprint", between: [] });
    expect(printCardOf(files[2], shown.cards[3], "noir")).toMatchObject({ kind: "file", name: "Vic Sorrell", thing: "calling", between: ["▲ 472"], code: "whorl left edge 1209" });
    expect(printCardOf({ id: "x", title: "Note", text: "hello" }, undefined, "noir")).toBeNull();
  });

  it("draws each print and never writes its code; pressed, it's set beside the lift", async () => {
    const all = [lift, ...files];
    await render(
      <ShownProvider value={shown}>
        <FoundPrints.Provider value={all}>
          {all.map((c, i) => <JournalCard key={c.id} card={c} palette={p} hand={hand} index={i} />)}
        </FoundPrints.Provider>
      </ShownProvider>,
    );
    for (const c of all) expect(screen.queryByText(c.text.split("\n").pop()!)).toBeNull();
    expect(screen.getByText("IDA ROURKE")).toBeTruthy();
    expect(screen.getByText("▲ 472")).toBeTruthy();
    expect(screen.getByLabelText("Lift card: a loop opening to the right, a scar across it")).toBeTruthy();
    expect(screen.getByLabelText("Ten-print card, Leo Danner: a loop opening to the right, a round break in the ridges")).toBeTruthy();
    await fireEvent.press(screen.getByTestId("print-card-card_4"));
    expect(screen.getByTestId("print-compare")).toBeTruthy();
    // Every print on file to step between, by the name on it; nothing says which matches.
    for (const f of files) expect(screen.getByTestId(`print-compare-${f.id}`)).toBeTruthy();
    expect(screen.queryByText(/match/i)).toBeNull();
    await fireEvent.press(screen.getByTestId("print-compare-card_3"));
    expect(screen.getByTestId("print-compare-card_3").props.accessibilityState).toMatchObject({ selected: true });
  });
});
