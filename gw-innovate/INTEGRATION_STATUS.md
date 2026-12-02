# Supabase and Upstash integration status

## Live Supabase verification

The connected Supabase project is `mhjtsqslbpjslqbiaexx` and reported `ACTIVE_HEALTHY`. Migrations `001_initial`, `002_persistent_workflows`, and `003_background_jobs` were applied through the Supabase migration tool and verified through the live schema inspector. The database contains the GW INNOVATE canonical tables, workflow records, notifications, scheduled jobs, execution logs, scheduled escalations and integration cursor tables.

The Supabase security linter currently reports a **critical RLS-disabled finding** for all 14 public GW tables. The backend is designed to be the only database access path, but RLS policy design must be approved before enabling it. No RLS remediation was auto-applied because enabling RLS without matching policies would block access and could damage the running integration.

## Live Upstash verification

The supplied Upstash REST service passed `PONG`, synthetic set, synthetic get, and synthetic delete. No institutional records were written. The repository worker uses Upstash Redis only for distributed locks and temporary coordination; Supabase remains the permanent job and audit source of truth.

## Worker

Run the worker with:

```bash
cd gw-innovate/backend
export DATABASE_URL='...'
export UPSTASH_REDIS_REST_URL='...'
export UPSTASH_REDIS_REST_TOKEN='...'
export GW_JWT_SECRET='...'
npm run worker
```

The worker polls due Supabase jobs, uses a Redis `SET NX EX` lock, records every attempt in `gw_job_execution`, retries with bounded exponential backoff, and marks terminal failures without stopping other jobs. It currently executes notification, escalation, and deadline-reminder jobs. QStash is intentionally not used.

## Live end-to-end verification status

A disposable live harness was attempted using the supplied database password, the IPv4 Supavisor pooler, and sandbox-only certificate bypass. The pooler was reachable, but Supavisor rejected the connection with `ENOTFOUND: tenant/user postgres.mhjtsqslbpjslqbiaexx not found`. Therefore persistence after a fresh connection, rollback, optimistic concurrency against the live database, live worker execution, and notification persistence remain **NOT VERIFIED**. Temporary credentials and harness files were removed after the attempt; the certificate bypass was not added to production configuration.

Backup/PITR availability and restore execution also require project-plan details or an isolated test project. The RLS-disabled finding remains an explicit production-readiness blocker until institutional policies are approved.
