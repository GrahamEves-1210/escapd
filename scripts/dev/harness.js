// Playwright helpers for driving the web build (http://localhost:8110 against
// scripts/dev/mock-supabase.js). Plain Node; Playwright and Chromium are
// preinstalled, so require("playwright") works from any directory.
//
//   const h = require("./scripts/dev/harness");
//   const s = await h.open({ size: "390x844" });           // fresh profile
//   // const s = await h.open({ size: "375x667", profile: "alice" }); // named, persistent
//   await s.goto("/play/11111111-1111-4111-8111-111111111111"); // waits for the bundle
//   await s.tap("v2-brief-envelope");                      // by testID (data-testid on web)
//   await s.tapAt(195, 420);                                // by CSS px
//   await s.drag({ x: 100, y: 500 }, { x: 300, y: 500 });   // or drag("some-testid", { dx: 120 })
//   await s.reducedMotion(true);
//   await s.shot("/path/to/room.png");                      // deviceScaleFactor 1 unless scale: N
//   console.log(s.errors);                                 // console errors + page errors so far
//   await s.close();
//
// open() options:
//   size      "390x844" | "375x667" | { width, height }   (default 390x844)
//   profile   undefined = a fresh, throwaway context; a name = a persistent
//             Chromium profile under $ESCAPD_PROFILES or <tmp>/escapd-harness/profiles/<name>
//             (keeps the anonymous session, AsyncStorage saves, settings)
//   reducedMotion  true sets prefers-reduced-motion: reduce from the start
//   scale     deviceScaleFactor (default 1: screenshots at CSS px for checks)
//   base      default http://localhost:8110 (or $ESCAPD_WEB)
//   headless  default true
//   preloadSkia  default true: load CanvasKit before the bundle runs (see below)
//
// Why preloadSkia: on the dev server, expo-router (getRoutesCore.js,
// validateRouteTreeExports, NODE_ENV=development + sync import mode) loads
// every route module while building the route tree, before the root layout's
// Skia gate (src/lib/skiaReady.web.ts) has loaded CanvasKit. Any route that
// imports @shopify/react-native-skia then evaluates Skia.web.js with
// global.CanvasKit undefined, and the first Skia draw throws "Cannot read
// properties of undefined (reading 'PictureRecorder')" (home crashes). A
// production bundle doesn't validate routes, so the gate works there. The
// harness rewrites the dev server's HTML to load canvaskit.js + /canvaskit.wasm
// first and only then add the bundle's <script>, which is the order the gate
// intends. Pass preloadSkia: false to see the page exactly as a browser would.
//
// Also: s.page (the Playwright page), s.waitFor(testID, ms), s.exists(testID),
// s.box(testID), s.text(testID), s.wait(ms), s.clearErrors().
// Run a quick check from the shell: node scripts/dev/harness.js /play/<id> out.png
"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const { chromium } = require("playwright");

const ROOT = path.resolve(__dirname, "..", "..");
const CANVASKIT_JS = path.join(ROOT, "node_modules/canvaskit-wasm/bin/full/canvaskit.js");
const BASE = process.env.ESCAPD_WEB || "http://localhost:8110";
const PROFILES = process.env.ESCAPD_PROFILES || path.join(os.tmpdir(), "escapd-harness", "profiles");

function parseSize(size) {
  if (!size) return { width: 390, height: 844 };
  if (typeof size === "object") return { width: size.width, height: size.height };
  const m = String(size).match(/^(\d+)x(\d+)$/);
  if (!m) throw new Error(`size should look like 390x844, got ${size}`);
  return { width: Number(m[1]), height: Number(m[2]) };
}

const sel = (testID) => `[data-testid="${testID}"]`;

/** Console noise that isn't the app's fault (none of it is an error in the app's own code). */
const IGNORED = [/Download the React DevTools/, /\[HMR\]/, /websocket/i];

/** Serve canvaskit.js and hold the bundle's <script> until CanvasKit is on globalThis (see preloadSkia above). */
async function preloadSkia(context, base) {
  const origin = new URL(base).origin;
  await context.route((url) => url.origin === origin && url.pathname === "/__harness/canvaskit.js", (route) =>
    route.fulfill({ status: 200, contentType: "application/javascript", body: fs.readFileSync(CANVASKIT_JS) }));
  await context.route((url) => url.origin === origin, async (route) => {
    const req = route.request();
    if (req.resourceType() !== "document") return route.fallback();
    const response = await route.fetch();
    const html = await response.text();
    const bundle = html.match(/<script src="([^"]*\.bundle[^"]*)"[^>]*><\/script>/);
    if (!bundle) return route.fulfill({ response, body: html });
    const loader = `<script src="/__harness/canvaskit.js"></script><script>
CanvasKitInit({ locateFile: (f) => "/" + f }).then((ck) => { globalThis.CanvasKit = ck; }, (e) => console.warn("harness: CanvasKit preload failed", e))
  .finally(() => { const s = document.createElement("script"); s.src = ${JSON.stringify(bundle[1])}; document.body.appendChild(s); });
</script>`;
    return route.fulfill({ response, body: html.replace(bundle[0], loader) });
  });
}

