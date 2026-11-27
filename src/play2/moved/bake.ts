// The room's moved thing (puzzles/moved.ts), baked once on the device from the player's own photo, exactly as
// the room's view shows it (the photo as it was taken, never a mode's treatment): a crop round where it really
// stands and where it was put is read off the photo, the thing's outline found (the room's own, else traced
// here, else a soft box) and fill.ts makes the pieces. Kept in memory for the launch as Skia images, ready to
// draw: nothing is encoded.
//
//   patch     where it stood, painted out, its clean patch on it (photo fractions: `rect`)
//   piece     the thing as it is in the photo, and `lit`: the same in the light where it was put
//   foot      where its foot is, for the shadow drawn under it where it was put
//
// Null when anything fails (no Skia, a photo that won't load): the room then shows the thing where it stands
// and a long press puts it home at once (MovedLayer), so the case can always be finished.
import { useEffect, useState } from "react";
import type { SkImage } from "@shopify/react-native-skia";
import type { MovedLook, MovedVariant, ObjectType, Rect } from "@/engine/v2";
import { traceOutline } from "@/game/outline";
import { skiaAvailable } from "@/lib/skiaReady";
import { idle, readRegion, skia } from "@/render/removalPatch";
import type { SceneSource } from "@/render/SceneView";
import { movedFillAsync, type Cut, type Fixing, type Footing, type Pt } from "./fill";

export interface MovedBakeTarget {
  id: string;
  type: ObjectType;
  variant: MovedVariant;
  /** Where it really stands (photo fractions), its outline if the room has one, and where it was put. */
  box: Rect;
  outline?: Pt[];
  look: MovedLook;
  source: SceneSource;
  cacheKey?: string;
}

export interface MovedBaked {
  /** The crop the patch covers (photo fractions). */
  rect: Rect;
  patch: SkImage;
  /** The thing cut out (photo fractions of where it really stands), as it is, and relit where it was put. */
  pieceRect: Rect;
  piece: SkImage;
  lit: SkImage;
  /** Its foot (photo fractions): the middle, the bottom and its width. */
  foot: { x: number; y: number; w: number };
}

/** The crop's long edge, at most (px): sharp enough over a phone's screen, quick enough to work. */
const MAX_EDGE = 820;

/** How a thing with no outline is cut, what it stood on and what a hung one hung from: by what it is. */
export function movedStyle(type: ObjectType): { cut: Cut; footing: Footing; fixing: Fixing } {
  const square: ObjectType[] = ["framed_picture", "poster", "calendar", "map", "box", "book_stack", "mirror", "basket"];
  return {
    cut: type === "wall_clock" ? "round" : square.includes(type) ? "square" : "soft",
    footing: ["box", "book_stack", "basket", "framed_picture"].includes(type) ? "square" : "round",
    fixing: type === "poster" || type === "map" ? "pins" : "nail",
  };
}

/** The crop round where it stands and where it was put (photo fractions): both, and enough round them to fill from. */
export function movedCrop(box: Rect, look: MovedLook): Rect {
  const mx = box.x + look.dx, my = box.y + look.dy;
  const padX = Math.max(0.9 * box.w, 0.04), padY = Math.max(0.6 * box.h, 0.03);
  const x0 = Math.max(0, Math.min(box.x, mx) - padX), y0 = Math.max(0, Math.min(box.y, my) - padY);
  const x1 = Math.min(1, Math.max(box.x, mx) + box.w + padX), y1 = Math.min(1, Math.max(box.y, my) + box.h + padY);
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

const done = new Map<string, MovedBaked | null>();
const pending = new Map<string, Promise<MovedBaked | null>>();

export function movedKey(t: MovedBakeTarget): string {
  const src = t.cacheKey ?? (typeof t.source === "number" ? `asset:${t.source}` : t.source.uri.split("?")[0]);
  const b = t.box;
  return `${src}|${t.id}|${b.x.toFixed(4)},${b.y.toFixed(4)},${b.w.toFixed(4)},${b.h.toFixed(4)}|${t.look.dx},${t.look.dy},${t.look.rot}|${t.outline?.length ?? 0}`;
}

/** An outline traced round the box (crop pixels), when it plausibly is the thing (not a sliver, not the whole box's noise). */
function traced(data: Uint8Array, width: number, height: number, box: Rect): Pt[] | null {
  const pad = 0.15;
  const x0 = Math.max(0, Math.floor(box.x - box.w * pad)), y0 = Math.max(0, Math.floor(box.y - box.h * pad));
  const x1 = Math.min(width, Math.ceil(box.x + box.w * (1 + pad))), y1 = Math.min(height, Math.ceil(box.y + box.h * (1 + pad)));
  const w = x1 - x0, h = y1 - y0;
  if (w < 8 || h < 8) return null;
  const sub = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) sub.set(data.subarray(((y + y0) * width + x0) * 4, ((y + y0) * width + x1) * 4), y * w * 4);
  const pts = traceOutline({ data: sub, width: w, height: h, box: { x: box.x - x0, y: box.y - y0, w: box.w, h: box.h } });
  if (!pts || pts.length < 3) return null;
  let area = 0;
  pts.forEach((p, i) => { const q = pts[(i + 1) % pts.length]; area += p.x * q.y - q.x * p.y; });
  const share = Math.abs(area) / 2 / (box.w * box.h);
  return share >= 0.25 && share <= 0.97 ? pts.map((p) => ({ x: p.x + x0, y: p.y + y0 })) : null;
}

