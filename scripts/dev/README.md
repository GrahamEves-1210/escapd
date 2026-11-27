# Dev tooling: the web build against a mock backend

Local tools for playing and screenshotting the app in a browser with no real
Supabase. Plain Node and Python, no npm dependencies beyond the app's own.
Playwright and Chromium are expected to be installed globally
(`require("playwright")` works from any directory).

| File | What it is |
| --- | --- |
| `mock-supabase.js` | Mock Supabase on http://localhost:54321: anonymous auth, the tables, RPCs, Storage and Edge Functions the app calls, and three seeded rooms with painted placeholder photos |
| `harness.js` | Playwright helpers: open a page at a size with a fresh or named profile, wait for the bundle, tap/drag by testID or coordinates, reduced motion, screenshots, console errors |
| `smoke.js` | Home plus each seeded room past its brief, screenshotted (uses the harness) |
| `placeholders.py` | Writes a small placeholder PNG for every `require("...png")` in `src`/`app` whose file is missing |

## 1. The mock

```sh
node scripts/dev/mock-supabase.js            # from the repo root; logs each request
nohup node scripts/dev/mock-supabase.js > /tmp/mock-supabase.log 2>&1 &   # in the background
curl localhost:54321/health                  # lists the rooms
```

Rooms (The Study from `supabase/seed.sql`, one per mode; a v1 room, so the
device plans and plays it on the v2 engine, `src/play2/adapter.ts`):

| Mode | Play at |
| --- | --- |
| noir | http://localhost:8110/play/11111111-1111-4111-8111-111111111111 |
| crime_scene | http://localhost:8110/play/22222222-2222-4222-8222-222222222222 |
| paranormal | http://localhost:8110/play/33333333-3333-4333-8333-333333333333 |

The rooms read as the player's own sent rooms, so home (`/`) lists them. Each
has three painted photos (a wall, a desk with a drawer, a bookcase, lamps, a
cabinet, a rug, a door) drawn where the seed's hotspots sit, served through
`room_photos` and signed Storage URLs like uploaded photos.

Covered: `auth/v1` signup (anonymous), refresh, user, logout; PostgREST
`rooms`, `puzzle_versions`, `room_photos`, `game_sessions`, `user_settings`,
`generation_jobs`, `entitlements` (eq/neq/in/is/like filters, order, limit,
single/maybeSingle, insert/update/delete); RPCs `get_my_access`,
`start_or_resume_session`, `abandon_session`, `submit_action` and `use_hint`
(the v1 player at `/play/<id>?v=1`, run through `scripts/trial/engine.js`),
`create_room`, `register_room_photo`; Storage sign/get/upload/remove;
functions `delete-account`, `merge-guest`, `grant-test-entitlement`.

Not covered: realtime (websockets are closed), v2 server rooms (`play-action`
answers 404), generation (`request_room_generation` is refused: no
entitlement), purchases. State is in memory and goes with a restart; access
and refresh tokens carry the user id, so a browser profile keeps its user.

## 2. The web build

`src/lib/supabase.ts` needs a local, web-only storage tweak for the web build
(AsyncStorage instead of SecureStore when `document` exists). It is applied
in this checkout and marked assume-unchanged (`git ls-files -v` shows `h`).
**Never commit it.**

```sh
EXPO_PUBLIC_SUPABASE_URL=http://localhost:54321 EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_mock \
  BROWSER=none npx expo start --web --port 8110
```

Not `CI=1` (that turns off the watcher and reloads). The first bundle takes a
minute or so; `curl localhost:8110` answers once Metro is up. In the
background: prefix with `nohup` and redirect to a log.

If Metro can't resolve an image, run `python3 scripts/dev/placeholders.py`
(`--dry-run` to list only). It prints how many it wrote; don't commit them.

## 3. The harness

```js
const h = require("./scripts/dev/harness");
const s = await h.open({ size: "390x844" });          // or "375x667"; profile: "name" for a persistent one
await s.goto("/play/11111111-1111-4111-8111-111111111111");
await s.tap("v2-brief-envelope");                     // testID; tapAt(x, y) for coordinates
await s.drag({ x: 300, y: 400 }, { dx: -200 });       // or drag("testid", { dx, dy })
await s.reducedMotion(true);
await s.shot("/tmp/room.png");                        // deviceScaleFactor 1 by default
console.log(s.errors);                                // console errors, page errors, failed requests
await s.close();
```

Named profiles live under `$ESCAPD_PROFILES` (default
`<tmp>/escapd-harness/profiles/<name>`) and keep the session and saves.

**Skia on the dev server:** in development, expo-router loads every route
module while it builds the route tree (`validateRouteTreeExports`), before the
root layout's Skia gate (`src/lib/skiaReady.web.ts`) has loaded CanvasKit, so
`Skia.web.js` is evaluated with `CanvasKit` undefined and the first Skia draw
throws `Cannot read properties of undefined (reading 'PictureRecorder')` (home
crashes in a plain browser). The harness works round it by default
(`preloadSkia`): it rewrites the dev server's HTML to load CanvasKit before
the bundle. A production bundle doesn't validate routes, so it isn't affected.

Quick checks:

```sh
node scripts/dev/harness.js /play/22222222-2222-4222-8222-222222222222 /tmp/shot.png 375x667
node scripts/dev/smoke.js /tmp/escapd-smoke           # home + the three rooms; exit 1 on errors
```

## 4. Deno: the shared core's tests

Deno isn't installed; take the binary from npm (no install script, no
internet installer), somewhere outside the repo:

```sh
mkdir -p /tmp/deno && cd /tmp/deno && npm pack @deno/linux-x64-glibc@2.9.6 && tar xzf deno-linux-x64-glibc-2.9.6.tgz
DENO=/tmp/deno/package/deno
```

Then, from `supabase/functions`:

```sh
cd supabase/functions
DENO_NO_PACKAGE_JSON=1 $DENO cache --node-modules-dir=none _shared/anthropic.ts   # first time only
DENO_NO_PACKAGE_JSON=1 $DENO test --allow-read --allow-env --node-modules-dir=none
```

Expect `281 passed | 0 failed` (about a minute and a half).
