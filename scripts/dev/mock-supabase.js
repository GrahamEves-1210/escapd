#!/usr/bin/env node
// Mock Supabase for the web build: enough of Auth, PostgREST, RPC, Storage and
// Edge Functions to play the three seeded test rooms with no real backend.
//
//   node scripts/dev/mock-supabase.js            # http://localhost:54321
//   PORT=54322 node scripts/dev/mock-supabase.js
//   node scripts/dev/mock-supabase.js --quiet    # no request log
//
// Point the app at it with EXPO_PUBLIC_SUPABASE_URL=http://localhost:54321 and
// any publishable key (see scripts/dev/README.md). Plain Node, no dependencies.
//
// Rooms (The Study from supabase/seed.sql, one per mode, played on the device
// by the v2 planner, src/play2/adapter.ts):
//   11111111-1111-4111-8111-111111111111  noir
//   22222222-2222-4222-8222-222222222222  crime_scene
//   33333333-3333-4333-8333-333333333333  paranormal
// Each room's three photos are painted here (a wall, a desk with a drawer, a
// bookcase, a lamp, a cabinet, a rug, a door) where the seed's hotspots sit,
// and served through room_photos + signed Storage URLs like uploaded photos.
//
// What it answers (from src/lib/escapd-api.ts, src/render/informantLadder.ts):
//   auth:      signup (anonymous), token?grant_type=refresh_token, user (GET/PUT),
//              logout, settings
//   tables:    rooms, puzzle_versions, room_photos, game_sessions, user_settings,
//              generation_jobs, entitlements (select/eq/neq/in/is/order/limit,
//              single/maybeSingle, insert/update/delete)
//   rpc:       get_my_access, start_or_resume_session, abandon_session,
//              submit_action + use_hint (the v1 player, ?v=1, via
//              scripts/trial/engine.js), create_room, register_room_photo,
//              request_room_generation (refused: not entitled), cancel_room_generation
//   storage:   sign, signed GET, upload, remove (room-photos)
//   functions: delete-account, merge-guest, grant-test-entitlement; play-action
//              answers 404 (the seeded rooms are v1, played on the device)
// Not covered: realtime (websocket upgrades are closed), v2 server rooms,
// generation. State lives in memory and is lost on restart; tokens carry the
// user id, so a browser profile keeps its user across mock restarts.
"use strict";

const http = require("http");
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");
const crypto = require("crypto");

const ROOT = path.resolve(__dirname, "..", "..");
const PORT = Number(process.env.PORT || 54321);
const QUIET = process.argv.includes("--quiet");

// ---------------------------------------------------------------------------
// The seeded room and the v1 engine
// ---------------------------------------------------------------------------

const SEED = fs.readFileSync(path.join(ROOT, "supabase/seed.sql"), "utf8");
function seedJson(variable) {
  const m = SEED.match(new RegExp(`${variable} jsonb := \\$json\\$([\\s\\S]*?)\\$json\\$`));
  if (!m) throw new Error(`${variable} not found in supabase/seed.sql`);
  return JSON.parse(m[1]);
}
const STUDY_PUBLIC = seedJson("v_public");
const STUDY_SECRET = seedJson("v_secret");

// scripts/trial/engine.js mirrors submit_action/use_hint/start_or_resume_session in SQL.
// It is an ES module with no imports; load it as play.html does (exports stripped).
const engine = (() => {
  const src = fs.readFileSync(path.join(ROOT, "scripts/trial/engine.js"), "utf8");
  const names = [...src.matchAll(/^export (?:const|function) (\w+)/gm)].map((m) => m[1]);
  const body = src.replace(/^export /gm, "") + `\nreturn { ${names.join(", ")} };`;
  return new Function(body)();
})();

const MODES = [
  { genre: "noir", id: "11111111-1111-4111-8111-111111111111" },
  { genre: "crime_scene", id: "22222222-2222-4222-8222-222222222222" },
  { genre: "paranormal", id: "33333333-3333-4333-8333-333333333333" },
];
const PHOTO_W = 900;
const PHOTO_H = 1200;
const BUCKET = "room-photos";
const EPOCH = "2026-11-01T12:00:00.000Z";

const idWithTail = (roomId, tail) => roomId.slice(0, 24) + tail.padStart(12, "0");
const versionIdOf = (roomId) => idWithTail(roomId, "a1");
const photoIdOf = (roomId, i) => idWithTail(roomId, `b${i}`);
const photoPathOf = (roomId, i) => `mock/${roomId}/${i}.png`;

const ROOMS = MODES.map(({ genre, id }, n) => {
  const photos = STUDY_PUBLIC.photos.map((_, i) => ({ photo_id: photoIdOf(id, i) }));
  const def = { ...STUDY_PUBLIC, genre, photos };
  return {
    genre,
    id,
    def,
    room: {
      id, owner_id: null, kind: "custom", title: def.title, description: "A mock room (scripts/dev/mock-supabase.js).",
      status: "ready", current_version_id: versionIdOf(id), metadata: {}, genre,
      // Newest first in listMyRooms: keep the seed order stable.
      last_activity_at: EPOCH, created_at: new Date(Date.parse(EPOCH) - n * 60000).toISOString(), updated_at: EPOCH,
    },
    version: {
      id: versionIdOf(id), room_id: id, owner_id: null, version: 1, schema_version: 1, status: "published",
      public_definition: def, content_hash: crypto.createHash("sha256").update(JSON.stringify(def)).digest("hex"),
      generation_job_id: null, created_at: EPOCH,
    },
    photos: photos.map((p, i) => ({
      id: p.photo_id, room_id: id, owner_id: null, bucket_id: BUCKET, storage_path: photoPathOf(id, i), position: i,
      mime_type: "image/png", byte_size: null, width: PHOTO_W, height: PHOTO_H, created_at: EPOCH,
    })),
  };
});
const roomById = new Map(ROOMS.map((r) => [r.id, r]));
const roomByVersion = new Map(ROOMS.map((r) => [r.version.id, r]));

