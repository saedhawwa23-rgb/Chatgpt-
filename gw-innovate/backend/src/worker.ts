import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { Redis } from '@upstash/redis';
import { pathToFileURL } from 'node:url';

type Job = {
  id: string;
  idempotency_key: string;
  kind: string;
  payload: Record<string, unknown>;
  attempts: number;
  max_attempts: number;
  status?: string;
  lock_token?: string;
};

type QueryResultLike<T = Record<string, unknown>> = { rows: T[]; rowCount: number | null };
type WorkerClient = {
  query<T = Record<string, unknown>>(text: string, values?: unknown[]): Promise<QueryResultLike<T>>;
  release(): void;
};
type WorkerPool = {
  query<T = Record<string, unknown>>(text: string, values?: unknown[]): Promise<QueryResultLike<T>>;
  connect(): Promise<WorkerClient>;
};
type WorkerRedis = {
  set(key: string, value: string, options: { nx: true; ex: number }): Promise<string | null>;
  del(key: string): Promise<number>;
};

export type WorkerDependencies = {
  pool: WorkerPool;
  redis: WorkerRedis;
  workerId?: string;
  pollMs?: number;
  lockTtlSeconds?: number;
  /** Optional scope used by isolated live integration checks. */
  jobIdAllowlist?: string[];
};

const errorText = (error: unknown) => error instanceof Error ? error.message : String(error);

