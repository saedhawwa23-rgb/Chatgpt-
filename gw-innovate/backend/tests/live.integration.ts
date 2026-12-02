import { randomBytes, randomUUID } from 'node:crypto';
import request from 'supertest';
import { Pool } from 'pg';
import { Redis } from '@upstash/redis';
import { createApp } from '../src/app.js';
import { hashPassword } from '../src/auth.js';
import { PgRepository } from '../src/repository.js';
import { createWorker } from '../src/worker.js';

const requiredVariables = ['DATABASE_URL', 'UPSTASH_REDIS_REST_URL', 'UPSTASH_REDIS_REST_TOKEN', 'GW_JWT_SECRET'] as const;
const missingVariables = requiredVariables.filter(name => !process.env[name]);
if (missingVariables.length) {
  console.error(`Missing required runtime variable names: ${missingVariables.join(', ')}`);
  process.exit(1);
}
if (process.env.GW_LIVE_TEST_CONFIRM !== 'I_CONFIRM_SYNTHETIC_GW_TEST') {
  console.error('Set GW_LIVE_TEST_CONFIRM to the documented synthetic-test confirmation value to run this live test.');
  process.exit(1);
}

const runTag = `${process.env.GITHUB_RUN_ID ?? 'local'}-${randomUUID()}`;
const safeTag = runTag.replace(/[^a-zA-Z0-9-]/g, '').slice(0, 50);
const email = `gw-ci-${safeTag}@example.com`;
const password = randomBytes(32).toString('base64url');
const recordKey = `gw-ci-${safeTag}`;
const notificationTitle = `Synthetic GW worker test ${safeTag}`;
const notificationBody = `No external delivery; database fixture ${safeTag}`;
const redisProbeKey = `gw:ci:${safeTag}:probe`;
const redisProbeValue = randomUUID();
const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 4, connectionTimeoutMillis: 20_000 });
const redis = Redis.fromEnv();
const repository = new PgRepository(pool);
const app = createApp(repository);

let personId: string | undefined;
let successJobId: string | undefined;
let recoveryJobId: string | undefined;
let retryJobId: string | undefined;
let preserveRetryJob = false;
let failed = false;
const cleanupProblems: string[] = [];
const originalConsoleError = console.error.bind(console);

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

async function createJob(input: { idempotencyKey: string; kind: string; payload: Record<string, unknown>; maxAttempts: number; status?: string; attempts?: number; lockToken?: string }) {
  const result = await pool.query<{ id: string }>(
    `INSERT INTO public.gw_scheduled_job
       (idempotency_key,kind,payload,due_at,status,attempts,max_attempts,available_at,lock_token,locked_at)
     VALUES($1,$2,$3::jsonb,now(),$4,$5,$6,now(),$7,
            CASE WHEN $4='running' THEN now()-interval '1 hour' ELSE NULL END)
     RETURNING id`,
    [input.idempotencyKey, input.kind, JSON.stringify(input.payload), input.status ?? 'pending', input.attempts ?? 0, input.maxAttempts, input.lockToken ?? null]
  );
  return result.rows[0].id;
}

async function runWorkerFor(jobId: string) {
  const worker = createWorker({
    pool: pool as never,
    redis: redis as never,
    workerId: `gha-${safeTag}`,
    lockTtlSeconds: 30,
    jobIdAllowlist: [jobId]
  });
  await worker.pollOnce();
}

async function queryJob(jobId: string) {
  const result = await pool.query<{ status: string; attempts: number; max_attempts: number; last_error: string | null; completed_at: Date | null }>(
    'SELECT status,attempts,max_attempts,last_error,completed_at FROM public.gw_scheduled_job WHERE id=$1 LIMIT 1',
    [jobId]
  );
  return result.rows[0];
}

async function notificationCount(recipientId: string, title: string) {
  const result = await pool.query<{ count: number }>(
    'SELECT count(*)::int AS count FROM public.gw_notification WHERE recipient_person_id=$1 AND title=$2 LIMIT 1',
    [recipientId, title]
  );
  return result.rows[0].count;
}

async function cleanJob(jobId: string | undefined, keep: boolean) {
  if (!jobId || keep) return;
  await pool.query('DELETE FROM public.gw_job_execution WHERE job_id=$1', [jobId]);
  await pool.query('DELETE FROM public.gw_scheduled_job WHERE id=$1', [jobId]);
  await redis.del(`gw:job:lock:${jobId}`);
}