async function open(opts = {}) {
  const viewport = parseSize(opts.size);
  const base = opts.base || BASE;
  const contextOptions = {
    viewport,
    deviceScaleFactor: opts.scale ?? 1,
    hasTouch: true,
    reducedMotion: opts.reducedMotion ? "reduce" : "no-preference",
    serviceWorkers: "block",
  };

  // The rewritten page (preloadSkia) is fulfilled by Playwright, so Chromium can't place it in the loopback
  // address space and its Local Network Access checks then block the app's calls to localhost:54321.
  const args = ["--disable-features=LocalNetworkAccessChecks,BlockInsecurePrivateNetworkRequests"];
  let browser = null;
  let context;
  if (opts.profile) {
    const dir = path.join(PROFILES, String(opts.profile));
    fs.mkdirSync(dir, { recursive: true });
    context = await chromium.launchPersistentContext(dir, { headless: opts.headless ?? true, args, ...contextOptions });
  } else {
    browser = await chromium.launch({ headless: opts.headless ?? true, args });
    context = await browser.newContext(contextOptions);
  }
  if (opts.preloadSkia ?? true) await preloadSkia(context, base);
  const page = context.pages()[0] || (await context.newPage());

  const errors = [];
  page.on("console", (msg) => {
    if (msg.type() !== "error") return;
    const text = msg.text();
    if (IGNORED.some((re) => re.test(text))) return;
    errors.push(`console: ${text}`);
  });
  page.on("pageerror", (err) => errors.push(`pageerror: ${err.message}`));
  page.on("requestfailed", (req) => {
    const url = req.url();
    if (/\/realtime\/|hot|\.map$/.test(url)) return;
    errors.push(`requestfailed: ${req.method()} ${url} ${req.failure()?.errorText ?? ""}`);
  });

  const s = {
    page,
    context,
    viewport,
    errors,
    clearErrors() {
      errors.length = 0;
    },
    /** Go to a path and wait for the bundle to run (the first build can take minutes). */
    async goto(p = "/", { timeout = 300000, settle = 800 } = {}) {
      await page.goto(new URL(p, base).toString(), { waitUntil: "load", timeout });
      // The bundle has run once React has put something with a testID on the page.
      await page.waitForFunction(() => !!document.querySelector("[data-testid]"), null, { timeout });
      if (settle) await page.waitForTimeout(settle);
    },
    async waitFor(testID, timeout = 30000) {
      await page.waitForSelector(sel(testID), { state: "visible", timeout });
    },
    async exists(testID) {
      return (await page.$(sel(testID))) !== null;
    },
    async box(testID) {
      const el = await page.$(sel(testID));
      return el ? el.boundingBox() : null;
    },
    async text(testID) {
      const el = await page.$(sel(testID));
      return el ? el.innerText() : null;
    },
    /** Tap the centre (or { fx, fy } fractions) of the element with this testID. */
    async tap(testID, { timeout = 30000, fx = 0.5, fy = 0.5 } = {}) {
      await s.waitFor(testID, timeout);
      const b = await s.box(testID);
      if (!b) throw new Error(`no box for ${testID}`);
      await s.tapAt(b.x + b.width * fx, b.y + b.height * fy);
    },
    /** A mouse press and release at CSS px (RN web and gesture-handler both take pointer events). */
    async tapAt(x, y, { hold = 60 } = {}) {
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.waitForTimeout(hold);
      await page.mouse.up();
    },
    /** A finger tap through the touchscreen (touch events) instead of the mouse. */
    async touchAt(x, y) {
      await page.touchscreen.tap(x, y);
    },
    /**
     * Drag from a point (or a testID's centre) to a point, or by { dx, dy }.
     * Moves in `steps` with `stepMs` between them so gestures see a velocity.
     */
    async drag(from, to, { steps = 16, stepMs = 16, hold = 80 } = {}) {
      let a = from;
      if (typeof from === "string") {
        await s.waitFor(from);
        const b = await s.box(from);
        a = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
      }
      const z = "dx" in to || "dy" in to ? { x: a.x + (to.dx || 0), y: a.y + (to.dy || 0) } : to;
      await page.mouse.move(a.x, a.y);
      await page.mouse.down();
      await page.waitForTimeout(hold);
      for (let i = 1; i <= steps; i++) {
        await page.mouse.move(a.x + ((z.x - a.x) * i) / steps, a.y + ((z.y - a.y) * i) / steps);
        await page.waitForTimeout(stepMs);
      }
      await page.mouse.up();
    },
    async reducedMotion(on = true) {
      await page.emulateMedia({ reducedMotion: on ? "reduce" : "no-preference" });
    },
    async wait(ms) {
      await page.waitForTimeout(ms);
    },
    async shot(file, { fullPage = false } = {}) {
      fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
      await page.screenshot({ path: file, fullPage });
      return file;
    },
    async close() {
      await context.close();
      if (browser) await browser.close();
    },
  };
  return s;
}

module.exports = { open, parseSize, BASE, PROFILES };

// node scripts/dev/harness.js [path] [out.png] [size]: load a page, screenshot it, print errors.
if (require.main === module) {
  (async () => {
    const [p = "/", out = path.join(os.tmpdir(), "escapd-shot.png"), size = "390x844"] = process.argv.slice(2);
    const s = await open({ size });
    try {
      await s.goto(p);
      await s.wait(1500);
      await s.shot(out);
      console.log(out);
      if (s.errors.length) console.log(s.errors.join("\n"));
    } finally {
      await s.close();
    }
  })().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
