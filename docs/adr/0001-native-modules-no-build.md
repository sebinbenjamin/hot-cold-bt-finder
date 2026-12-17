# 1. Native ES modules, no build step

Status: accepted

## Context

The app started as a single classic script. It grew past 600 lines with two acquisition paths duplicating signal handling and no way to test any of it. It deploys to GitHub Pages straight from the branch root, with no Actions workflow.

## Decision

Split the code into native ES modules loaded with `<script type="module">`, served as-is. Types are checked by TypeScript reading JSDoc (`checkJs`, `strict`, `noEmit`); nothing is compiled. Development tooling (TypeScript, Playwright) is a dev dependency only; the page loads nothing from a third party, fonts included.

## Consequences

- The files in the repo are the files the browser runs: no build to break the Pages deploy, no source maps, no bundler config.
- Every supported browser (Chrome with Web Bluetooth) supports modules, top-level `await` and private class fields, so nothing is lost by not transpiling.
- More HTTP requests than a bundle (about fifteen small files). Acceptable for an app this size served over HTTP/2.
- No content hashes, so for the few minutes GitHub Pages' cache headers allow after a deploy, a browser can combine a new module with a stale cached one and fail to start. The page ships with "Starting up… If this message stays, reload the page." in the support note, which the app replaces on a successful start, so that failure names its own fix. Revisit (import map with versioned URLs, or a build step) if deploys become frequent.
- Module scripts need a JavaScript MIME type. `npm start` serves one; `python -m http.server` can serve `.js` as `text/plain` on Windows machines whose registry says so, and the page then won't start.
- JSDoc types are more verbose than TypeScript syntax, but the checker enforces them just as strictly.
