import dotenv from 'dotenv';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Pool } from 'pg';
import { createApp } from './app.js';
import { createArgon2PasswordHasher } from './auth/auth.password.js';
import {
  PostgresRateLimitRepository,
  PostgresSessionRepository,
  PostgresUserRepository,
} from './auth/auth.repository.js';
import { PostgresTaskRepository } from './tasks/task.repository.js';

dotenv.config({ path: resolve(dirname(fileURLToPath(import.meta.url)), '../.env') });

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error('DATABASE_URL is required. Copy server/.env.example to server/.env and configure PostgreSQL.');
  process.exit(1);
}

const rawTtlDays = Number(process.env.SESSION_TTL_DAYS ?? 7);
const sessionTtlDays = Number.isFinite(rawTtlDays) && rawTtlDays > 0 ? rawTtlDays : 7;
const cookieSecure =
  process.env.COOKIE_SECURE === 'true' ||
  (process.env.COOKIE_SECURE !== 'false' && process.env.NODE_ENV === 'production');

const pool = new Pool({ connectionString: databaseUrl, max: 10, connectionTimeoutMillis: 5000 });
pool.on('error', (error) => console.error('Unexpected PostgreSQL connection error', error));

const users = new PostgresUserRepository(pool);
const sessions = new PostgresSessionRepository(pool);
const rateLimits = new PostgresRateLimitRepository(pool);
const tasks = new PostgresTaskRepository(pool);
const passwordHasher = await createArgon2PasswordHasher();

const port = Number(process.env.PORT ?? 4000);
const app = createApp({
  tasks,
  users,
  sessions,
  rateLimits,
  passwordHasher,
  clientOrigin: process.env.CLIENT_ORIGIN ?? 'http://localhost:5173',
  sessionTtlDays,
  cookieSecure,
});

const CLEANUP_INTERVAL_MS = 60 * 60 * 1000;
const cleanupTimer = setInterval(() => {
  const now = new Date();
  const staleCutoff = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  void Promise.all([
    sessions.deleteExpired(now),
    rateLimits.deleteStale(staleCutoff),
  ]).catch((error) => console.error('Background auth cleanup failed', error));
}, CLEANUP_INTERVAL_MS);
cleanupTimer.unref();

const server = app.listen(port, () => console.log(`TaskFlow API listening on http://localhost:${port}`));

const shutdown = () => {
  clearInterval(cleanupTimer);
  server.close(() => {
    void pool.end().finally(() => process.exit(0));
  });
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
