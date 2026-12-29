import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { SESSION_COOKIE_NAME, hashSessionToken } from '../auth/auth.crypto.js';
import { createArgon2PasswordHasher } from '../auth/auth.password.js';
import {
  PostgresRateLimitRepository,
  PostgresSessionRepository,
  PostgresUserRepository,
} from '../auth/auth.repository.js';
import { PostgresTaskRepository } from '../tasks/task.repository.js';

const here = dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: resolve(here, '../../.env') });

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
const mainDatabaseUrl = process.env.DATABASE_URL;

const assertSafeTestDatabase = (urlString: string) => {
  const parsed = new URL(urlString);
  const dbName = parsed.pathname.replace(/^\//, '').toLowerCase();
  if (mainDatabaseUrl && urlString === mainDatabaseUrl) {
    throw new Error('TEST_DATABASE_URL must be different from DATABASE_URL.');
  }
  if (dbName === 'taskflow' || dbName === 'postgres') {
    throw new Error(
      `Refusing to run integration tests against "${dbName}". Use a dedicated test database (e.g. taskflow_test).`,
    );
  }
};

const extractCookie = (res: request.Response): string => {
  const raw = res.headers['set-cookie'];
  const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const sessionCookie = list.find((c) => c.startsWith(`${SESSION_COOKIE_NAME}=`));
  if (!sessionCookie) throw new Error('Expected session cookie to be set');
  return sessionCookie.split(';')[0]!;
};

const suite = testDatabaseUrl ? describe : describe.skip;

suite('PostgreSQL user isolation integration tests', () => {
  const schemaName = `taskflow_it_${randomUUID().replace(/-/g, '')}`;
  let adminPool: Pool;
  let pool: Pool;
  let app: ReturnType<typeof createApp>;

  beforeAll(async () => {
    assertSafeTestDatabase(testDatabaseUrl!);
    adminPool = new Pool({ connectionString: testDatabaseUrl!, max: 2, connectionTimeoutMillis: 5000 });
    await adminPool.query(`CREATE SCHEMA "${schemaName}"`);

    pool = new Pool({
      connectionString: testDatabaseUrl!,
      max: 5,
      connectionTimeoutMillis: 5000,
      options: `-c search_path=${schemaName}`,
    });

    const schemaSql = readFileSync(resolve(here, '../../db/schema.sql'), 'utf8');
    await pool.query(schemaSql);

    const passwordHasher = await createArgon2PasswordHasher();
    app = createApp({
      tasks: new PostgresTaskRepository(pool),
      users: new PostgresUserRepository(pool),
      sessions: new PostgresSessionRepository(pool),
      rateLimits: new PostgresRateLimitRepository(pool),
      passwordHasher,
      clientOrigin: 'http://localhost:5173',
      sessionTtlDays: 7,
      cookieSecure: false,
    });
  });

  beforeEach(async () => {
    await pool.query('TRUNCATE TABLE tasks, sessions, auth_rate_limits, users RESTART IDENTITY CASCADE');
  });

  afterAll(async () => {
    await pool?.end();
    if (adminPool) {
      await adminPool.query(`DROP SCHEMA IF EXISTS "${schemaName}" CASCADE`);
      await adminPool.end();
    }
  });

  const register = async (email: string, password = 'strong-password-123', name = '') => {
    const res = await request(app).post('/api/auth/register').send({ email, password, name }).expect(201);
    return {
      cookie: extractCookie(res),
      csrfToken: res.body.data.csrfToken as string,
      userId: res.body.data.user.id as string,
    };
  };

  it('stores argon2id password hashes and hashed session tokens in PostgreSQL', async () => {
    const alice = await register('alice-pg@example.com', 'super-secret-pg-pass', 'Alice');
    const rawToken = alice.cookie.slice(`${SESSION_COOKIE_NAME}=`.length);

    const { rows: userRows } = await pool.query<{ password_hash: string }>(
      'SELECT password_hash FROM users WHERE id = $1',
      [alice.userId],
    );
    expect(userRows[0]!.password_hash).toMatch(/^\$argon2id\$/);

    const { rows: sessionRows } = await pool.query<{ token_hash: string }>(
      'SELECT token_hash FROM sessions WHERE user_id = $1',
      [alice.userId],
    );
    expect(sessionRows[0]!.token_hash.trim()).toBe(hashSessionToken(rawToken));
  });

  it('prevents User A and User B from accessing each other tasks in PostgreSQL', async () => {
    const userA = await register('usera-pg@example.com');
    const userB = await register('userb-pg@example.com');

    const createdA = await request(app)
      .post('/api/tasks')
      .set('Cookie', userA.cookie)
      .set('X-CSRF-Token', userA.csrfToken)
      .send({ title: 'User A Postgres task', description: 'Private', priority: 'high' })
      .expect(201);
    const taskIdA = createdA.body.data.id as string;

    const createdB = await request(app)
      .post('/api/tasks')
      .set('Cookie', userB.cookie)
      .set('X-CSRF-Token', userB.csrfToken)
      .send({ title: 'User B Postgres task', priority: 'low' })
      .expect(201);
    const taskIdB = createdB.body.data.id as string;

    const listA = await request(app).get('/api/tasks').set('Cookie', userA.cookie).expect(200);
    expect(listA.body.data.map((t: { id: string }) => t.id)).toEqual([taskIdA]);

    const listB = await request(app).get('/api/tasks').set('Cookie', userB.cookie).expect(200);
    expect(listB.body.data.map((t: { id: string }) => t.id)).toEqual([taskIdB]);

    // User B tries every operation against User A's task
    await request(app).get(`/api/tasks/${taskIdA}`).set('Cookie', userB.cookie).expect(404);
    await request(app)
      .patch(`/api/tasks/${taskIdA}`)
      .set('Cookie', userB.cookie)
      .set('X-CSRF-Token', userB.csrfToken)
      .send({ title: 'Tampered', completed: true })
      .expect(404);
    await request(app)
      .delete(`/api/tasks/${taskIdA}`)
      .set('Cookie', userB.cookie)
      .set('X-CSRF-Token', userB.csrfToken)
      .expect(404);

    // Verify User A's row in PostgreSQL is untouched
    const { rows } = await pool.query<{ title: string; completed: boolean; user_id: string }>(
      'SELECT title, completed, user_id FROM tasks WHERE id = $1',
      [taskIdA],
    );
    expect(rows[0]).toEqual({
      title: 'User A Postgres task',
      completed: false,
      user_id: userA.userId,
    });
  });

  it('rejects expired sessions, deletes session rows on logout, and enforces CSRF', async () => {
    const alice = await register('session-pg@example.com');

    // Missing CSRF fails
    await request(app)
      .post('/api/tasks')
      .set('Cookie', alice.cookie)
      .send({ title: 'No CSRF' })
      .expect(403);

    // Expire session directly in PostgreSQL
    await pool.query("UPDATE sessions SET expires_at = NOW() - INTERVAL '1 minute' WHERE user_id = $1", [
      alice.userId,
    ]);
    await request(app).get('/api/tasks').set('Cookie', alice.cookie).expect(401);

    // Re-login and logout deletes row from PostgreSQL
    const login = await request(app)
      .post('/api/auth/login')
      .send({ email: 'session-pg@example.com', password: 'strong-password-123' })
      .expect(200);
    const cookie = extractCookie(login);
    const csrf = login.body.data.csrfToken as string;

    await request(app).post('/api/auth/logout').set('Cookie', cookie).set('X-CSRF-Token', csrf).expect(204);
    const { rows } = await pool.query('SELECT id FROM sessions WHERE user_id = $1', [alice.userId]);
    expect(rows).toHaveLength(0);
  });

  it('persists failed-login and registration rate limits in PostgreSQL', async () => {
    await register('ratelimit-pg@example.com', 'correct-password');

    for (let i = 0; i < 5; i += 1) {
      await request(app)
        .post('/api/auth/login')
        .send({ email: 'ratelimit-pg@example.com', password: 'wrong-password' })
        .expect(401);
    }
    await request(app)
      .post('/api/auth/login')
      .send({ email: 'ratelimit-pg@example.com', password: 'correct-password' })
      .expect(429);

    // Already used 1 registration above, 4 more allowed, 6th blocked
    for (let i = 0; i < 4; i += 1) {
      await register(`reglimit-${i}@example.com`);
    }
    await request(app)
      .post('/api/auth/register')
      .send({ email: 'reglimit-blocked@example.com', password: 'strong-password-123' })
      .expect(429);
  });
});
