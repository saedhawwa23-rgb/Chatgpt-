# GW INNOVATE workspace

This repository contains GW INNOVATE web and backend source plus a dedicated Expo/React Native Android client in `gw-innovate/android-app/`. The new app is a separate institutional client; it does not replace unrelated existing Android applications or change `main` by itself.

## Current branch

The active feature branch contains the typed 15-system case API and web integration together with the mobile client. The app uses the backend’s role-aware system catalogue, server-side permissions, SecureStore token persistence, dynamic intake fields, case history/links, project accountability, and notifications. Its API base URL must be supplied by the institution at sign-in unless configured at build time.

Advanced approval and authority transitions remain disabled pending institutional policy confirmation. Backups/restores are not asserted as verified.

## Build and verification

Backend and web development instructions are in [`gw-innovate/README.md`](gw-innovate/README.md). Mobile non-Android checks run from `gw-innovate/android-app/` with `npm ci`, `npm run typecheck`, `npm run lint`, and `npx expo install --check`.

The Android APK is compiled only by [`.github/workflows/android-build.yml`](.github/workflows/android-build.yml), which runs Expo prebuild and Gradle on GitHub Actions and uploads a release APK artifact. Do not treat source code or a queued workflow as proof that an APK exists; confirm a successful action run and artifact. No local Android/Gradle compilation is performed.

The change is delivered on a separate feature branch and is not merged or deployed without approval.
