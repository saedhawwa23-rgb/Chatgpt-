# Supabase and Upstash integration status

## Live Supabase verification

The connected Supabase project is `mhjtsqslbpjslqbiaexx` and reported `ACTIVE_HEALTHY`. Migrations `001_initial`, `002_persistent_workflows`, and `003_background_jobs` were applied through the Supabase migration tool and verified through the live schema inspector. The database contains the GW INNOVATE canonical tables, workflow records, notifications, scheduled jobs, execution logs, scheduled escalations and integration cursor tables.

The Supabase security linter currently reports a **critical RLS-disabled finding** for all 12 public tables. The backend is designed to be the only database access path, but RLS policy design must be approved before enabling it. No RLS remediation was auto-applied because enabling RLS without matching policies would block access and could damage the running integration.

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

## Not verified yet

A live end-to-end worker job was not run because this sandbox has no Supabase database password/`DATABASE_URL` and the user did not authorize writing a synthetic job row into the connected project. Backup/PITR availability and restore execution also require project-plan details or an isolated test project.
