# Resonance

For iPhone work, use `mobile/`. The root package is an older Electron prototype. Do not run its installer for mobile work.

- Use Node 22.13 or later in the 22.x line. First setup from the repository root is `bash scripts/setup-mobile.sh`.
- From `mobile/`, run `npm test` and `npm run build` after changes. Run `npm run sync` to refresh Xcode assets. The iOS target is 16 or later.
- For the existing Capacitor UI, `npm run preview` starts the development server on port 5173. Use the environment's authenticated preview surface. Distinguish a web preview from a native build. Only report physical-device verification when performed.
- Use the bundled original sample in `mobile/public/coast.wav`. Keep private music, local databases, credentials and signing keys out of Git. Removing a track must preserve the original file, sibling CUE tracks and the user's ability to restore it.