export function createWorker({ pool, redis, workerId = randomUUID(), pollMs = Number(process.env.GW_WORKER_POLL_MS ?? 5000), lockTtlSeconds = 120, jobIdAllowlist }: WorkerDependencies) {
  async function claim(job: Job): Promise<Job | null> {
    const attempt = job.attempts + 1;
    const token = `${workerId}:${job.id}:${attempt}`;
    const lockKey = `gw:job:lock:${job.id}`;
    const locked = await redis.set(lockKey, token, { nx: true, ex: lockTtlSeconds });
    if (locked !== 'OK') return null;

    let client: WorkerClient | undefined;
    try {
      client = await pool.connect();
      await client.query('BEGIN');
      const result = await client.query<Job>(
        `UPDATE public.gw_scheduled_job
         SET status='running', attempts=attempts+1, lock_token=$1, locked_at=now(), updated_at=now()
         WHERE id=$2 AND attempts=$3 AND attempts < max_attempts AND due_at <= now() AND available_at <= now()
           AND (status IN ('pending','failed') OR
                (status='running' AND locked_at <= now() - ($4::int * interval '1 second')))
         RETURNING id,idempotency_key,kind,payload,attempts,max_attempts`,
        [token, job.id, job.attempts, lockTtlSeconds]
      );
      const claimed = result.rows[0];
      if (!claimed) {
        await client.query('COMMIT');
        await redis.del(lockKey);
        return null;
      }
      if (job.status === 'running' && job.attempts > 0) {
        await client.query(
          `UPDATE public.gw_job_execution
           SET status='failed',error='Worker lease expired; attempt recovered after restart',finished_at=now()
           WHERE job_id=$1 AND attempt=$2 AND status='claimed'`,
          [job.id, job.attempts]
        );
      }
      await client.query(
        `INSERT INTO public.gw_job_execution(job_id,attempt,status)
         VALUES($1,$2,'claimed')`,
        [claimed.id, claimed.attempts]
      );
      await client.query('COMMIT');
      return { ...claimed, lock_token: token };
    } catch (error) {
      try { await client?.query('ROLLBACK'); } catch { /* Preserve the original database error. */ }
      try { await redis.del(lockKey); } catch { /* The key expires automatically. */ }
      throw error;
    } finally {
      client?.release();
    }
  }

  async function execute(client: WorkerClient, job: Job) {
    if (job.kind === 'notification' || job.kind === 'escalation' || job.kind === 'deadline-reminder') {
      await client.query(
        `INSERT INTO public.gw_notification(recipient_person_id,kind,title,body,entity_type,entity_id)
         VALUES($1,$2,$3,$4,$5,$6)`,
        [job.payload.recipientId, job.kind, job.payload.title, job.payload.body, job.payload.entityType ?? null, job.payload.entityId ?? null]
      );
      return;
    }
    throw new Error(`Unsupported job kind: ${job.kind}`);
  }

  async function processJob(job: Job) {
    const claimed = await claim(job);
    if (!claimed) return false;
    const lockKey = `gw:job:lock:${claimed.id}`;
    try {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await execute(client, claimed);
        const completed = await client.query(
          `UPDATE public.gw_scheduled_job
           SET status='succeeded',completed_at=now(),lock_token=NULL,locked_at=NULL,updated_at=now()
           WHERE id=$1 AND status='running' AND lock_token=$2`,
          [claimed.id, claimed.lock_token]
        );
        if (completed.rowCount !== 1) throw new Error('JOB_LEASE_LOST');
        const history = await client.query(
          `UPDATE public.gw_job_execution
           SET status='succeeded',finished_at=now()
           WHERE job_id=$1 AND attempt=$2 AND status='claimed'`,
          [claimed.id, claimed.attempts]
        );
        if (history.rowCount !== 1) throw new Error('JOB_EXECUTION_HISTORY_MISSING');
        await client.query('COMMIT');
        return true;
      } catch (error) {
        try { await client.query('ROLLBACK'); } catch { /* Preserve the original processing error. */ }
        throw error;
      } finally {
        client.release();
      }
    } catch (error) {
      const failureMessage = errorText(error).slice(0, 4000);
      const finalizer = await pool.connect();
      try {
        await finalizer.query('BEGIN');
        const failed = await finalizer.query<{ attempts: number; max_attempts: number }>(
          `UPDATE public.gw_scheduled_job
           SET status='failed',available_at=now() + ($3::int * interval '1 second'),last_error=$4,
               completed_at=CASE WHEN attempts >= max_attempts THEN now() ELSE NULL END,
               lock_token=NULL,locked_at=NULL,updated_at=now()
           WHERE id=$1 AND status='running' AND lock_token=$2
           RETURNING attempts,max_attempts`,
          [claimed.id, claimed.lock_token, Math.min(3600, 10 * (2 ** claimed.attempts)), failureMessage]
        );
        if (failed.rows[0]) {
          await finalizer.query(
            `UPDATE public.gw_job_execution
             SET status='failed',error=$3,finished_at=now()
             WHERE job_id=$1 AND attempt=$2 AND status='claimed'`,
            [claimed.id, claimed.attempts, failureMessage]
          );
        }
        await finalizer.query('COMMIT');
      } catch (finalizeError) {
        try { await finalizer.query('ROLLBACK'); } catch { /* Preserve the finalization error. */ }
        throw finalizeError;
      } finally {
        finalizer.release();
      }
      return false;
    } finally {
      try { await redis.del(lockKey); } catch { /* TTL bounds abandoned coordination keys. */ }
    }
  }

  async function pollOnce() {
    const jobScope = jobIdAllowlist === undefined ? '' : ' AND id=ANY($2::uuid[])';
    const queryValues = jobIdAllowlist === undefined ? [lockTtlSeconds] : [lockTtlSeconds, jobIdAllowlist];
    await pool.query(
      `WITH expired AS (
         UPDATE public.gw_scheduled_job
         SET status='failed',last_error=COALESCE(last_error,'Worker lease expired after the final permitted attempt'),
             completed_at=now(),lock_token=NULL,locked_at=NULL,updated_at=now()
         WHERE status='running' AND attempts >= max_attempts
           AND locked_at <= now() - ($1::int * interval '1 second')
           ${jobScope}
         RETURNING id
       )
       UPDATE public.gw_job_execution e
       SET status='failed',error='Worker lease expired after the final permitted attempt',finished_at=now()
       FROM expired x
       WHERE e.job_id=x.id AND e.status='claimed'`,
      queryValues
    );
    const due = await pool.query<Job>(
      `SELECT id,idempotency_key,kind,payload,attempts,max_attempts,status
       FROM public.gw_scheduled_job
       WHERE due_at <= now() AND attempts < max_attempts
         AND ((status IN ('pending','failed') AND available_at <= now()) OR
              (status='running' AND locked_at <= now() - ($1::int * interval '1 second')))
         ${jobScope}
       ORDER BY due_at ASC LIMIT 50`,
      queryValues
    );
    const results = await Promise.allSettled(due.rows.map(processJob));
    for (const result of results) if (result.status === 'rejected') console.error('GW worker failed to process a candidate job', errorText(result.reason));
    return due.rowCount ?? due.rows.length;
  }

  async function startWorker() {
    console.log(`GW INNOVATE worker ${workerId} polling every ${pollMs}ms`);
    while (true) {
      try { await pollOnce(); }
      catch (error) { console.error('GW INNOVATE worker poll failed', error); }
      await new Promise(resolve => setTimeout(resolve, pollMs));
    }
  }

  return { claim, processJob, pollOnce, startWorker };
}

async function main() {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const redis = Redis.fromEnv();
  const worker = createWorker({
    pool: pool as unknown as WorkerPool,
    redis: redis as unknown as WorkerRedis,
    workerId: process.env.GW_WORKER_ID ?? randomUUID(),
    pollMs: Number(process.env.GW_WORKER_POLL_MS ?? 5000),
    lockTtlSeconds: Number(process.env.GW_WORKER_LOCK_TTL_SECONDS ?? 120)
  });
  await worker.startWorker();
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => { console.error(error); process.exit(1); });
}
