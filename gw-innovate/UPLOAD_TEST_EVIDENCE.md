# GW INNOVATE attachment upload implementation — test evidence

## Automated checks completed

- **Backend:** `npm run typecheck` passed; `npm test` passed all **74 tests across 6 files**. Attachment coverage includes bearer authentication, record ownership/role access, protected listing and download, retry/idempotency behavior, file validation, and size limits. Regression tests cover material-request ownership, leadership-only ISO access, and owner/leadership construction access.
- **Android:** TypeScript typecheck, ESLint, and the Android test suite passed (**11 tests**). Expo Metro Android export succeeded with Hermes bytecode generation disabled (**632 modules**).
- **Web:** TypeScript typecheck and production build passed.
- **Expo configuration:** SDK 58 config introspection showed no broad legacy `READ_EXTERNAL_STORAGE` or `WRITE_EXTERNAL_STORAGE` permissions; only `RECORD_AUDIO` and `INTERNET` were present in the inspected Android permission list. The image and document system pickers are used rather than broad storage access.
- **Repository hygiene:** `git diff --check` passed. No Expo export logs, config-introspection output, or SDK-reference scratch documents were found under the repository.

## Environment limitations and unperformed checks

- No Android device/emulator was available. Gallery, Downloads, and phone-storage picker flows have **not** been physically exercised.
- No PostgreSQL `DATABASE_URL` or `psql` client was available. Migration `db/012_persistent_attachments.sql` has **not** been applied to a live database, and a PostgreSQL-backed upload/download round trip was **not** run. Automated attachment routes used the repository's in-memory test implementation.
- Web upload/download was typechecked and built, but not interactively exercised against a live authenticated API.
- Expo Doctor reported **19/20** checks; its remaining warning flags the application's pre-existing `splash` field against the SDK 58 schema. Standard Hermes bytecode generation could not run because the sandbox host is aarch64 while the installed Hermes compiler is x86-64; Metro's JavaScript export itself succeeded with bytecode disabled.

## Manual verification checklist (not yet performed)

Use a deployed/test backend after applying the migration and an Android build containing this branch. Sign in with a test user who owns a project record. Open that project record and verify:

1. Tap **Choose photos**, select an image from Gallery, upload it, and wait for the success state.
2. Tap **Browse files**, navigate to Downloads, select a PDF, upload it, and wait for success.
3. Tap **Browse files**, select a Word or Excel file from phone storage, upload it, and wait for success.
4. Reopen or refresh the project record. Confirm all files appear in **Saved attachments**, open/download each, and verify the viewer receives the file.
5. Sign in as an unrelated user without permission and verify the protected list and download are denied. Retry an interrupted upload and confirm only one saved attachment appears.
6. In the web app, sign in, choose files on a project record, upload, refresh/reopen, download, and repeat the unauthorized-access check.

Record device/OS, app build, backend version, migration status, test user roles, and observed outcomes before treating these end-to-end checks as passed.

## Changed-file inventory

- Android: `android-app/App.tsx`, `android-app/AttachmentPanel.tsx`, `android-app/app.json`, `android-app/eslint.config.js`, `android-app/package.json`, `android-app/package-lock.json`, `android-app/tests/attachments.test.mjs`.
- Backend: `backend/src/app.ts`, `backend/src/attachmentRoutes.ts`, `backend/src/attachmentValidation.ts`, `backend/src/repository.ts`, `backend/package.json`, `backend/package-lock.json`, `backend/tests/attachments.test.ts`.
- Database: `db/012_persistent_attachments.sql`.
- Web: `web/src/attachments.tsx`, `web/src/main.tsx`, `web/src/phase2.tsx`, `web/src/style.css`.

All 15 institutional systems remain represented and covered by the existing backend system-list tests. This evidence records local automated validation only; it does not assert a live database migration, production deployment, or physical-device test.
