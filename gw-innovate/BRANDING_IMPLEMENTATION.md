# GW INNOVATE official branding implementation

## Scope

This branch integrates the supplied General Wingate Polytechnic College emblem into the existing GW INNOVATE Web and Android applications. Backend, authentication, database schema, Supabase integration, workers, APIs, and institutional workflows were not modified.

The source emblem was copied byte-for-byte to `web/public/branding/general-wingate-logo.jpg`. Its SHA-256 is `003cd0757ccf1373f7a60a93fed35ab4cceb5e2c5887842dd86b652f3ef5435c`, matching the supplied source. Resized variants preserve the square aspect ratio and all emblem content; no crop, redraw, recolor, or distortion was introduced.

## Changed implementation

- `web/src/branding.ts` centralizes product, institution, logo, small-logo, and favicon paths.
- `web/src/main.tsx` uses the official emblem on login and the authenticated dashboard header.
- `web/src/style.css` adds contained, responsive `.institution-logo`, `.login-logo`, and `.header-logo` rules.
- `web/index.html` is a complete Vite HTML shell with viewport, description, theme color, title, and official favicon metadata.
- `android-app/branding.ts` centralizes Android logo assets.
- `android-app/App.tsx` uses `Image` and the official emblem on login and the authenticated header.
- `android-app/app.json` points the application icon, adaptive icon foreground, monochrome icon, splash screen, and Expo web favicon at official logo variants.
- `vercel.json` at `gw-innovate/` supports deployments whose Vercel project root is the repository subdirectory; `web/vercel.json` supports projects configured with `gw-innovate/web` as their root. Both build the Vite app, publish the correct `dist` directory, preserve SPA routes, and cache branding assets.

## Vercel plain-HTML/CSS investigation

Evidence verified in the repository:

1. `web/src/main.tsx` imports `./style.css`.
2. The production command `tsc -b && vite build` completed successfully and emitted `dist/assets/index-v7WN5XEZ.css` plus the JavaScript bundle.
3. The built `dist` contains `index.html`, the CSS bundle, JavaScript bundle, and all three Web branding assets.
4. Before this change, the repository had no Vercel configuration, so the intended monorepo root/build/output behavior was not declared in source control.
5. The new configurations explicitly declare the Web build command and output directory for both plausible Vercel project-root setups, with SPA fallback routing.

The most likely deployment configuration failure is an incorrect Vercel project root/build-output selection causing the repository HTML shell or a non-built directory to be served. The actual deployed URL, Vercel project settings, deployment logs, browser console, and network trace were not available in this sandbox; therefore the production root cause and live serving result remain **UNVERIFIED**. No deployment was performed.

## Verification

- Web `npm run typecheck`: **PASS**.
- Web `npm run build`: **PASS**; Vite emitted CSS, JS, HTML, and branding assets.
- Android `npm run typecheck`: **PASS**.
- Android `npm test`: **PASS**, 6/6 tests.
- Android `npx expo config --type public --json`: **PASS**; icon, splash, adaptive foreground, and monochrome paths resolve in Expo configuration.
- Asset metadata: **PASS**; Web JPEG variants are 400×400, 256×256, and 128×128 RGB; Android PNG variants are 400×400, 256×256, and 128×128 RGB.
- Source-copy checksum: **PASS**; supplied source and original Web copy match exactly.
- Generic visual placeholder scan: **PASS**; no remaining `logoText`, `logo-mark`, `brand-mark`, or `<Text>GW</Text>` placeholder matches in Web/Android source.
- Responsive visual screenshots, authenticated login/dashboard walkthrough, Android emulator/device appearance, and live Vercel serving: **UNVERIFIED** because no browser/device credentials or deployed URL were available in this environment.
- Native APK/EAS build: **NOT RUN**; the repository exposes TypeScript, lint, and test scripts but no local Android Gradle/EAS build workflow was authorized or configured for this sandbox.

## Deployment instructions (after review/approval)

1. In Vercel, set the project root to either the repository root (`gw-innovate/vercel.json`) or `gw-innovate/web` (`web/vercel.json`), not an unrelated parent directory.
2. Use the committed Vercel build command/output settings; do not override them with a plain static root.
3. Configure the existing `VITE_GW_API_BASE` environment variable for the target environment.
4. Deploy from this branch only after review. Confirm the deployment response contains the generated CSS/JS assets and `/branding/general-wingate-logo-128.jpg` returns HTTP 200.
5. Open the login route and an authenticated dashboard route at desktop and mobile widths; inspect the browser console and Network panel for failed CSS, JS, favicon, or branding requests.
6. Only after those checks pass should a release merge/deployment be approved.

## Branch policy

This work is intended for `feature/official-gw-branding`. It must be reviewed before merge or deployment. Backend files were intentionally left untouched.