// ---------------------------------------------------------------------------
// Painted placeholder photos (PNG via zlib)
// ---------------------------------------------------------------------------

const PALETTES = {
  noir: { wall: [92, 58, 46], wall2: [70, 44, 36], wood: [104, 64, 38], woodDark: [62, 38, 24], floor: [58, 40, 30], light: [255, 214, 150], metal: [190, 160, 90], rug: [120, 36, 40] },
  crime_scene: { wall: [112, 118, 128], wall2: [92, 98, 108], wood: [120, 90, 60], woodDark: [74, 56, 40], floor: [70, 66, 62], light: [236, 242, 255], metal: [180, 180, 186], rug: [60, 80, 110] },
  paranormal: { wall: [46, 74, 68], wall2: [34, 56, 52], wood: [74, 58, 42], woodDark: [44, 34, 26], floor: [38, 40, 38], light: [200, 255, 220], metal: [150, 170, 150], rug: [76, 48, 96] },
};

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

class Canvas {
  constructor(w, h) {
    this.w = w;
    this.h = h;
    this.px = new Float32Array(w * h * 3);
  }
  X(f) { return Math.round(f * this.w); }
  Y(f) { return Math.round(f * this.h); }
  set(x, y, c, a = 1) {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const i = (y * this.w + x) * 3;
    this.px[i] += (c[0] - this.px[i]) * a;
    this.px[i + 1] += (c[1] - this.px[i + 1]) * a;
    this.px[i + 2] += (c[2] - this.px[i + 2]) * a;
  }
  /** Rect in image fractions; color may be a function (u, v) -> rgb over the rect. */
  rect(x, y, w, h, color, a = 1) {
    const x0 = this.X(x), y0 = this.Y(y), x1 = this.X(x + w), y1 = this.Y(y + h);
    for (let py = y0; py < y1; py++) {
      for (let px = x0; px < x1; px++) {
        const c = typeof color === "function" ? color((px - x0) / Math.max(1, x1 - x0), (py - y0) / Math.max(1, y1 - y0)) : color;
        this.set(px, py, c, a);
      }
    }
  }
  /** A frame of thickness t (fractions of width) inside the rect. */
  frame(x, y, w, h, t, color) {
    const ty = (t * this.w) / this.h;
    this.rect(x, y, w, ty, color);
    this.rect(x, y + h - ty, w, ty, color);
    this.rect(x, y, t, h, color);
    this.rect(x + w - t, y, t, h, color);
  }
  ellipse(cx, cy, rx, ry, color, a = 1) {
    const x0 = this.X(cx - rx), x1 = this.X(cx + rx), y0 = this.Y(cy - ry), y1 = this.Y(cy + ry);
    for (let py = y0; py <= y1; py++) {
      for (let px = x0; px <= x1; px++) {
        const u = (px / this.w - cx) / rx, v = (py / this.h - cy) / ry;
        const d = u * u + v * v;
        if (d <= 1) this.set(px, py, typeof color === "function" ? color(d) : color, a * Math.min(1, (1 - d) * 40));
      }
    }
  }
  /** Trapezoid: top edge [tx0, tx1] at y0, bottom edge [bx0, bx1] at y1. */
  trapezoid(y0, y1, tx0, tx1, bx0, bx1, color) {
    const p0 = this.Y(y0), p1 = this.Y(y1);
    for (let py = p0; py < p1; py++) {
      const t = (py - p0) / Math.max(1, p1 - p0);
      const xa = this.X(tx0 + (bx0 - tx0) * t), xb = this.X(tx1 + (bx1 - tx1) * t);
      for (let px = xa; px < xb; px++) this.set(px, py, typeof color === "function" ? color(t) : color);
    }
  }
  /** Additive light pool around (cx, cy), radius r as a share of width. */
  glow(cx, cy, r, color, strength) {
    const R = r * this.w;
    const x0 = Math.max(0, this.X(cx) - R), x1 = Math.min(this.w, this.X(cx) + R);
    const y0 = Math.max(0, this.Y(cy) - R), y1 = Math.min(this.h, this.Y(cy) + R);
    for (let py = Math.floor(y0); py < y1; py++) {
      for (let px = Math.floor(x0); px < x1; px++) {
        const d = Math.hypot(px - cx * this.w, py - cy * this.h) / R;
        if (d >= 1) continue;
        const k = strength * (1 - d) * (1 - d);
        const i = (py * this.w + px) * 3;
        for (let c = 0; c < 3; c++) this.px[i + c] += (color[c] / 255) * k * 120;
      }
    }
  }
  vignette(amount) {
    for (let py = 0; py < this.h; py++) {
      for (let px = 0; px < this.w; px++) {
        const u = px / this.w - 0.5, v = py / this.h - 0.5;
        const k = 1 - amount * Math.min(1, (u * u + v * v) * 2.2);
        const i = (py * this.w + px) * 3;
        this.px[i] *= k;
        this.px[i + 1] *= k;
        this.px[i + 2] *= k;
      }
    }
  }
  png() {
    const row = this.w * 3 + 1;
    const raw = Buffer.alloc(row * this.h);
    for (let y = 0; y < this.h; y++) {
      raw[y * row] = 0;
      for (let x = 0; x < this.w * 3; x++) raw[y * row + 1 + x] = Math.max(0, Math.min(255, Math.round(this.px[y * this.w * 3 + x])));
    }
    const chunk = (type, data) => {
      const len = Buffer.alloc(4);
      len.writeUInt32BE(data.length);
      const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
      const crc = Buffer.alloc(4);
      crc.writeUInt32BE(zlib.crc32(body) >>> 0);
      return Buffer.concat([len, body, crc]);
    };
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(this.w, 0);
    ihdr.writeUInt32BE(this.h, 4);
    ihdr.set([8, 2, 0, 0, 0], 8); // 8-bit RGB
    return Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw, { level: 9 })), chunk("IEND", Buffer.alloc(0)),
    ]);
  }
}

