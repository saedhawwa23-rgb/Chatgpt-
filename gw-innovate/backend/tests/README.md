# Backend regression tests

Run the backend test suite from `gw-innovate/backend`:

```bash
npm test
npm run typecheck
npm run build
```

`app.test.ts` covers bearer authentication, rejection of the development identity header, authenticated record persistence, project and idea module operations, module-role denial, the 12-stage procurement approval sequence, and audit evidence. These tests use the explicit in-memory `TestRepository` adapter; they are not a substitute for a production database integration test.

`worker.test.ts` exercises Redis-lock exclusion, duplicate-claim idempotency, atomic notification/completion/history transactions, stale-running job recovery, persisted failed attempts across bounded retries, and rollback when a notification effect fails. It uses a deterministic fake PostgreSQL pool and Redis client. It sends no real notifications and does not prove live database or Upstash connectivity by itself.

Live verification should use synthetic IDs and a runtime-only credential source. Check direct REST denial for every protected table, server-side PostgreSQL access, Upstash connectivity, worker success and duplicate handling, retry/terminal-failure retention, and stale-lease recovery. Confirm synthetic notification jobs write only synthetic notification rows. Clean up successful test rows after capturing evidence; retain failed-job evidence only when explicitly useful and report its identifiers. Never place database or Redis credentials in test source, fixtures, shell history, logs, frontend assets, or Git.

At the 2026-12-02 verification, unit tests passed 11/11, but the live worker and authenticated API harness were not run because runtime Supabase and Upstash credentials were not mounted in the sandbox. See `../../INTEGRATION_STATUS.md` for exact live verification status and backup/PITR limitations; see `../../SECURITY.md` for access boundaries and residual risks.
