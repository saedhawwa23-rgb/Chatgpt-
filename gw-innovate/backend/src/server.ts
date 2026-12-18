import { Pool } from 'pg';
import { createApp } from './app.js';
import { prepareDatabaseUrl } from './databaseUrl.js';
import { PgRepository } from './repository.js';

const configuredDatabaseUrl = process.env.DATABASE_URL ?? 'postgres://gw:change-me-in-local-only@localhost:5432/gw_innovate';
const pool = new Pool({ connectionString: prepareDatabaseUrl(configuredDatabaseUrl) });
const app = createApp(new PgRepository(pool));
const port = Number(process.env.PORT || 10000);

const start = async () => {
  try {
    await pool.query('SELECT 1');
    console.log('Database connection check passed');
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    console.error(`Database connection check failed; API will not start: ${detail}`);
    await pool.end().catch(() => undefined);
    process.exitCode = 1;
    return;
  }

  const server = app.listen(port, '0.0.0.0', () => console.log(`Server running on port ${port}`));
  const shutdown = async () => {
    server.close();
    await pool.end();
    process.exit(0);
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
};

void start();