const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const shade = (c, k) => [c[0] * k, c[1] * k, c[2] * k];

function paintRoomShell(cv, pal, floorY, r) {
  // Wallpaper: a vertical gradient with soft stripes; a dado rail; the floorboards.
  cv.rect(0, 0, 1, floorY, (u, v) => {
    const stripe = Math.sin(u * Math.PI * 2 * 14) > 0.6 ? 0.93 : 1;
    return shade(mix(pal.wall2, pal.wall, v * 0.8), stripe * (0.75 + 0.25 * v));
  });
  cv.rect(0, floorY - 0.16, 1, 0.012, shade(pal.woodDark, 1.1));
  cv.rect(0, floorY - 0.148, 1, 0.148, (u, v) => shade(pal.wall2, 0.85 + 0.1 * v));
  cv.rect(0, floorY - 0.02, 1, 0.02, pal.woodDark);
  cv.rect(0, floorY, 1, 1 - floorY, (u, v) => {
    const board = Math.floor((u + v * 0.3) * 9) % 2 === 0 ? 1 : 0.9;
    return shade(pal.floor, board * (0.8 + 0.35 * v));
  });
  for (let i = 0; i < 6; i++) cv.rect(0, floorY + (i + 1) * ((1 - floorY) / 7), 1, 0.002, shade(pal.floor, 0.6));
  void r;
}

function paintLamp(cv, pal, x, shadeTop, height, base) {
  // A table or floor lamp: a trapezoid shade, a stem, a base; and its pool of light.
  const w = 0.13;
  cv.glow(x, shadeTop + 0.05, 0.42, pal.light, 0.7);
  cv.rect(x - 0.006, shadeTop + 0.06, 0.012, height, shade(pal.metal, 0.8));
  cv.ellipse(x, shadeTop + 0.06 + height, 0.05, 0.012, shade(pal.metal, 0.7));
  cv.trapezoid(shadeTop, shadeTop + 0.075, x - w * 0.3, x + w * 0.3, x - w * 0.5, x + w * 0.5, (t) => mix(pal.light, shade(pal.light, 0.75), t));
  cv.ellipse(x, shadeTop + 0.076, w * 0.5, 0.008, shade(pal.light, 1.1));
  void base;
}