async function main() {
  const db = await pool.query<{ current_user: string }>('SELECT current_user LIMIT 1');
  assert(db.rows[0]?.current_user === 'postgres', 'Database connection is not using the expected server-side postgres role');

  const redisSet = await redis.set(redisProbeKey, redisProbeValue, { nx: true, ex: 60 });
  assert(redisSet === 'OK', 'Upstash synthetic probe key was not created');
  assert(await redis.get(redisProbeKey) === redisProbeValue, 'Upstash synthetic probe value did not round-trip');
  await redis.del(redisProbeKey);
  assert(await redis.get(redisProbeKey) === null, 'Upstash synthetic probe key was not deleted');

  const person = await repository.createPerson({
    email,
    name: 'GW CI Synthetic User',
    passwordHash: await hashPassword(password),
    roles: ['teacher'],
    approvalLevel: 0
  });
  const syntheticPersonId = person.id;
  personId = syntheticPersonId;

  const login = await request(app).post('/auth/login').send({ email, password });
  assert(login.status === 200 && typeof login.body.accessToken === 'string', 'Synthetic backend login failed');
  const bearer = `Bearer ${login.body.accessToken as string}`;
  const created = await request(app)
    .post('/api/modules/project-accountability/records')
    .set('authorization', bearer)
    .send({ key: recordKey, payload: { synthetic: true, runTag: safeTag } });
  assert(created.status === 201, 'Authenticated synthetic project record creation failed');
  const read = await request(app).get(`/api/modules/project-accountability/records/${encodeURIComponent(recordKey)}`).set('authorization', bearer);
  assert(read.status === 200 && read.body.recordKey === recordKey, 'Authenticated synthetic project record read-back failed');
  const denied = await request(app).get('/api/modules/finance-administration/records').set('authorization', bearer);
  assert(denied.status === 403, 'Teacher role was not denied access to the finance module');

  successJobId = await createJob({
    idempotencyKey: `gw-ci-success-${safeTag}`,
    kind: 'notification',
    payload: { recipientId: syntheticPersonId, title: notificationTitle, body: notificationBody, entityType: 'synthetic-test', entityId: recordKey },
    maxAttempts: 3
  });
  await runWorkerFor(successJobId);
  let successState = await queryJob(successJobId);
  assert(successState?.status === 'succeeded' && successState.attempts === 1, 'Synthetic notification job did not complete successfully');
  const successHistory = await pool.query<{ attempt: number; status: string }>(
    'SELECT attempt,status FROM public.gw_job_execution WHERE job_id=$1 ORDER BY attempt LIMIT 5',
    [successJobId]
  );
  assert(successHistory.rows.length === 1 && successHistory.rows[0].attempt === 1 && successHistory.rows[0].status === 'succeeded', 'Successful execution history was not persisted');
  assert(await notificationCount(syntheticPersonId, notificationTitle) === 1, 'Synthetic notification side effect count was not one');

  const duplicate = await pool.query<{ id: string }>(
    `INSERT INTO public.gw_scheduled_job(idempotency_key,kind,payload,due_at,max_attempts)
     VALUES($1,'notification','{}'::jsonb,now(),3)
     ON CONFLICT(idempotency_key) DO NOTHING
     RETURNING id`,
    [`gw-ci-success-${safeTag}`]
  );
  assert(duplicate.rows.length === 0, 'Duplicate idempotency key created a second job');
  await runWorkerFor(successJobId);
  assert(await notificationCount(syntheticPersonId, notificationTitle) === 1, 'Repeated poll duplicated the synthetic notification');

  retryJobId = await createJob({
    idempotencyKey: `gw-ci-retry-${safeTag}`,
    kind: 'unsupported-synthetic-test-kind',
    payload: {},
    maxAttempts: 2
  });
  await runWorkerFor(retryJobId);
  let retryState = await queryJob(retryJobId);
  assert(retryState?.status === 'failed' && retryState.attempts === 1 && retryState.completed_at === null, 'First synthetic failure was not retained as retryable');
  await pool.query('UPDATE public.gw_scheduled_job SET available_at=now() WHERE id=$1', [retryJobId]);
  await runWorkerFor(retryJobId);
  retryState = await queryJob(retryJobId);
  assert(retryState?.status === 'failed' && retryState.attempts === 2 && retryState.completed_at !== null, 'Terminal synthetic failure was not retained');
  preserveRetryJob = true;
  assert(retryState.last_error?.includes('Unsupported job kind') === true, 'Terminal synthetic failure reason was not retained');
  const retryHistory = await pool.query<{ attempt: number; status: string }>(
    'SELECT attempt,status FROM public.gw_job_execution WHERE job_id=$1 ORDER BY attempt LIMIT 10',
    [retryJobId]
  );
  assert(retryHistory.rows.length === 2 && retryHistory.rows.every(row => row.status === 'failed'), 'Retry attempt history was not preserved');
  recoveryJobId = await createJob({
    idempotencyKey: `gw-ci-recovery-${safeTag}`,
    kind: 'notification',
    payload: { recipientId: syntheticPersonId, title: `${notificationTitle} recovery`, body: notificationBody, entityType: 'synthetic-test', entityId: recordKey },
    maxAttempts: 3,
    status: 'running',
    attempts: 1,
    lockToken: `abandoned-${safeTag}`
  });
  await pool.query(
    `INSERT INTO public.gw_job_execution(job_id,attempt,status,started_at)
     VALUES($1,1,'claimed',now()-interval '1 hour')`,
    [recoveryJobId]
  );
  await runWorkerFor(recoveryJobId);
  const recoveryState = await queryJob(recoveryJobId);
  assert(recoveryState?.status === 'succeeded' && recoveryState.attempts === 2, 'Stale running job was not recovered by a new worker');
  const recoveryHistory = await pool.query<{ attempt: number; status: string; error: string | null }>(
    'SELECT attempt,status,error FROM public.gw_job_execution WHERE job_id=$1 ORDER BY attempt LIMIT 10',
    [recoveryJobId]
  );
  assert(recoveryHistory.rows.length === 2, 'Restart recovery did not retain both execution attempts');
  assert(recoveryHistory.rows[0].status === 'failed' && recoveryHistory.rows[0].error?.includes('lease expired') === true, 'Abandoned attempt was not closed as failed');
  assert(recoveryHistory.rows[1].status === 'succeeded', 'Recovered attempt did not complete successfully');
  assert(await notificationCount(syntheticPersonId, `${notificationTitle} recovery`) === 1, 'Restart recovery duplicated its synthetic notification');

  console.log('Live integration passed: PostgreSQL role/connectivity, Upstash probe, authenticated login/project CRUD, role denial, worker success/idempotency, retry retention, and stale-lease recovery.');
}

