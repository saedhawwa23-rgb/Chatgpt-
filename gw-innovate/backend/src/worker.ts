import { Pool } from 'pg';
import { Redis } from '@upstash/redis';
import { randomUUID } from 'node:crypto';

type Job = { id: string; idempotency_key: string; kind: string; payload: Record<string, unknown>; attempts: number; max_attempts: number };
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const redis = Redis.fromEnv();
const workerId = process.env.GW_WORKER_ID ?? randomUUID();
const pollMs = Number(process.env.GW_WORKER_POLL_MS ?? 5000);

async function claim(job: Job) {
  const token = `${workerId}:${job.id}:${job.attempts + 1}`;
  const locked = await redis.set(`gw:job:lock:${job.id}`, token, { nx: true, ex: 120 });
  if (locked !== 'OK') return false;
  const result = await pool.query<Job>('UPDATE gw_scheduled_job SET status=\'running\', attempts=attempts+1, lock_token=$1, locked_at=now(), updated_at=now() WHERE id=$2 AND status IN (\'pending\',\'failed\') AND available_at <= now() AND attempts < max_attempts RETURNING id,idempotency_key,kind,payload,attempts,max_attempts', [token, job.id]);
  if (!result.rows[0]) { await redis.del(`gw:job:lock:${job.id}`); return false; }
  await pool.query('INSERT INTO gw_job_execution(job_id,attempt,status) VALUES($1,$2,\'claimed\')', [job.id, result.rows[0].attempts]);
  return result.rows[0];
}
async function execute(job: Job) {
  if (job.kind === 'notification' || job.kind === 'escalation' || job.kind === 'deadline-reminder') {
    await pool.query('INSERT INTO gw_notification(recipient_person_id,kind,title,body,entity_type,entity_id) VALUES($1,$2,$3,$4,$5,$6)', [job.payload.recipientId, job.kind, job.payload.title, job.payload.body, job.payload.entityType ?? null, job.payload.entityId ?? null]);
    return;
  }
  throw new Error(`Unsupported job kind: ${job.kind}`);
}
async function processJob(job: Job) {
  const claimed = await claim(job); if (!claimed) return;
  try {
    await execute(claimed);
    await pool.query('UPDATE gw_scheduled_job SET status=\'succeeded\',completed_at=now(),updated_at=now() WHERE id=$1', [claimed.id]);
    await pool.query('UPDATE gw_job_execution SET status=\'succeeded\',finished_at=now() WHERE job_id=$1 AND attempt=$2', [claimed.id, claimed.attempts]);
  } catch (error) {
    const nextAttempt = claimed.attempts < claimed.max_attempts;
    const delaySeconds = Math.min(3600, 2 ** claimed.attempts * 10);
    await pool.query('UPDATE gw_scheduled_job SET status=$2,available_at=now() + ($3 || \' seconds\')::interval,last_error=$4,updated_at=now() WHERE id=$1', [claimed.id, nextAttempt ? 'failed' : 'failed', delaySeconds, error instanceof Error ? error.message : String(error)]);
    await pool.query('UPDATE gw_job_execution SET status=\'failed\',error=$3,finished_at=now() WHERE job_id=$1 AND attempt=$2', [claimed.id, claimed.attempts, error instanceof Error ? error.message : String(error)]);
  } finally { await redis.del(`gw:job:lock:${claimed.id}`); }
}
export async function pollOnce() { const due = await pool.query<Job>('SELECT id,idempotency_key,kind,payload,attempts,max_attempts FROM gw_scheduled_job WHERE status IN (\'pending\',\'failed\') AND available_at <= now() AND due_at <= now() AND attempts < max_attempts ORDER BY due_at ASC LIMIT 50'); await Promise.allSettled(due.rows.map(processJob)); return due.rowCount ?? 0; }
export async function startWorker() { console.log(`GW INNOVATE worker ${workerId} polling every ${pollMs}ms`); while (true) { await pollOnce(); await new Promise(resolve => setTimeout(resolve, pollMs)); } }
if (import.meta.url === `file://${process.argv[1]}`) startWorker().catch(error => { console.error(error); process.exit(1); });