function paintPhoto(genre, index) {
  const pal = PALETTES[genre];
  const cv = new Canvas(PHOTO_W, PHOTO_H);
  const r = rng(index * 97 + genre.length * 13);
  const spots = STUDY_PUBLIC.hotspots.filter((h) => h.photo_index === index).map((h) => [h.object_label, h.shape]);
  const at = (label) => (spots.find(([l]) => l === label) || [])[1];

  if (index === 0) {
    paintRoomShell(cv, pal, 0.74, r);
    // A framed picture over the desk.
    cv.rect(0.12, 0.16, 0.22, 0.16, shade(pal.woodDark, 0.9));
    cv.rect(0.135, 0.172, 0.19, 0.136, (u, v) => mix([150, 140, 120], [80, 90, 70], v + 0.2 * Math.sin(u * 6)));
    // The desk: a top, two legs, a drawer at the seed's hotspot.
    const d = at("drawer") || { x: 0.1, y: 0.55, w: 0.25, h: 0.12 };
    cv.rect(0.04, d.y - 0.035, 0.46, 0.03, shade(pal.wood, 1.15));
    cv.rect(0.05, d.y - 0.005, 0.44, d.h + 0.04, (u, v) => shade(pal.wood, 0.85 + 0.1 * Math.sin(u * 40) * 0.2));
    cv.rect(0.05, d.y + d.h + 0.035, 0.03, 0.74 - (d.y + d.h + 0.035), pal.woodDark);
    cv.rect(0.46, d.y + d.h + 0.035, 0.03, 0.74 - (d.y + d.h + 0.035), pal.woodDark);
    cv.rect(d.x, d.y, d.w, d.h, (u, v) => shade(pal.wood, 1.05 - 0.15 * v));
    cv.frame(d.x, d.y, d.w, d.h, 0.006, pal.woodDark);
    cv.ellipse(d.x + d.w / 2, d.y + d.h / 2, 0.018, 0.01, pal.metal);
    // Papers and a book on the desk.
    cv.rect(0.12, d.y - 0.05, 0.12, 0.016, [230, 224, 205]);
    cv.rect(0.26, d.y - 0.06, 0.07, 0.025, [120, 30, 30]);
    // The bookcase.
    const b = at("bookshelf") || { x: 0.55, y: 0.1, w: 0.35, h: 0.6 };
    cv.rect(b.x, b.y, b.w, b.h + 0.04, shade(pal.woodDark, 1.1));
    const shelves = 5;
    for (let s = 0; s < shelves; s++) {
      const sy = b.y + 0.02 + (s * (b.h - 0.01)) / shelves;
      const sh = (b.h - 0.01) / shelves - 0.018;
      cv.rect(b.x + 0.015, sy, b.w - 0.03, sh, shade(pal.woodDark, 0.6));
      let x = b.x + 0.02;
      while (x < b.x + b.w - 0.04) {
        const bw = 0.012 + r() * 0.018;
        const bh = sh * (0.7 + r() * 0.28);
        const hue = [[130, 40, 40], [40, 70, 110], [60, 90, 50], [150, 120, 60], [90, 60, 100], [180, 170, 150]][Math.floor(r() * 6)];
        cv.rect(x, sy + sh - bh, bw, bh, (u) => shade(hue, 0.75 + 0.3 * Math.sin(u * Math.PI)));
        x += bw + 0.002;
        if (r() < 0.08) x += 0.03;
      }
      cv.rect(b.x + 0.01, sy + sh, b.w - 0.02, 0.018, shade(pal.wood, 1.1));
    }
    paintLamp(cv, pal, 0.4, d.y - 0.2, 0.12);
  } else if (index === 1) {
    paintRoomShell(cv, pal, 0.68, r);
    // A tall cabinet with a keyhole.
    const c = at("cabinet") || { x: 0.05, y: 0.2, w: 0.3, h: 0.45 };
    cv.rect(c.x, c.y, c.w, c.h + 0.03, (u, v) => shade(pal.wood, 0.9 + 0.1 * v));
    cv.frame(c.x, c.y, c.w, c.h + 0.03, 0.01, pal.woodDark);
    cv.rect(c.x + c.w / 2 - 0.003, c.y, 0.006, c.h + 0.03, pal.woodDark);
    cv.frame(c.x + 0.03, c.y + 0.03, c.w / 2 - 0.05, c.h - 0.04, 0.005, shade(pal.woodDark, 1.2));
    cv.frame(c.x + c.w / 2 + 0.02, c.y + 0.03, c.w / 2 - 0.05, c.h - 0.04, 0.005, shade(pal.woodDark, 1.2));
    cv.ellipse(c.x + c.w / 2 + 0.025, c.y + c.h * 0.5, 0.012, 0.012, pal.metal);
    cv.rect(c.x + c.w / 2 + 0.022, c.y + c.h * 0.5, 0.006, 0.018, [20, 16, 14]);
    // A rug with a border, one corner curled.
    const g = at("rug") || { x: 0.2, y: 0.7, w: 0.6, h: 0.25 };
    cv.trapezoid(g.y, g.y + g.h, g.x + 0.06, g.x + g.w - 0.06, g.x - 0.02, g.x + g.w + 0.02, (t) => shade(pal.rug, 0.8 + 0.3 * t));
    cv.trapezoid(g.y + 0.025, g.y + g.h - 0.025, g.x + 0.1, g.x + g.w - 0.1, g.x + 0.04, g.x + g.w - 0.04, (t) => shade(mix(pal.rug, [200, 170, 110], 0.25), 0.8 + 0.3 * t));
    cv.trapezoid(g.y + g.h - 0.05, g.y + g.h, g.x + g.w - 0.05, g.x + g.w + 0.02, g.x + g.w - 0.12, g.x + g.w + 0.02, shade(pal.rug, 0.5));
    // A window with the night outside, and a floor lamp.
    cv.rect(0.48, 0.12, 0.3, 0.32, shade(pal.woodDark, 1.1));
    cv.rect(0.495, 0.132, 0.27, 0.296, (u, v) => mix([20, 28, 48], [50, 60, 90], v));
    cv.rect(0.627, 0.132, 0.008, 0.296, shade(pal.woodDark, 1.1));
    cv.rect(0.495, 0.275, 0.27, 0.006, shade(pal.woodDark, 1.1));
    paintLamp(cv, pal, 0.86, 0.3, 0.32);
  } else {
    paintRoomShell(cv, pal, 0.86, r);
    // The door, panelled, with a handle.
    const d = at("door") || { x: 0.35, y: 0.05, w: 0.3, h: 0.9 };
    cv.rect(d.x - 0.025, d.y - 0.02, d.w + 0.05, d.h + 0.02, shade(pal.woodDark, 0.9));
    cv.rect(d.x, d.y, d.w, d.h - 0.005, (u, v) => shade(pal.wood, 0.85 + 0.15 * Math.sin(u * 3)));
    for (const [py, ph] of [[0.06, 0.3], [0.42, 0.42]]) {
      cv.frame(d.x + 0.035, d.y + py * d.h + 0.02, d.w - 0.07, ph * d.h, 0.007, shade(pal.woodDark, 1.1));
    }
    cv.ellipse(d.x + d.w - 0.045, d.y + d.h * 0.52, 0.018, 0.012, pal.metal);
    cv.rect(d.x + d.w - 0.05, d.y + d.h * 0.55, 0.01, 0.02, [20, 16, 14]);
    // A side table with a lamp.
    cv.rect(0.73, 0.62, 0.2, 0.025, shade(pal.wood, 1.1));
    cv.rect(0.75, 0.645, 0.02, 0.215, pal.woodDark);
    cv.rect(0.89, 0.645, 0.02, 0.215, pal.woodDark);
    paintLamp(cv, pal, 0.83, 0.46, 0.08);
    // A coat hook on the left.
    cv.rect(0.12, 0.3, 0.12, 0.02, shade(pal.woodDark, 1.2));
    cv.ellipse(0.17, 0.42, 0.06, 0.11, shade([60, 50, 46], 1));
  }
  cv.vignette(genre === "paranormal" ? 0.6 : 0.45);
  return cv.png();
}

const photoCache = new Map();
function photoPng(storagePath) {
  const m = storagePath.match(/^mock\/([0-9a-f-]+)\/(\d+)\.png$/);
  const room = m && roomById.get(m[1]);
  if (!room) return null;
  if (!photoCache.has(storagePath)) photoCache.set(storagePath, paintPhoto(room.genre, Number(m[2])));
  return photoCache.get(storagePath);
}