async function cleanup() {
  for (const [label, jobId, keep] of [
    ['success job', successJobId, false],
    ['retry job', retryJobId, preserveRetryJob],
    ['recovery job', recoveryJobId, false]
  ] as const) {
    try { await cleanJob(jobId, keep); } catch { cleanupProblems.push(label); }
  }
  if (retryJobId && preserveRetryJob) console.log(`Retained terminal synthetic failure job for audit: ${retryJobId}`);
  let cleanupPersonId = personId;
  if (!cleanupPersonId) {
    try {
      const found = await pool.query<{ id: string }>('SELECT id FROM public.gw_person WHERE email=$1 LIMIT 1', [email]);
      cleanupPersonId = found.rows[0]?.id;
    } catch { cleanupProblems.push('synthetic person lookup'); }
  }
  if (cleanupPersonId) {
    for (const [label, action] of [
      ['synthetic notifications', () => pool.query('DELETE FROM public.gw_notification WHERE recipient_person_id=$1', [cleanupPersonId])],
      ['synthetic records', () => pool.query('DELETE FROM public.gw_record WHERE created_by=$1', [cleanupPersonId])],
      ['synthetic audit events', () => pool.query('DELETE FROM public.gw_audit_event WHERE actor_person_id=$1', [cleanupPersonId])],
      ['synthetic role links', () => pool.query('DELETE FROM public.gw_person_role WHERE person_id=$1', [cleanupPersonId])],
      ['synthetic person', () => pool.query('DELETE FROM public.gw_person WHERE id=$1', [cleanupPersonId])]
    ] as const) {
      try { await action(); } catch { cleanupProblems.push(label); }
    }
  }
  try { await redis.del(redisProbeKey); } catch { cleanupProblems.push('Redis probe key'); }
  try { await pool.end(); } catch { cleanupProblems.push('database pool'); }
  if (cleanupProblems.length) {
    console.error(`Synthetic cleanup had failures in: ${cleanupProblems.join(', ')}`);
    failed = true;
  }
}

try {
  console.error = () => {};
  await main();
} catch {
  originalConsoleError('Live integration failed; detailed errors are suppressed to avoid leaking runtime configuration.');
  failed = true;
} finally {
  console.error = originalConsoleError;
  await cleanup();
}

if (failed) process.exitCode = 1;
