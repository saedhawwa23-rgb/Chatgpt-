import { describe, expect, it } from 'vitest';
import { createWorker } from '../src/worker.js';

type TestJob = {
  id: string;
  idempotency_key: string;
  kind: string;
  payload: Record<string, unknown>;
  attempts: number;
  max_attempts: number;
  status?: string;
};

type QueryLog = { scope: 'pool' | 'client'; text: string; values?: unknown[] };

function makeFixture(jobs: TestJob[], redisResult: string | null = 'OK', failNotification = false) {
  const log: QueryLog[] = [];
  const candidates = [...jobs];
  const claimedAttempts = new Set<string>();
  let connections = 0;
  const client = {
    async query(text: string, values?: unknown[]) {
      log.push({ scope: 'client', text, values });
      if (text.includes('INSERT INTO public.gw_notification') && failNotification) throw new Error('synthetic notification insert failure');
      if (text.includes('UPDATE public.gw_scheduled_job') && text.includes('RETURNING id,idempotency_key')) {
        const requested = String(values?.[1]);
        const candidate = jobs.find(job => job.id === requested && job.attempts === Number(values?.[2]));
        if (!candidate) return { rows: [], rowCount: 0 };
        const attemptKey = `${candidate.id}:${candidate.attempts + 1}`;
        if (claimedAttempts.has(attemptKey)) return { rows: [], rowCount: 0 };
        claimedAttempts.add(attemptKey);
        return { rows: [{ ...candidate, attempts: candidate.attempts + 1 }], rowCount: 1 };
      }
      if (text.includes('UPDATE public.gw_scheduled_job') && text.includes("SET status='failed',available_at")) {
        const failedJob = jobs.find(job => job.id === values?.[0]);
        return { rows: failedJob ? [{ attempts: failedJob.attempts + 1, max_attempts: failedJob.max_attempts }] : [], rowCount: failedJob ? 1 : 0 };
      }
      if (text.includes('UPDATE public.gw_scheduled_job') && text.includes("status='succeeded'")) return { rows: [], rowCount: 1 };
      if (text.includes('UPDATE public.gw_job_execution')) return { rows: [], rowCount: 1 };
      return { rows: [], rowCount: 1 };
    },
    release() {}
  };
  const pool = {
    async connect() { connections += 1; return client; },
    async query(text: string, values?: unknown[]) {
      log.push({ scope: 'pool', text, values });
      if (text.includes('SELECT id,idempotency_key,kind,payload,attempts,max_attempts')) {
        const next = candidates.shift();
        return { rows: next ? [next] : [], rowCount: next ? 1 : 0 };
      }
      return { rows: [], rowCount: 0 };
    }
  };
  const redis = {
    async set() { return redisResult; },
    async del() { return 1; }
  };
  return { pool, redis, log, get connections() { return connections; } };
}

const job = (overrides: Partial<TestJob> = {}): TestJob => ({
  id: '00000000-0000-0000-0000-000000000101',
  idempotency_key: 'unit-test-job',
  kind: 'notification',
  payload: { recipientId: 'synthetic-person', title: 'Test only', body: 'No delivery is configured.' },
  attempts: 0,
  max_attempts: 3,
  status: 'pending',
  ...overrides
});

