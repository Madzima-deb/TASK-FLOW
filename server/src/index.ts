import dotenv from 'dotenv';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Pool } from 'pg';
import { createApp } from './app.js';
import { PostgresTaskRepository } from './tasks/task.repository.js';

dotenv.config({ path: resolve(dirname(fileURLToPath(import.meta.url)), '../.env') });

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error('DATABASE_URL is required. Copy server/.env.example to server/.env and configure PostgreSQL.');
  process.exit(1);
}

const pool = new Pool({ connectionString: databaseUrl, max: 10, connectionTimeoutMillis: 5000 });
pool.on('error', (error) => console.error('Unexpected PostgreSQL connection error', error));

const port = Number(process.env.PORT ?? 4000);
const app = createApp(new PostgresTaskRepository(pool), process.env.CLIENT_ORIGIN ?? 'http://localhost:5173');
const server = app.listen(port, () => console.log(`TaskFlow API listening on http://localhost:${port}`));

const shutdown = () => server.close(() => { void pool.end().finally(() => process.exit(0)); });
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
