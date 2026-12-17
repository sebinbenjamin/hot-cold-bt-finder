# hot-cold-bt-finder

**Live: https://sebinbenjamin.github.io/hot-cold-bt-finder/** · **Demo, no hardware needed: [`?sim`](https://sebinbenjamin.github.io/hot-cold-bt-finder/?sim)**

Find a Bluetooth device by walking towards it. Scan for nearby advertisements, pick a target, and a live meter tracks its signal: a gauge, a warmer/colder verdict, and a click track that speeds up as you get closer, so the hunt works with the phone in your pocket.

## Using it

- **Start scan** lists every advertising device nearby, strongest first.
- **Add a device by hand** opens Chrome's device picker for one device. Text in the filter box becomes the picker's name filter (a case-sensitive *prefix*; unnamed devices drop out).
- Tap a device to hunt it. Stand still for a baseline, then walk ten steps one way: faster clicks mean closer; if it slows, turn around.

Walls, furniture and your own body affect signal strength, so distances are approximate. From 1.5 m up to 10 m, the meter shows one decimal place ("about 3.1 m"). From 10 m up to 25 m, it rounds to whole metres ("about 12 m").

## Requirements

- Chrome over HTTPS or `localhost`, opened as a top-level page (Web Bluetooth needs a secure context; `file://` and in-app browsers fail).
- `chrome://flags/#enable-experimental-web-platform-features` **on**, on every platform including Android. Scanning (`requestLEScan`) and per-device signal (`watchAdvertisements`) are both behind it.
- On Android 12+, the **Nearby devices** permission for Chrome (Android 10–11: Location permission and the Location toggle). Chrome won't ask for it when you start a scan, it just fails; tapping **Add a device by hand** once does trigger the request, which then unblocks scanning.

**Scanning may not work on desktop.** Chrome exposes the API there, but on our Windows machine the scan starts and no devices ever arrive. Google's own scanning sample behaves the same way, so it isn't this app; the cause isn't pinned down (see [the research notes](docs/research/web-bluetooth-scanning-support.md)). On desktop, use **Add a device by hand**.

## URL switches

| Switch | Effect |
| --- | --- |
| `?sim` or `?sim=<seed>` | Replaces Web Bluetooth with a simulated radio: six synthetic devices whose distance drifts on a seeded random walk, RSSI following a log-distance model plus noise. Labelled on screen. `window.__sim` lets you move devices (`__sim.setDistance("sim-keys", 2)`), silence them, or add new ones. |
| `?debug` | Shows a diagnostics panel: secure context, whether the flag-gated APIs are really exposed, Bluetooth availability, advertisement counts per acquisition path, and the last raw error before it became friendly copy. **Copy diagnostics** puts it on the clipboard, the practical way to get state off a phone. |
| `?sim&scan=off` | The simulator without scanning, as Chrome behaves with the flag off: the scan button becomes the picker. |

They combine: `?sim&debug`.

## Development

Requires Node 24.2+ and npm 11.10+. The app has no runtime dependencies or build step. The browser loads the files in the repo directly.

```bash
npm install          # dev tooling only: TypeScript, Playwright
npm start            # http://localhost:8000/
npm run typecheck    # strict type-check of the JavaScript via JSDoc
npm test             # unit tests (node:test)
npm run test:e2e     # end-to-end tests in Chromium against ?sim
```

First e2e run: `npx playwright install chromium`. Another static server works in place of `npm start` if it serves `.js` as JavaScript; `python -m http.server` on Windows sometimes serves it as `text/plain`, and the page then won't start.

CI runs all three checks on pushes to `develop` and on pull requests. Pushing to `develop` also deploys to GitHub Pages.

## Architecture

```mermaid
flowchart LR
  subgraph radio [Radio seam]
    WB[web-bluetooth.js<br/>requestLEScan · requestDevice]
    SIM[simulated.js<br/>?sim]
  end
  WB -- Advertisement --> I[main.js<br/>ingest]
  SIM -- Advertisement --> I
  I --> DS[device-store.js<br/>EMA per device]
  I --> HS[hunt.js<br/>target history · readout]
  DS --> LV[ui/list-view.js]
  HS --> HV[ui/hunt-view.js]
  HS --> AU[audio.js<br/>click cadence]
```

- **One ingest point.** Both acquisition paths (LE scan, hand-picked device) and the simulator deliver the same normalised `Advertisement` to one `ingest()`, so signal handling exists exactly once.
- **Pure core, thin shell.** Signal maths (`signal.js`), the device map, the hunt session and every user-facing message (`support.js`) are pure and unit-tested. The DOM layer renders their output and holds no state of its own.
- **Radio seam.** The controller talks to a `Radio` interface, never to `navigator.bluetooth`. The Web Bluetooth adapter takes its dependencies as arguments, so listener cleanup, late-scan disposal and error mapping are tested against a fake; the simulator makes the whole UI testable end to end.
- **Untrusted input.** Device names arrive over the air. They are only ever written with `textContent`. As a second line, a Content-Security-Policy with Trusted Types denies everything but the app's own files, so the page contacts no third party. See [SECURITY.md](SECURITY.md).
- **Rendering.** Advertisements can arrive hundreds of times a second; updates are coalesced to one paint per animation frame, and list rows are patched in place by device id rather than rebuilt.

Decisions and their reasoning are recorded in [`docs/adr/`](docs/adr/).

## Project files

| Path | Contents |
| --- | --- |
| `index.html`, `css/` | Markup and styling |
| `fonts/` | Self-hosted Barlow Condensed and IBM Plex Mono, under the SIL Open Font License |
| `js/main.js` | Controller: lifecycle state, wiring, render scheduling |
| `js/config.js` | Every tuning constant |
| `js/audio.js` | Click track and playback timing |
| `js/wake-lock.js` | Keeps the screen awake during a hunt |
| `js/async.js` | Promise timeouts and cleanup of late results |
| `js/signal.js`, `js/device-store.js`, `js/hunt.js` | Signal maths, device map, hunt session |
| `js/support.js` | Platform detection and all failure copy |
| `js/radio/` | Radio interface, Web Bluetooth adapter, simulator |
| `js/ui/` | List, hunt and diagnostics views |
| `types/web-bluetooth.d.ts` | Web Bluetooth type declarations (not in TypeScript's DOM lib) |
| `test/unit/`, `test/e2e/` | Unit and end-to-end tests |
| `scripts/serve.js` | Local static server for development and end-to-end tests |
| `docs/adr/` | Architecture decisions and their rationale |
| `docs/research/` | Sourced notes on what Chrome actually supports |