describe('GW background worker', () => {
  it('does not claim a database job when the Redis distributed lock is held', async () => {
    const fixture = makeFixture([job()], null);
    const worker = createWorker({ pool: fixture.pool as never, redis: fixture.redis as never, workerId: 'test-worker' });
    await worker.pollOnce();
    expect(fixture.connections).toBe(0);
    expect(fixture.log.some(entry => entry.text.includes('INSERT INTO public.gw_notification'))).toBe(false);
  });

  it('commits the notification effect and successful job history in one transaction', async () => {
    const fixture = makeFixture([job()]);
    const worker = createWorker({ pool: fixture.pool as never, redis: fixture.redis as never, workerId: 'test-worker' });
    await worker.pollOnce();
    const transaction = fixture.log.filter(entry => entry.scope === 'client').map(entry => entry.text.trim());
    const begin = transaction.indexOf('BEGIN');
    const notification = transaction.findIndex(text => text.includes('INSERT INTO public.gw_notification'));
    const complete = transaction.findIndex(text => text.includes("SET status='succeeded'"));
    const history = transaction.findIndex(text => text.includes('UPDATE public.gw_job_execution') && text.includes("status='succeeded'"));
    const commit = transaction.lastIndexOf('COMMIT');
    expect(begin).toBeGreaterThanOrEqual(0);
    expect(notification).toBeGreaterThan(begin);
    expect(complete).toBeGreaterThan(notification);
    expect(history).toBeGreaterThan(complete);
    expect(commit).toBeGreaterThan(history);
  });

  it('does not execute a duplicate job attempt twice', async () => {
    const duplicate = job({ idempotency_key: 'duplicate-attempt' });
    const fixture = makeFixture([duplicate, duplicate]);
    const worker = createWorker({ pool: fixture.pool as never, redis: fixture.redis as never, workerId: 'idempotency-worker' });
    await worker.pollOnce();
    await worker.pollOnce();
    expect(fixture.log.filter(entry => entry.text.includes('INSERT INTO public.gw_notification'))).toHaveLength(1);
    expect(fixture.log.filter(entry => entry.text.includes('INSERT INTO public.gw_job_execution'))).toHaveLength(1);
  });

  it('scopes both poll queries to an explicit job allowlist', async () => {
    const fixture = makeFixture([job()]);
    const allowlist = [job().id];
    const worker = createWorker({ pool: fixture.pool as never, redis: fixture.redis as never, jobIdAllowlist: allowlist });
    await worker.pollOnce();
    const expired = fixture.log.find(entry => entry.text.includes('WITH expired'));
    const selection = fixture.log.find(entry => entry.text.includes('SELECT id,idempotency_key,kind,payload,attempts,max_attempts'));
    expect(expired?.text).toContain('id=ANY($2::uuid[])');
    expect(expired?.values).toEqual([120, allowlist]);
    expect(selection?.text).toContain('id=ANY($2::uuid[])');
    expect(selection?.values).toEqual([120, allowlist]);
  });

  it('selects and claims stale running jobs so a restarted worker can recover them', async () => {
    const stale = job({ attempts: 1, idempotency_key: 'stale-worker-recovery', status: 'running' });
    const fixture = makeFixture([stale]);
    const worker = createWorker({ pool: fixture.pool as never, redis: fixture.redis as never, workerId: 'restarted-worker', lockTtlSeconds: 120 });
    await worker.pollOnce();
    const selection = fixture.log.find(entry => entry.text.includes('SELECT id,idempotency_key,kind,payload,attempts,max_attempts'))?.text ?? '';
    const claim = fixture.log.find(entry => entry.scope === 'client' && entry.text.includes('RETURNING id,idempotency_key'))?.text ?? '';
    expect(selection).toContain("status='running'");
    expect(selection).toContain('locked_at <= now()');
    expect(claim).toContain("status='running'");
    expect(claim).toContain('locked_at <= now()');
    expect(fixture.log.some(entry => entry.scope === 'client' && entry.text.includes('UPDATE public.gw_job_execution') && entry.text.includes('Worker lease expired'))).toBe(true);
  });

  it('retains failed-job and attempt history records across bounded retries', async () => {
    const first = job({ kind: 'unsupported-synthetic-kind', attempts: 0, idempotency_key: 'retry-test' });
    const second = { ...first, attempts: 1 };
    const fixture = makeFixture([first, second]);
    const worker = createWorker({ pool: fixture.pool as never, redis: fixture.redis as never, workerId: 'retry-worker' });
    await worker.pollOnce();
    await worker.pollOnce();
    const failures = fixture.log.filter(entry => entry.scope === 'client' && entry.text.includes("SET status='failed',available_at"));
    const historyFailures = fixture.log.filter(entry => entry.scope === 'client' && entry.text.includes('UPDATE public.gw_job_execution') && entry.text.includes('WHERE job_id=$1 AND attempt=$2'));
    expect(failures).toHaveLength(2);
    expect(fixture.log.some(entry => entry.scope === 'client' && entry.text.includes("SET status='failed',available_at"))).toBe(true);
    expect(fixture.log.filter(entry => entry.text.includes('INSERT INTO public.gw_job_execution'))).toHaveLength(2);
    expect(historyFailures).toHaveLength(2);
  });

  it('rolls back the job effect before recording a retryable execution failure', async () => {
    const fixture = makeFixture([job()], 'OK', true);
    const worker = createWorker({ pool: fixture.pool as never, redis: fixture.redis as never, workerId: 'failing-worker' });
    await worker.pollOnce();
    const statements = fixture.log.filter(entry => entry.scope === 'client').map(entry => entry.text.trim());
    expect(statements).toContain('ROLLBACK');
    expect(fixture.log.some(entry => entry.scope === 'client' && entry.text.includes("SET status='failed',available_at"))).toBe(true);
  });
});
