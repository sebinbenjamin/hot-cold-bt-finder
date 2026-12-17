# Security

Report a vulnerability privately through [GitHub's advisory form](https://github.com/sebinbenjamin/hot-cold-bt-finder/security/advisories/new), not a public issue. Only the version on the live site is supported.

## What to expect from the app

- It has no server, account, analytics or storage. What it hears over Bluetooth stays in the page and is gone when the page closes; the Content-Security-Policy blocks requests to anywhere but its own files.
- Device names and ids are untrusted input: anyone nearby can advertise anything. A way to make one run script, load a resource or exhaust the page is a vulnerability.
- Names are not proof of identity. A nearby device can copy another's name, so the list can't tell you which one is genuine.
- `?sim` replaces the radio with labelled synthetic devices, and `?debug` shows environment details on your own screen. **Copy diagnostics** copies them only when you press it; check the text before posting it publicly, since it includes your browser's user agent.
