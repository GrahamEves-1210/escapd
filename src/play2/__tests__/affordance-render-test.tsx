// The close-up's side of trying things: a locked drawer's keyhole is where a key's glint shows; a drawer opened
// with its key keeps the key in its lock.
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { render, screen } from "@testing-library/react-native";
import { variantSpec, type ObjectDef } from "@/engine/v2";
import { Mechanism } from "../mechanisms";
import type { MechanismTarget } from "../mechanisms/types";
import { ShownProvider, type RoomShown } from "../shown";

const target: MechanismTarget = { kind: "object", id: "d", label: "Desk drawer", archetype: "Drawer", variant: "drawer", controls: [...variantSpec("Drawer", "drawer").controls] };
const def = (initial: Record<string, boolean>): ObjectDef => ({
  id: "d", photo_index: 0, box: { x: 0, y: 0, w: 0.3, h: 0.2 }, label: "Desk drawer", type: "desk", archetype: "Drawer", variant: "drawer",
  controls: target.controls, initial,
});
const shown = (o: ObjectDef): RoomShown => ({ genre: "noir", cards: [], objects: [o], items: [], photo: () => null, found: new Set() });

async function drawer(o: ObjectDef, state: Record<string, boolean>) {
  await render(
    <GestureHandlerRootView>
      <ShownProvider value={shown(o)}>
        <Mechanism target={target} state={state} onSet={jest.fn()} onSubmit={jest.fn()} busy={false} cooldown={0} width={360} />
      </ShownProvider>
    </GestureHandlerRootView>,
  );
}

describe("a drawer's lock", () => {
  it("locked: its keyhole is drawn, where a carried key's glint shows", async () => {
    await drawer(def({ open: false, locked: true }), { open: false, locked: true });
    expect(screen.getByTestId("v2-fit-keyhole")).toBeTruthy();
    expect(screen.queryByTestId("v2-key-in-lock")).toBeNull();
  });

  it("opened with its key: the key stays in the lock, turned", async () => {
    await drawer(def({ open: false, locked: true }), { open: true, locked: false });
    expect(screen.getByTestId("v2-key-in-lock")).toBeTruthy();
    expect(screen.queryByTestId("v2-fit-keyhole")).toBeNull();
  });

  it("never locked: no keyhole, no key", async () => {
    await drawer(def({ open: false, locked: false }), { open: true, locked: false });
    expect(screen.queryByTestId("v2-key-in-lock")).toBeNull();
    expect(screen.queryByTestId("v2-fit-keyhole")).toBeNull();
  });
});