// ---------------------------------------------------------------------------
// State (in memory)
// ---------------------------------------------------------------------------

const users = new Map(); // id -> user
const sessions = []; // game_sessions rows, engine-shaped extras kept on the row
const settings = new Map(); // user_id -> user_settings row
const draftRooms = []; // rooms made by create_room
const uploadedPhotos = []; // room_photos rows from register_room_photo
const uploads = new Map(); // storage path -> { body, type }

const nowIso = () => new Date().toISOString();
const uuid = () => crypto.randomUUID();
const b64url = (s) => Buffer.from(s).toString("base64url");

function userFor(id) {
  if (!users.has(id)) {
    const t = nowIso();
    users.set(id, {
      id, aud: "authenticated", role: "authenticated", email: "", phone: "", is_anonymous: true,
      app_metadata: { provider: "anonymous", providers: [] }, user_metadata: {}, identities: [],
      created_at: t, updated_at: t, last_sign_in_at: t,
    });
  }
  return users.get(id);
}

function sessionFor(user) {
  const expiresIn = 3600;
  const exp = Math.floor(Date.now() / 1000) + expiresIn;
  const claims = {
    iss: `http://localhost:${PORT}/auth/v1`, sub: user.id, aud: "authenticated", exp, iat: exp - expiresIn,
    role: "authenticated", is_anonymous: user.is_anonymous, email: user.email, session_id: uuid(),
  };
  const jwt = `${b64url(JSON.stringify({ alg: "HS256", typ: "JWT" }))}.${b64url(JSON.stringify(claims))}.${b64url("mock-signature")}`;
  return {
    access_token: jwt, token_type: "bearer", expires_in: expiresIn, expires_at: exp,
    // The refresh token carries the user id, so a stored session survives a mock restart.
    refresh_token: `mockrt.${user.id}.${crypto.randomBytes(6).toString("hex")}`, user,
  };
}

/** The signed-in user's id from the bearer token, or null (anon key only). */
function uidOf(req) {
  const auth = req.headers.authorization || "";
  const token = auth.replace(/^Bearer\s+/i, "");
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try {
    const claims = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
    if (!claims.sub) return null;
    userFor(claims.sub);
    return claims.sub;
  } catch {
    return null;
  }
}

function settingsFor(uid) {
  if (!settings.has(uid)) {
    const t = nowIso();
    settings.set(uid, {
      user_id: uid, sound_enabled: true, music_enabled: true, haptics_enabled: true, hints_enabled: true,
      reduced_motion: false, locale: "en", marketing_opt_in: false, analytics_opt_in: false, created_at: t, updated_at: t,
    });
  }
  return settings.get(uid);
}

/** A game_sessions row as the API returns it (engine ms timestamps to ISO). */
function sessionRow(s) {
  const { _engine, ...row } = s;
  void _engine;
  return { ...row, code_locked_until: s.code_locked_until == null ? null : new Date(s.code_locked_until).toISOString() };
}

/** The rows of a table this user can read (RLS, roughly). */
function tableRows(table, uid) {
  switch (table) {
    case "rooms":
      // The seeded rooms read as the player's own (kind custom), so home lists them.
      return [...ROOMS.map((r) => ({ ...r.room, owner_id: uid })), ...draftRooms.filter((r) => r.owner_id === uid)];
    case "puzzle_versions":
      return ROOMS.map((r) => r.version);
    case "room_photos":
      return [...ROOMS.flatMap((r) => r.photos.map((p) => ({ ...p, owner_id: uid }))), ...uploadedPhotos.filter((p) => p.owner_id === uid)];
    case "game_sessions":
      return sessions.filter((s) => s.user_id === uid).map(sessionRow);
    case "user_settings":
      return uid ? [settingsFor(uid)] : [];
    case "generation_jobs":
    case "entitlements":
      return [];
    default:
      return null;
  }
}

// ---------------------------------------------------------------------------
// PostgREST
// ---------------------------------------------------------------------------

function parseValue(v) {
  if (v === "null") return null;
  if (v === "true") return true;
  if (v === "false") return false;
  return v;
}

function matches(row, filters) {
  return filters.every(({ col, op, val, not }) => {
    const cell = row[col];
    let ok;
    const s = cell == null ? cell : String(cell);
    switch (op) {
      case "eq": ok = s === val; break;
      case "neq": ok = s !== val; break;
      case "gt": ok = s > val; break;
      case "gte": ok = s >= val; break;
      case "lt": ok = s < val; break;
      case "lte": ok = s <= val; break;
      case "is": ok = cell === parseValue(val) || (val === "null" && cell == null); break;
      case "in": ok = val.replace(/^\(|\)$/g, "").split(",").map((x) => x.replace(/^"|"$/g, "")).includes(s); break;
      case "like": case "ilike": {
        const re = new RegExp(`^${val.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/%/g, ".*")}$`, op === "ilike" ? "i" : "");
        ok = s != null && re.test(s);
        break;
      }
      default: ok = true;
    }
    return not ? !ok : ok;
  });
}

function parseQuery(url) {
  const filters = [];
  let select = "*", order = [], limit = null, offset = 0;
  for (const [key, value] of url.searchParams) {
    if (key === "select") select = value;
    else if (key === "order") {
      order = value.split(",").map((o) => {
        const [col, dir] = o.split(".");
        return { col, desc: dir === "desc" };
      });
    } else if (key === "limit") limit = Number(value);
    else if (key === "offset") offset = Number(value);
    else if (key === "on_conflict" || key === "columns") continue;
    else {
      const m = value.match(/^(not\.)?(\w+)\.(.*)$/);
      if (m) filters.push({ col: key, not: !!m[1], op: m[2], val: m[3] });
    }
  }
  return { filters, select, order, limit, offset };
}

