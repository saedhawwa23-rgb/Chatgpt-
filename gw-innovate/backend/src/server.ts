import { Pool } from 'pg';
import { createApp } from './app.js';
import { PgRepository } from './repository.js';

const jwtSecret = process.env.GW_JWT_SECRET?.trim();
if (!jwtSecret || jwtSecret.length < 32) throw new Error('GW_JWT_SECRET must be configured with at least 32 characters');
if (!process.env.GW_FRONTEND_URL?.trim()) throw new Error('GW_FRONTEND_URL must be configured');
const pool = new Pool({ connectionString: process.env.DATABASE_URL ?? 'postgres://gw:change-me-in-local-only@localhost:5432/gw_innovate' });
const app = createApp(new PgRepository(pool));
const port = Number(process.env.PORT ?? 4100);
const server = app.listen(port, () => console.log(`GW INNOVATE API listening on ${port} with PostgreSQL persistence`));
const shutdown = async () => { server.close(); await pool.end(); process.exit(0); };
process.on('SIGTERM', shutdown); process.on('SIGINT', shutdown);
