# 2. A radio seam, with a simulator behind it

Status: accepted

## Context

Every behaviour that matters (warmer/colder, the click cadence, list expiry, failure copy) depends on Bluetooth advertisements. Real advertisements need hardware, a Chrome flag, OS permissions and native dialogs that no browser automation can click. Before this change verification was entirely manual, and the scan and picker paths each carried their own copy of the signal handling.

## Decision

The controller depends on a `Radio` interface (`js/radio/radio.js`): `capabilities()`, `scan(onAdvert)`, and `pick()` followed by `watch(onAdvert)`. Every implementation delivers the same normalised `Advertisement` and fails with a `RadioError` carrying a stable `code`.

- `web-bluetooth.js` adapts the real API. It takes `navigator.bluetooth` as an argument, so its lifecycle rules are unit-tested against a fake.
- `simulated.js` is a seeded, deterministic radio, loaded only under `?sim`. RSSI follows the same log-distance model the app inverts, plus Gaussian noise, so the instrument behaves as it would in the field. It exposes a control surface (`window.__sim`) for tests and demos.

## Consequences

- One `ingest()` handles all advertisements; signal logic exists once.
- The end-to-end suite drives the real UI through `?sim` with Playwright's fake clock, so warmer, colder and lost are asserted deterministically on every push.
- The live site doubles as a hardware-free demo.
- The simulator can only prove the app is correct *given* advertisements. Whether a given phone and Chrome build deliver them still needs a manual check on real hardware; `?debug` exists for that.
