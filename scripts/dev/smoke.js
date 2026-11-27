// Smoke loop for the web build against the mock: home, then each seeded room
// past its brief (open the envelope, skip to the letter, Begin), screenshotting
// each and printing console errors. Needs the mock (:54321) and the web build
// (:8110) running; see scripts/dev/README.md.
//
//   node scripts/dev/smoke.js [outDir] [size]     # default <tmp>/escapd-smoke, 390x844
"use strict";

const os = require("os");
const path = require("path");
const h = require("./harness");

const ROOMS = [
  ["noir", "11111111-1111-4111-8111-111111111111"],
  ["crime_scene", "22222222-2222-4222-8222-222222222222"],
  ["paranormal", "33333333-3333-4333-8333-333333333333"],
];

/**
 * Tap through the brief: a tap opens the envelope, another has the letter out at once, then Begin
 * (shown before the letter settles, and disabled until then). Headless Chromium draws slowly, so
 * keep tapping whichever is up until the brief is gone.
 */
async function passBrief(s, genre) {
  const brief = `v2-brief-${genre}`;
  await s.waitFor(brief, 60000);
  await s.wait(600);
  const deadline = Date.now() + 90000;
  while ((await s.exists(brief)) && Date.now() < deadline) {
    if (await s.exists("v2-brief-envelope")) {
      await s.tapAt(s.viewport.width / 2, s.viewport.height / 2);
    } else {
      const b = await s.box("v2-brief-begin");
      if (b) await s.tapAt(b.x + b.width / 2, b.y + b.height / 2);
    }
    await s.wait(1000);
  }
  if (await s.exists(brief)) throw new Error("still on the brief after 90s");
}

(async () => {
  const out = process.argv[2] || path.join(os.tmpdir(), "escapd-smoke");
  const size = process.argv[3] || "390x844";
  const report = [];

  const home = await h.open({ size });
  try {
    await home.goto("/");
    await home.waitFor("hub-cards", 60000);
    await home.wait(1500);
    report.push([await home.shot(path.join(out, "home.png")), [...home.errors]]);
  } finally {
    await home.close();
  }

  for (const [genre, id] of ROOMS) {
    const s = await h.open({ size });
    try {
      await s.goto(`/play/${id}`);
      await passBrief(s, genre);
      await s.waitFor("v2-stage", 30000);
      await s.wait(3500); // the arrival settles and the photo is up
      report.push([await s.shot(path.join(out, `room-${genre}.png`)), [...s.errors]]);
    } catch (e) {
      report.push([await s.shot(path.join(out, `room-${genre}-FAILED.png`)), [...s.errors, `smoke: ${e.message}`]]);
    } finally {
      await s.close();
    }
  }

  let failed = false;
  for (const [file, errors] of report) {
    console.log(`${file}${errors.length ? "" : "  (no errors)"}`);
    for (const e of errors) console.log(`  ${e.split("\n")[0].slice(0, 300)}`);
    failed ||= errors.length > 0 || /FAILED/.test(file);
  }
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
