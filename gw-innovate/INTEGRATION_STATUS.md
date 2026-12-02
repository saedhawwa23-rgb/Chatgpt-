# Supabase and Upstash integration status

## Live Supabase verification

The new connected Supabase project is `nplzikliinnukqldnnal` (`gw-innovate-db`) and reported `ACTIVE_HEALTHY` in `eu-west-1`. The existing GW INNOVATE migrations were applied successfully:

- `initial`
- `persistent_workflows`
- `background_jobs`
- `enable_rls` (source file: `004_enable_rls.sql`)

The project now contains the 14 GW INNOVATE canonical tables, workflow records, notifications, scheduled jobs, execution logs, scheduled escalations, and integration cursor tables.

RLS is enabled on all 14 GW tables. No browser/client policies were created intentionally, so direct client access is deny-by-default. The trusted backend remains the only intended application data path. RLS is enabled but not forced for the table owner; production deployment must use the approved server-side database role and must never expose it to browser or Android clients.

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

The supplied connection string still contains the literal placeholder `[YOUR-DATABASE-PASSWORD]`. A live PostgreSQL/worker harness cannot be run until the actual database password is supplied or a password-bearing `DATABASE_URL` is provisioned securely in the runtime environment. No database password is stored in the repository or included in this document.

Backup/PITR availability and restore execution require project-plan details or an isolated test project. The new project’s RLS baseline is now applied, but institutional review of the backend role, policy design, and deployment secret management remains required.
