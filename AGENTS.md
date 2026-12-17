# Repository Guidelines

Guidance for AI coding agents (including Claude Code) working in this repository.

## Project

A single-page Web Bluetooth "hot/cold" finder: scan for BLE advertisements, pick a target, then walk around while a gauge, click track, and warmer/colder verdict track its RSSI.

Native ES modules served as-is: no build step, no runtime dependencies. Serve with `npm start`; module scripts need a JavaScript MIME type, which `python -m http.server` on Windows does not always send. The files in the repo are the files the browser loads, so `index.html`'s `<script type="module" src="js/main.js">` and stylesheet links are the entry points. `README.md` holds the user-facing workflow and the module map; update it when either changes. Decisions live in `docs/adr/`; add one when you change a structural rule below.

## Verifying a change

`package.json` scripts are the commands: `npm run typecheck`, `npm test`, `npm run test:e2e`, all green before committing. CI runs the same three.

The end-to-end suite drives the real UI through the simulated radio (`?sim`) with Playwright's fake clock: advance time with `page.clock.runFor()`, never real waits. The shared fixture fails any test whose page logs an error, which includes CSP violations. Add an e2e test for any user-visible behaviour; add unit tests beside pure modules.

The simulator proves the app is correct *given* advertisements, not that a real phone delivers them. Real hardware needs Chrome on Android, Bluetooth on, the **Nearby devices** permission (Android 12+; Location on 10–11), and `chrome://flags/#enable-experimental-web-platform-features`, which gates `requestLEScan` **and** `watchAdvertisements` on every platform. The permission prompt and device chooser are native OS dialogs no automation can reach, so a hardware check needs the user at the device; have them open `?debug` and paste **Copy diagnostics**. After editing anything on the acquisition paths, ask for that check on both paths.

Pushing to `develop` publishes: GitHub Pages serves the branch root on every push. Work on a branch; merging is the user's call. The repo is public: commits carry no local paths, personal details, or AI attribution.

### Platform support

**Android scanning still needs fresh hardware verification.** Earlier reports conflict (see [research notes, open question 4](docs/research/web-bluetooth-scanning-support.md)). In `js/support.js`, `scanningProven()` conservatively exempts Android and ChromeOS from the desktop scanning warning. Only Android gets the **Nearby devices** permission advice when a scan hears nothing.

Chromium implements advertisement delivery on Windows via `BluetoothAdapterWinrt`, macOS via CoreBluetooth, and Linux/ChromeOS via BlueZ/Floss. On our Windows machine the scan starts but no advertisements arrive. Google's own [scanning sample](https://googlechrome.github.io/samples/web-bluetooth/scan.html) behaves the same way.

The Windows cause is **unresolved**. `docs/research/web-bluetooth-scanning-support.md` (§2) lists the `chrome://bluetooth-internals`, `chrome://device-log`, and picker checks that would settle it; run them before writing any explanation here. The "Windows 8 APIs with no scanning support" story is a retracted 2018 claim that predates the WinRT migration. Back any new claim about Chromium behaviour with primary sources (Chromium source, W3C spec, chromestatus).

## Architecture

**Radio seam.** `js/main.js` talks to a `Radio` (`js/radio/radio.js`), never to `navigator.bluetooth`. Two acquisition paths, mirroring Web Bluetooth: `scan()` (`requestLEScan`, every advert nearby) and `pick()` then `watch()` (`requestDevice` + `watchAdvertisements`, one device; records are pinned). The picker filter is a case-sensitive `namePrefix` that drops unnamed devices. When `requestLEScan` is missing, `assessSupport()` puts the scan button in picker mode. Failures are `RadioError`s whose `code` is the DOMException name or one of ours (`PermissionTimeout`, `AvailabilityTimeout`, `Cancelled`, `NoSignalApi`, `Unavailable`). `web-bluetooth.js` takes its dependencies as arguments so its lifecycle rules are tested against a fake; `simulated.js` is loaded only under `?sim`.