function project(row, select) {
  if (!select || select.trim() === "*") return row;
  const cols = select.split(",").map((c) => c.trim()).filter(Boolean);
  if (cols.includes("*")) return row;
  const out = {};
  for (const c of cols) {
    const name = c.split(/[:(]/)[0];
    if (name in row) out[name] = row[name];
  }
  return out;
}

const pgError = (status, code, message, details = null) => ({ status, body: { code, message, details, hint: null } });

function restTable(req, url, table, uid, body) {
  const rows = tableRows(table, uid);
  if (rows === null) return pgError(404, "42P01", `relation "public.${table}" does not exist`);
  const q = parseQuery(url);
  const prefer = String(req.headers.prefer || "");
  const wantObject = /vnd\.pgrst\.object/.test(String(req.headers.accept || ""));
  const returnRep = /return=representation/.test(prefer);

  let result;
  if (req.method === "GET" || req.method === "HEAD") {
    result = rows.filter((r) => matches(r, q.filters));
    for (const { col, desc } of [...q.order].reverse()) {
      result.sort((a, b) => (a[col] === b[col] ? 0 : (a[col] > b[col] ? 1 : -1) * (desc ? -1 : 1)));
    }
    result = result.slice(q.offset, q.limit == null ? undefined : q.offset + q.limit);
  } else if (req.method === "PATCH") {
    result = [];
    for (const r of rows.filter((row) => matches(row, q.filters))) {
      if (table === "user_settings") {
        Object.assign(settingsFor(uid), body, { updated_at: nowIso() });
        result.push(settingsFor(uid));
      } else if (table === "rooms") {
        const draft = draftRooms.find((d) => d.id === r.id);
        if (draft) Object.assign(draft, body, { updated_at: nowIso() });
        result.push({ ...r, ...body });
      } else {
        result.push({ ...r, ...body });
      }
    }
  } else if (req.method === "DELETE") {
    result = rows.filter((r) => matches(r, q.filters));
    for (const r of result) {
      const i = uploadedPhotos.findIndex((p) => p.id === r.id);
      if (table === "room_photos" && i >= 0) uploadedPhotos.splice(i, 1);
      const j = sessions.findIndex((s) => s.id === r.id);
      if (table === "game_sessions" && j >= 0) sessions.splice(j, 1);
    }
  } else if (req.method === "POST") {
    result = (Array.isArray(body) ? body : [body]).map((r) => ({ id: uuid(), created_at: nowIso(), ...r }));
    if (table === "room_photos") uploadedPhotos.push(...result.map((r) => ({ ...r, owner_id: uid })));
  } else {
    return pgError(405, "PGRST105", "method not allowed");
  }

  result = result.map((r) => project(r, q.select));
  const headers = { "Content-Range": `${result.length ? `0-${result.length - 1}` : "*"}/${result.length}` };
  if (req.method !== "GET" && req.method !== "HEAD" && !returnRep) return { status: 204, headers, body: null };
  if (wantObject) {
    if (result.length !== 1) {
      return pgError(406, "PGRST116", "JSON object requested, multiple (or no) rows returned", `The result contains ${result.length} rows`);
    }
    return { status: 200, headers, body: result[0] };
  }
  return { status: 200, headers, body: result };
}

// ---------------------------------------------------------------------------
// RPC
// ---------------------------------------------------------------------------

function findSession(uid, id) {
  return sessions.find((s) => s.id === id && s.user_id === uid) || null;
}

/** The engine-shaped session (ms timestamps) for scripts/trial/engine.js. */
const engineView = (s) => ({ ...s, state: s.state });

function applyEngine(row, next) {
  row.status = next.status;
  row.state = next.state;
  row.action_count = next.action_count;
  row.wrong_answer_count = next.wrong_answer_count;
  row.hints_used = next.hints_used;
  row.hint_progress = next.hint_progress;
  row.code_wrong_streak = next.code_wrong_streak;
  row.code_locked_until = next.code_locked_until;
  row.last_played_at = nowIso();
  row.updated_at = row.last_played_at;
}

function rpc(name, args, uid) {
  const raise = (message, code = "P0001", status = 400) => pgError(status, code, message);
  if (!uid && name !== "get_my_access") return raise("not authenticated", "42501", 401);
  switch (name) {
    case "get_my_access": {
      const user = uid ? userFor(uid) : null;
      return {
        status: 200,
        body: {
          user_id: uid, is_anonymous: user ? user.is_anonymous : true, tutorial_completed: false,
          has_custom_rooms_entitlement: false, entitlement_status: null, entitlement_expires_at: null, will_renew: null,
          can_generate: false, generations_used: 0, generations_cap: 0, min_photos_per_room: 3, max_photos_per_room: 8,
        },
      };
    }
    case "start_or_resume_session": {
      const room = roomById.get(args.p_room_id);
      if (!room) return raise("room not found or not playable", "P0002", 404);
      let row = sessions.find((s) => s.user_id === uid && s.room_id === room.id && s.status === "active");
      if (!row) {
        const previous = sessions.filter((s) => s.user_id === uid && s.room_id === room.id).at(-1) || null;
        const fresh = engine.createSession(room.def, previous ? engineView(previous) : null);
        const t = nowIso();
        row = {
          id: uuid(), user_id: uid, room_id: room.id, puzzle_version_id: room.version.id, status: "active",
          state: fresh.state, action_count: 0, wrong_answer_count: 0, hints_used: 0, hint_progress: {},
          code_wrong_streak: fresh.code_wrong_streak, code_locked_until: fresh.code_locked_until,
          started_at: t, last_played_at: t, completed_at: null, created_at: t, updated_at: t,
        };
        sessions.push(row);
      }
      return { status: 200, body: sessionRow(row) };
    }
    case "abandon_session": {
      const row = findSession(uid, args.p_session_id);
      if (!row) return raise("session not found", "P0002", 404);
      if (row.status === "active") row.status = "abandoned";
      row.updated_at = nowIso();
      return { status: 200, body: sessionRow(row) };
    }
    case "submit_action": {
      const row = findSession(uid, args.p_session_id);
      if (!row) return raise("session not found", "P0002", 404);
      const room = roomByVersion.get(row.puzzle_version_id);
      try {
        const { session, result } = engine.submitAction(engineView(row), room.def, STUDY_SECRET, args.p_action);
        applyEngine(row, session);
        if (result.completed && row.status === "completed" && !row.completed_at) row.completed_at = nowIso();
        return { status: 200, body: result };
      } catch (e) {
        return raise(e.message);
      }
    }
    case "use_hint": {
      const row = findSession(uid, args.p_session_id);
      if (!row) return raise("session not found", "P0002", 404);
      const room = roomByVersion.get(row.puzzle_version_id);
      try {
        const { session, result } = engine.useHint(engineView(row), room.def, STUDY_SECRET, args.p_rung, {
          hintsEnabled: settingsFor(uid).hints_enabled,
        });
        applyEngine(row, session);
        return { status: 200, body: result };
      } catch (e) {
        return raise(e.message);
      }
    }
    case "create_room": {
      const t = nowIso();
      const room = {
        id: uuid(), owner_id: uid, kind: "custom", title: args.p_title || "Untitled room", description: null, status: "draft",
        current_version_id: null, metadata: {}, genre: args.p_genre || "noir", last_activity_at: t, created_at: t, updated_at: t,
      };
      draftRooms.push(room);
      return { status: 200, body: room };
    }
    case "register_room_photo": {
      const row = {
        id: uuid(), room_id: args.p_room_id, owner_id: uid, bucket_id: BUCKET, storage_path: args.p_storage_path,
        position: args.p_position, mime_type: uploads.get(args.p_storage_path)?.type || "image/jpeg", byte_size: null,
        width: args.p_width, height: args.p_height, created_at: nowIso(),
      };
      uploadedPhotos.push(row);
      return { status: 200, body: row };
    }
    case "request_room_generation":
      return raise("The mock does not generate rooms (no custom_rooms entitlement).", "P0001", 400);
    case "cancel_room_generation":
      return raise("job not found", "P0002", 404);
    default:
      return raise(`function public.${name} not in the mock (scripts/dev/mock-supabase.js)`, "PGRST202", 404);
  }
}

// ---------------------------------------------------------------------------
// HTTP
// ---------------------------------------------------------------------------

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, HEAD, OPTIONS",
  "Access-Control-Expose-Headers": "Content-Range, X-Supabase-Api-Version, Content-Length",
  "Access-Control-Max-Age": "86400",
};