async function produce(t: MovedBakeTarget): Promise<MovedBaked | null> {
  const S = skia();
  const input = typeof t.source === "number" ? t.source : t.source.uri;
  const photo = await S.loadData(input, (data) => S.Skia.Image.MakeImageFromEncoded(data));
  if (!photo) return null;
  let region: { data: Uint8Array; width: number; height: number; box: Rect; rect: Rect; sx: number; sy: number };
  try {
    const pw = photo.width(), ph = photo.height();
    const r = movedCrop(t.box, t.look);
    const src = { x: Math.floor(r.x * pw), y: Math.floor(r.y * ph), w: 0, h: 0 };
    src.w = Math.max(1, Math.ceil((r.x + r.w) * pw) - src.x);
    src.h = Math.max(1, Math.ceil((r.y + r.h) * ph) - src.y);
    const scale = Math.min(1, MAX_EDGE / Math.max(src.w, src.h));
    const width = Math.max(1, Math.round(src.w * scale)), height = Math.max(1, Math.round(src.h * scale));
    const sx = width / src.w, sy = height / src.h;
    const box = { x: (t.box.x * pw - src.x) * sx, y: (t.box.y * ph - src.y) * sy, w: t.box.w * pw * sx, h: t.box.h * ph * sy };
    const rect = { x: src.x / pw, y: src.y / ph, w: src.w / pw, h: src.h / ph };
    const data = readRegion(S, photo, { src, width, height, box, rect });
    if (!data) return null;
    region = { data, width, height, box, rect, sx: (pw * sx), sy: (ph * sy) };
  } finally {
    photo.dispose();
  }
  await idle();
  const { data, width, height, box, rect } = region;
  // Photo fractions to crop pixels, and back.
  const toPx = (p: Pt) => ({ x: (p.x - rect.x) * (width / rect.w), y: (p.y - rect.y) * (height / rect.h) });
  const style = movedStyle(t.type);
  // (A picture, a box, a clock's face: its own box is its shape, truer than any trace of it.)
  const outline = t.outline && t.outline.length >= 3 ? t.outline.map(toPx) : style.cut === "soft" ? traced(data, width, height, box) : null;
  await idle();
  const shift = { dx: t.look.dx * (width / rect.w), dy: t.look.dy * (height / rect.h) };
  // (Between its steps a frame or two goes by: never the idle waits, which a busy room may not give for a while.)
  const plain = await movedFillAsync({ data, width, height, box, outline, variant: t.variant, ...style, seed: seedOf(t.id), shift }, breath);
  await idle();
  const make = (bytes: Uint8Array, w: number, h: number) => S.Skia.Image.MakeImage(
    { width: w, height: h, colorType: S.ColorType.RGBA_8888, alphaType: S.AlphaType.Unpremul },
    S.Skia.Data.fromBytes(bytes),
    w * 4,
  );
  const patch = make(plain.patch, width, height);
  const pr = plain.piece.rect;
  const piece = make(plain.piece.data, pr.w, pr.h);
  const lit = make(plain.lit, pr.w, pr.h);
  if (!patch || !piece || !lit) return null;
  const fx = (x: number) => rect.x + (x / width) * rect.w, fy = (y: number) => rect.y + (y / height) * rect.h;
  return {
    rect, patch, piece, lit,
    pieceRect: { x: fx(pr.x), y: fy(pr.y), w: (pr.w / width) * rect.w, h: (pr.h / height) * rect.h },
    foot: { x: fx(plain.foot.x), y: fy(plain.foot.y), w: (plain.foot.w / width) * rect.w },
  };
}

/** A short break for the JS thread: a frame drawn, a touch handled. */
const breath = () => new Promise<void>((resolve) => setTimeout(resolve, 16));

function seedOf(id: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 0x01000193) >>> 0;
  return h;
}

/** Bakes the moved thing (or returns it baked already); null when it can't be. */
export function bakeMoved(t: MovedBakeTarget): Promise<MovedBaked | null> {
  if (!skiaAvailable()) return Promise.resolve(null);
  const key = movedKey(t);
  const known = done.get(key);
  if (known !== undefined) return Promise.resolve(known);
  const inFlight = pending.get(key);
  if (inFlight) return inFlight;
  const work = idle()
    .then(() => produce(t))
    .catch(() => null)
    .then((b) => {
      done.set(key, b);
      pending.delete(key);
      return b;
    });
  pending.set(key, work);
  return work;
}

/** The moved thing once baked: undefined while it bakes, null when it can't be, else its pieces. */
export function useMovedBake(t: MovedBakeTarget | null): MovedBaked | null | undefined {
  const key = t ? movedKey(t) : null;
  const [, setLanded] = useState(0);
  useEffect(() => {
    if (!key || !t || done.get(key) !== undefined) return;
    let live = true;
    bakeMoved(t).then(() => {
      if (live) setLanded((n) => n + 1);
    });
    return () => {
      live = false;
    };
    // The key holds everything the bake reads.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return key ? done.get(key) : null;
}