**One ingest point.** Every advertisement, from any path, enters through `ingest()` in `main.js`, which updates `DeviceStore` and feeds the `HuntSession` when the device is the target. Signal handling exists once; keep it that way.

**Pure core, thin shell.** `signal.js` (EMA, strength, distance, trend, click interval), `device-store.js`, `hunt.js` (`readout()` projects everything the hunt screen shows) and `support.js` (platform detection and *all* user-facing failure copy) touch no DOM and no clock; they take `now` as an argument. `js/ui/*` renders their output and keeps only DOM references. Constants that tune behaviour (signal range, smoothing, trend, cadence, every timeout) live in `js/config.js`; presentation details such as click pitch or segment count stay with the module that draws them. Shared display text (`distanceText()`, `displayName()`) has one definition.

**Scan watchdogs.** `SCAN_PERMISSION_TIMEOUT_MS` races `requestLEScan()` via `withTimeout()`. With `acceptAllAdvertisements` that promise is *designed* to wait for the user's answer to the permission prompt, so the timer can't tell a slow tap from a hang and is kept long; a scan that starts after the timeout is stopped on arrival. A second timer, `SCAN_SILENCE_MS` after the scan starts, surfaces the permission fix when nothing has been heard.

**Rendering.** `invalidate("list" | "hunt")` coalesces to one paint per animation frame; adverts can arrive hundreds of times a second. The list view patches rows in place, keyed by device id, and holds row order still while focus is inside the list. `store.prune()` also runs on a timer, so a long hunt or a flood of forged addresses stays bounded by `MAX_DEVICES`.

**Lifecycle.** Audio unlocks inside the tap that enters a hunt. A wake lock is held while hunting. On `visibilitychange` the `Metronome` stops when hidden and restarts, re-acquiring the wake lock, on return.

**Diagnostics (`?debug`).** `diagLines()` in `js/ui/diagnostics.js` is the single source for the panel rows and the clipboard text; add fields there. Debug counters, raw error codes, and device ids stay behind `?debug`; the normal view shows only plain copy.

## Security

- **Untrusted input.** Device names and ids come over the air from anyone nearby: write them with `textContent` only. The CSP in `index.html` is the second line: it denies everything but our own files, and Trusted Types make the browser throw on `innerHTML`. Build DOM with `h()`.
- **No third parties.** The page loads and contacts only its own origin; fonts are self-hosted in `fonts/`. The e2e fixture fails on any other request. Bring a new asset into the repo with its licence.
- **Workflows.** Pin every action to a full commit SHA with a `# vX.Y.Z` comment, give each job its own minimal `permissions`, and check out with `persist-credentials: false`.
- **Dependencies.** Dev-only and exact-versioned. `.npmrc` blocks install scripts and releases under a week old; when an install fails on either, pick an older release or ask, and keep the setting.

## Coding Style & Naming Conventions

ES modules with `// @ts-check` and JSDoc types; the strict checker is the type system, so give new functions typed signatures. Two-space indentation, double-quoted strings, concise camelCase names, UPPER_CASE constants in `config.js`. Inject the clock and browser APIs into logic you want to test.

Preserve the terminal-instrument design: CSS custom properties, uppercase letter-spaced labels, amber-on-dark colours, and motion that respects `prefers-reduced-motion`.

Copy is plain and instructional: failure messages name the actual fix (which Android setting, which Chrome flag). New failure modes get a `RadioError` code and a message in `support.js`; each `catch` in `main.js` calls `noteError(where, err)` before mapping to copy, so the raw error still reaches the diagnostics panel.

## Commit & Pull Request Guidelines

Concise, imperative Conventional Commit subjects (`feat: add device filtering`, `fix: …`, `chore: …`), one focus per commit. Pull requests describe the behaviour changed, note browser/device verification, link relevant issues, include screenshots for visual changes, and call out permission, secure-context, or Chrome-flag requirements.