function send(res, status, body, headers = {}) {
  const isBuf = Buffer.isBuffer(body);
  const payload = body == null ? "" : isBuf ? body : JSON.stringify(body);
  res.writeHead(status, {
    ...CORS,
    ...(body == null || isBuf ? {} : { "Content-Type": "application/json; charset=utf-8" }),
    ...headers,
  });
  res.end(payload);
}

function readBody(req) {
  return new Promise((resolve) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => resolve(Buffer.concat(chunks)));
  });
}

const json = (buf) => {
  if (!buf.length) return {};
  try {
    return JSON.parse(buf.toString("utf8"));
  } catch {
    return {};
  }
};

async function handle(req, res) {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const p = url.pathname;
  if (req.method === "OPTIONS") {
    return send(res, 204, null, { "Access-Control-Allow-Headers": req.headers["access-control-request-headers"] || "*" });
  }
  const raw = await readBody(req);
  const uid = uidOf(req);

  // --- Auth -----------------------------------------------------------------
  if (p.startsWith("/auth/v1/")) {
    const route = p.slice("/auth/v1/".length);
    const body = json(raw);
    if (route === "signup" && req.method === "POST") {
      // Anonymous sign-in (no email/password); an email signup is accepted as a confirmed user.
      const user = userFor(uuid());
      if (body.email) Object.assign(user, { email: body.email, is_anonymous: false, app_metadata: { provider: "email", providers: ["email"] } });
      if (body.data) user.user_metadata = body.data;
      return send(res, 200, sessionFor(user));
    }
    if (route === "token" && req.method === "POST") {
      const grant = url.searchParams.get("grant_type");
      if (grant === "refresh_token") {
        const m = String(body.refresh_token || "").match(/^mockrt\.([0-9a-f-]{36})\./);
        if (!m) return send(res, 400, { code: 400, error_code: "refresh_token_not_found", msg: "Invalid Refresh Token: Refresh Token Not Found" });
        return send(res, 200, sessionFor(userFor(m[1])));
      }
      if (grant === "password") {
        const user = [...users.values()].find((u) => u.email === body.email) || userFor(uuid());
        Object.assign(user, { email: body.email, is_anonymous: false });
        return send(res, 200, sessionFor(user));
      }
      return send(res, 400, { code: 400, error_code: "unsupported_grant_type", msg: `grant_type ${grant} not in the mock` });
    }
    if (route === "user") {
      if (!uid) return send(res, 401, { code: 401, error_code: "no_authorization", msg: "This endpoint requires a valid Bearer token" });
      const user = userFor(uid);
      if (req.method === "PUT") {
        if (body.email) user.new_email = body.email; // a confirmation would be emailed
        if (body.data) user.user_metadata = { ...user.user_metadata, ...body.data };
        user.updated_at = nowIso();
      }
      return send(res, 200, user);
    }
    if (route === "logout") return send(res, 204, null);
    if (route === "settings") return send(res, 200, { external: { anonymous_users: true, email: true }, disable_signup: false, mailer_autoconfirm: true });
    if (route === "health") return send(res, 200, { name: "mock-gotrue", version: "mock" });
    if (route === "otp" || route === "recover" || route === "resend") return send(res, 200, {});
    return send(res, 404, { code: 404, error_code: "not_found", msg: `auth route ${route} not in the mock` });
  }

  // --- PostgREST ------------------------------------------------------------
  if (p.startsWith("/rest/v1/")) {
    const rest = decodeURIComponent(p.slice("/rest/v1/".length));
    let out;
    if (rest.startsWith("rpc/")) {
      const args = req.method === "GET" ? Object.fromEntries(url.searchParams) : json(raw);
      out = rpc(rest.slice(4), args, uid);
    } else {
      out = restTable(req, url, rest, uid, json(raw));
    }
    return send(res, out.status, req.method === "HEAD" ? null : out.body, out.headers);
  }

  // --- Storage --------------------------------------------------------------
  if (p.startsWith("/storage/v1/")) {
    const route = decodeURIComponent(p.slice("/storage/v1/".length));
    let m;
    if ((m = route.match(/^object\/sign\/([^/]+)\/(.+)$/))) {
      const [, bucket, objectPath] = m;
      if (req.method === "POST") {
        const token = b64url(JSON.stringify({ url: `${bucket}/${objectPath}`, exp: Math.floor(Date.now() / 1000) + (json(raw).expiresIn || 60) }));
        return send(res, 200, { signedURL: `/object/sign/${bucket}/${objectPath}?token=${token}` });
      }
      const png = photoPng(objectPath);
      if (png) return send(res, 200, png, { "Content-Type": "image/png", "Cache-Control": "public, max-age=3600" });
      const up = uploads.get(objectPath);
      if (up) return send(res, 200, up.body, { "Content-Type": up.type });
      return send(res, 400, { statusCode: "404", error: "not_found", message: "Object not found" });
    }
    if ((m = route.match(/^object\/sign\/([^/]+)$/)) && req.method === "POST") {
      const bucket = m[1];
      const { paths = [], expiresIn = 60 } = json(raw);
      return send(res, 200, paths.map((objectPath) => ({
        path: objectPath, error: null,
        signedURL: `/object/sign/${bucket}/${objectPath}?token=${b64url(JSON.stringify({ url: `${bucket}/${objectPath}`, exp: Math.floor(Date.now() / 1000) + expiresIn }))}`,
      })));
    }
    if ((m = route.match(/^object\/(?:public\/|authenticated\/)?([^/]+)\/(.+)$/))) {
      const [, bucket, objectPath] = m;
      if (req.method === "POST" || req.method === "PUT") {
        uploads.set(objectPath, { body: raw, type: req.headers["content-type"] || "application/octet-stream" });
        return send(res, 200, { Key: `${bucket}/${objectPath}`, Id: uuid() });
      }
      if (req.method === "GET") {
        const png = photoPng(objectPath);
        if (png) return send(res, 200, png, { "Content-Type": "image/png" });
        const up = uploads.get(objectPath);
        if (up) return send(res, 200, up.body, { "Content-Type": up.type });
        return send(res, 400, { statusCode: "404", error: "not_found", message: "Object not found" });
      }
    }
    if ((m = route.match(/^object\/([^/]+)$/)) && req.method === "DELETE") {
      const { prefixes = [] } = json(raw);
      for (const objectPath of prefixes) uploads.delete(objectPath);
      return send(res, 200, prefixes.map((name) => ({ name })));
    }
    return send(res, 404, { statusCode: "404", error: "not_found", message: `storage route ${route} not in the mock` });
  }

  // --- Edge Functions -------------------------------------------------------
  if (p.startsWith("/functions/v1/")) {
    const name = p.slice("/functions/v1/".length);
    if (!uid) return send(res, 401, { error: "unauthorized", message: "Sign in first." });
    if (name === "delete-account") {
      users.delete(uid);
      settings.delete(uid);
      for (let i = sessions.length - 1; i >= 0; i--) if (sessions[i].user_id === uid) sessions.splice(i, 1);
      return send(res, 200, { ok: true });
    }
    if (name === "merge-guest" || name === "grant-test-entitlement") return send(res, 200, { ok: true });
    if (name === "play-action") {
      return send(res, 404, { error: "not_found", message: "The mock has no v2 server rooms (the seeded rooms play on the device)." });
    }
    return send(res, 404, { error: "not_found", message: `function ${name} not in the mock` });
  }

  if (p === "/" || p === "/health") {
    return send(res, 200, { mock: "supabase", rooms: ROOMS.map((r) => ({ id: r.id, genre: r.genre, play: `http://localhost:8110/play/${r.id}` })) });
  }
  return send(res, 404, { message: `no route ${p}` });
}

const server = http.createServer((req, res) => {
  const started = Date.now();
  res.on("finish", () => {
    if (!QUIET) console.log(`${new Date().toISOString().slice(11, 19)} ${req.method} ${req.url.slice(0, 140)} -> ${res.statusCode} (${Date.now() - started}ms)`);
  });
  handle(req, res).catch((e) => {
    console.error(e);
    if (!res.headersSent) send(res, 500, { message: String(e && e.message) });
  });
});
// Realtime: no websocket server; close upgrades so the client backs off.
server.on("upgrade", (req, socket) => socket.destroy());
server.listen(PORT, () => {
  console.log(`mock supabase on http://localhost:${PORT}`);
  for (const r of ROOMS) console.log(`  ${r.genre.padEnd(12)} http://localhost:8110/play/${r.id}`);
});
