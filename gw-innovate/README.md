# GW INNOVATE platform

GW INNOVATE is a backend-authorized institutional workspace with a web client and a dedicated Expo/React Native mobile client.

## Components

- `backend/` — TypeScript API, PostgreSQL repository and regression tests.
- `web/` — authenticated React dashboard for the 15 server-defined institutional systems.
- `android-app/` — Expo app with SecureStore token persistence, role-aware system catalogue, dynamic domain intake forms, project accountability, case history and links, and a notification inbox.
- `db/` — PostgreSQL schema and migrations, including typed system case storage in migration `006_domain_cases.sql`.
- `docker-compose.yml` — local PostgreSQL service.
- `IMPLEMENTATION_STATUS.md` — verified scope and limitations.

## Backend and web development

Use Node.js 22 and npm. Start PostgreSQL with `docker compose up -d postgres`, apply migrations `db/001_initial.sql` through `db/006_domain_cases.sql` in order, set `DATABASE_URL` and a strong `GW_JWT_SECRET`, apply `db/014_registration_roles.sql` after the prior migrations to provision the supported staff/student role catalog, then run `npm run dev` from `backend/`. Start the web development server with `npm run dev` from `web/`; set `VITE_GW_API_BASE` to the institution's API origin when it is not served from the same origin.

Authentication is email/password with server-issued expiring bearer tokens. Students can self-register through the rate-limited public registration endpoint; staff accounts are created by a `first_dean`. Configure `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` in production; student sign-up fails closed if the production limiter is not configured. Production identity-provider integration is not implied. The web client has no Supabase client or database secret. Persistence is PostgreSQL through the backend; Supabase Auth and MongoDB are not used.

## Android app

Install dependencies with `npm ci` in `android-app/`. Run `npm run typecheck`, `npm run lint`, and `npx expo install --check` for non-Android validation. Run `npx expo start` for interactive development. The app asks for the API base URL provided by the institution; no production URL is invented or embedded. Bearer tokens are stored with Expo SecureStore.

The Android release build is delegated to `.github/workflows/android-build.yml`. It runs Expo prebuild and Gradle `assembleRelease` on GitHub Actions and uploads the APK as a workflow artifact. A local Android build is intentionally not part of this workflow. Do not describe an APK as available until a successful Actions run publishes the artifact.

## Operational limitations

The 15 systems share typed intake, draft editing, submission, append-only event history, and authorized cross-system case links. Role checks are authoritative on the API. Advanced approvals, assignments, escalation, payment, external delivery, retention and other institution-specific workflow actions remain disabled until the institution confirms its rules and responsible authorities. Their status is explicitly marked `[INSTITUTIONAL CONFIRMATION REQUIRED]`.

Database backup/restore execution has not been verified. Do not treat CI tests or metadata checks as evidence of a successful restore or of live worker execution.
