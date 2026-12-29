import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { SESSION_COOKIE_NAME, hashSessionToken } from '../auth/auth.crypto.js';
import { createArgon2PasswordHasher } from '../auth/auth.password.js';
import { DuplicateEmailError } from '../auth/auth.repository.js';
import type {
  CreateSessionInput,
  CreateUserInput,
  PublicUser,
  RateLimitDecision,
  RateLimitRepository,
  RateLimitRule,
  SessionRecord,
  SessionRepository,
  SessionWithUser,
  UserRecord,
  UserRepository,
} from '../auth/auth.types.js';
import type {
  CreateTaskInput,
  Task,
  TaskFilters,
  TaskRepository,
  UpdateTaskInput,
} from './task.types.js';

class MemoryUserRepository implements UserRepository {
  users: UserRecord[] = [];

  async findByEmail(email: string): Promise<UserRecord | undefined> {
    return this.users.find((u) => u.email.toLowerCase() === email.toLowerCase());
  }

  async findById(id: string): Promise<PublicUser | undefined> {
    const user = this.users.find((u) => u.id === id);
    if (!user) return undefined;
    return { id: user.id, email: user.email, name: user.name, createdAt: user.createdAt };
  }

  async create(input: CreateUserInput): Promise<PublicUser> {
    if (await this.findByEmail(input.email)) throw new DuplicateEmailError();
    const now = new Date().toISOString();
    const user: UserRecord = {
      id: randomUUID(),
      email: input.email.toLowerCase(),
      name: input.name,
      passwordHash: input.passwordHash,
      createdAt: now,
      updatedAt: now,
    };
    this.users.push(user);
    return { id: user.id, email: user.email, name: user.name, createdAt: user.createdAt };
  }
}

class MemorySessionRepository implements SessionRepository {
  sessions: SessionRecord[] = [];

  constructor(private readonly users: MemoryUserRepository) {}

  async create(input: CreateSessionInput): Promise<SessionRecord> {
    const now = new Date().toISOString();
    const session: SessionRecord = {
      id: randomUUID(),
      tokenHash: input.tokenHash,
      userId: input.userId,
      csrfToken: input.csrfToken,
      expiresAt: input.expiresAt.toISOString(),
      createdAt: now,
      lastSeenAt: now,
    };
    this.sessions.push(session);
    return session;
  }

  async findActiveByTokenHash(tokenHash: string, now: Date): Promise<SessionWithUser | undefined> {
    const session = this.sessions.find(
      (s) => s.tokenHash === tokenHash && new Date(s.expiresAt).getTime() > now.getTime(),
    );
    if (!session) return undefined;
    const user = await this.users.findById(session.userId);
    if (!user) return undefined;
    return { session, user };
  }

  async touch(id: string, now: Date): Promise<void> {
    const session = this.sessions.find((s) => s.id === id);
    if (session) session.lastSeenAt = now.toISOString();
  }

  async deleteByTokenHash(tokenHash: string): Promise<void> {
    this.sessions = this.sessions.filter((s) => s.tokenHash !== tokenHash);
  }

  async deleteExpired(now: Date): Promise<number> {
    const before = this.sessions.length;
    this.sessions = this.sessions.filter((s) => new Date(s.expiresAt).getTime() > now.getTime());
    return before - this.sessions.length;
  }
}

class MemoryRateLimitRepository implements RateLimitRepository {
  buckets = new Map<string, { count: number; windowStartedAt: number; lockedUntil: number | null }>();

  async check(bucketKey: string, now: Date): Promise<RateLimitDecision> {
    const entry = this.buckets.get(bucketKey);
    if (!entry?.lockedUntil || entry.lockedUntil <= now.getTime()) {
      return { allowed: true, retryAfterSeconds: 0 };
    }
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((entry.lockedUntil - now.getTime()) / 1000)),
    };
  }

  async consume(bucketKey: string, rule: RateLimitRule, now: Date): Promise<RateLimitDecision> {
    const ts = now.getTime();
    const existing = this.buckets.get(bucketKey);
    const shouldReset =
      !existing ||
      (existing.lockedUntil !== null && existing.lockedUntil <= ts) ||
      (existing.lockedUntil === null && existing.windowStartedAt <= ts - rule.windowMs);

    const count = shouldReset ? 1 : existing.count + 1;
    const windowStartedAt = shouldReset ? ts : existing.windowStartedAt;
    const lockedUntil =
      !shouldReset && existing.lockedUntil !== null && existing.lockedUntil > ts
        ? existing.lockedUntil
        : count >= rule.maxAttempts
          ? ts + rule.lockoutMs
          : null;

    this.buckets.set(bucketKey, { count, windowStartedAt, lockedUntil });

    if (count > rule.maxAttempts && lockedUntil !== null && lockedUntil > ts) {
      return {
        allowed: false,
        retryAfterSeconds: Math.max(1, Math.ceil((lockedUntil - ts) / 1000)),
      };
    }
    return { allowed: true, retryAfterSeconds: 0 };
  }

  async reset(bucketKey: string): Promise<void> {
    this.buckets.delete(bucketKey);
  }

  async deleteStale(cutoff: Date): Promise<number> {
    let removed = 0;
    for (const [key, entry] of this.buckets.entries()) {
      if (entry.windowStartedAt <= cutoff.getTime() && (!entry.lockedUntil || entry.lockedUntil <= Date.now())) {
        this.buckets.delete(key);
        removed += 1;
      }
    }
    return removed;
  }
}

class MemoryTaskRepository implements TaskRepository {
  tasks: Array<Task & { userId: string }> = [];
  lastFilters: TaskFilters | undefined;

  async list(userId: string, filters: TaskFilters): Promise<Task[]> {
    this.lastFilters = filters;
    return this.tasks
      .filter(
        (task) =>
          task.userId === userId &&
          (!filters.status || task.completed === (filters.status === 'completed')) &&
          (!filters.priority || task.priority === filters.priority),
      )
      .map(({ userId: _owner, ...task }) => task);
  }

  async find(userId: string, id: string): Promise<Task | undefined> {
    const found = this.tasks.find((task) => task.userId === userId && task.id === id);
    if (!found) return undefined;
    const { userId: _owner, ...task } = found;
    return task;
  }

  async create(userId: string, input: CreateTaskInput): Promise<Task> {
    const now = new Date().toISOString();
    const record = {
      id: randomUUID(),
      userId,
      title: input.title,
      description: input.description ?? '',
      priority: input.priority ?? 'medium',
      completed: false,
      createdAt: now,
      updatedAt: now,
    };
    this.tasks.push(record);
    const { userId: _owner, ...task } = record;
    return task;
  }

  async update(userId: string, id: string, input: UpdateTaskInput): Promise<Task | undefined> {
    const index = this.tasks.findIndex((task) => task.userId === userId && task.id === id);
    if (index < 0) return undefined;
    this.tasks[index] = { ...this.tasks[index]!, ...input, updatedAt: new Date().toISOString() };
    const { userId: _owner, ...task } = this.tasks[index]!;
    return task;
  }

  async remove(userId: string, id: string): Promise<boolean> {
    const before = this.tasks.length;
    this.tasks = this.tasks.filter((task) => !(task.userId === userId && task.id === id));
    return this.tasks.length < before;
  }
}

const passwordHasherPromise = createArgon2PasswordHasher();

const setupTestApp = async (options?: { now?: () => Date; registerMax?: number }) => {
  const users = new MemoryUserRepository();
  const sessions = new MemorySessionRepository(users);
  const rateLimits = new MemoryRateLimitRepository();
  const tasks = new MemoryTaskRepository();
  const passwordHasher = await passwordHasherPromise;
  const app = createApp({
    tasks,
    users,
    sessions,
    rateLimits,
    passwordHasher,
    clientOrigin: 'http://localhost:5173',
    sessionTtlDays: 7,
    cookieSecure: false,
    now: options?.now,
    registerIpRule: options?.registerMax
      ? { maxAttempts: options.registerMax, windowMs: 15 * 60 * 1000, lockoutMs: 15 * 60 * 1000 }
      : undefined,
  });
  return { app, users, sessions, rateLimits, tasks };
};

const extractCookie = (res: request.Response): string => {
  const raw = res.headers['set-cookie'];
  const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const sessionCookie = list.find((c) => c.startsWith(`${SESSION_COOKIE_NAME}=`));
  if (!sessionCookie) throw new Error('Expected session cookie to be set');
  return sessionCookie.split(';')[0]!;
};

const registerUser = async (app: ReturnType<typeof createApp>, email: string, password = 'password123', name = '') => {
  const res = await request(app).post('/api/auth/register').send({ email, password, name }).expect(201);
  return {
    cookie: extractCookie(res),
    csrfToken: res.body.data.csrfToken as string,
    user: res.body.data.user as PublicUser,
    setCookieHeader: (Array.isArray(res.headers['set-cookie']) ? res.headers['set-cookie'] : [res.headers['set-cookie']]).join('; '),
  };
};

describe('TaskFlow auth & task API', () => {
  it('registers with argon2id hash, httpOnly cookie, hashed session token, and never leaks passwordHash', async () => {
    const { app, users, sessions } = await setupTestApp();
    const alice = await registerUser(app, 'Alice@Example.com', 'super-secret-pass', 'Alice');

    expect(alice.user.email).toBe('alice@example.com');
    expect(alice.user).not.toHaveProperty('passwordHash');
    expect(alice.user).not.toHaveProperty('password_hash');
    expect(alice.setCookieHeader.toLowerCase()).toContain('httponly');
    expect(alice.setCookieHeader.toLowerCase()).toContain('samesite=lax');

    const storedUser = users.users[0]!;
    expect(storedUser.passwordHash).toMatch(/^\$argon2id\$/);
    expect(storedUser.passwordHash).not.toContain('super-secret-pass');

    const rawToken = alice.cookie.slice(`${SESSION_COOKIE_NAME}=`.length);
    expect(sessions.sessions[0]!.tokenHash).toBe(hashSessionToken(rawToken));
    expect(sessions.sessions[0]!.tokenHash).not.toBe(rawToken);
  });

  it('rejects unauthenticated access to /api/tasks and /api/auth/me', async () => {
    const { app } = await setupTestApp();
    await request(app).get('/api/auth/me').expect(401);
    await request(app).get('/api/tasks').expect(401);
    await request(app).post('/api/tasks').send({ title: 'Blocked' }).expect(401);
  });

  it('enforces CSRF tokens and allowed Origin header on mutating requests', async () => {
    const { app } = await setupTestApp();
    const alice = await registerUser(app, 'csrf@example.com');

    await request(app)
      .post('/api/tasks')
      .set('Cookie', alice.cookie)
      .send({ title: 'Missing CSRF' })
      .expect(403);

    await request(app)
      .post('/api/tasks')
      .set('Cookie', alice.cookie)
      .set('X-CSRF-Token', 'wrong-token')
      .send({ title: 'Wrong CSRF' })
      .expect(403);

    await request(app)
      .post('/api/tasks')
      .set('Cookie', alice.cookie)
      .set('X-CSRF-Token', alice.csrfToken)
      .set('Origin', 'https://evil.example.com')
      .send({ title: 'Bad origin' })
      .expect(403);

    await request(app)
      .post('/api/auth/logout')
      .set('Cookie', alice.cookie)
      .expect(403);
  });

  it('supports login, /me, logout session invalidation, and expires sessions', async () => {
    let currentTime = new Date('2026-01-01T00:00:00.000Z');
    const { app } = await setupTestApp({ now: () => currentTime });
    const alice = await registerUser(app, 'expire@example.com', 'correct-horse-battery');

    const me = await request(app).get('/api/auth/me').set('Cookie', alice.cookie).expect(200);
    expect(me.body.data.user.email).toBe('expire@example.com');

    // Advance past 7-day expiry
    currentTime = new Date('2026-01-09T00:00:00.000Z');
    await request(app).get('/api/tasks').set('Cookie', alice.cookie).expect(401);

    // Log back in and then log out
    const login = await request(app)
      .post('/api/auth/login')
      .send({ email: 'expire@example.com', password: 'correct-horse-battery' })
      .expect(200);
    const cookie = extractCookie(login);
    const csrf = login.body.data.csrfToken as string;

    await request(app).post('/api/auth/logout').set('Cookie', cookie).set('X-CSRF-Token', csrf).expect(204);
    await request(app).get('/api/auth/me').set('Cookie', cookie).expect(401);
  });

  it('locks out repeated failed logins and resets after a successful login', async () => {
    const { app } = await setupTestApp();
    await registerUser(app, 'lock@example.com', 'right-password');

    for (let i = 0; i < 4; i += 1) {
      await request(app)
        .post('/api/auth/login')
        .send({ email: 'lock@example.com', password: 'wrong-password' })
        .expect(401);
    }

    // Successful login before lockout resets the counter
    await request(app)
      .post('/api/auth/login')
      .send({ email: 'lock@example.com', password: 'right-password' })
      .expect(200);

    // 5 consecutive failures lock out the 6th attempt
    for (let i = 0; i < 5; i += 1) {
      await request(app)
        .post('/api/auth/login')
        .send({ email: 'lock@example.com', password: 'wrong-password' })
        .expect(401);
    }

    const blocked = await request(app)
      .post('/api/auth/login')
      .send({ email: 'lock@example.com', password: 'right-password' })
      .expect(429);
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
  });

  it('rate limits repeated registrations from the same IP', async () => {
    const { app } = await setupTestApp({ registerMax: 5 });
    for (let i = 0; i < 5; i += 1) {
      await registerUser(app, `reg${i}@example.com`);
    }
    const blocked = await request(app)
      .post('/api/auth/register')
      .send({ email: 'reg5@example.com', password: 'password123' })
      .expect(429);
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
  });

  it('isolates tasks strictly between User A and User B', async () => {
    const { app } = await setupTestApp();
    const userA = await registerUser(app, 'alice@example.com');
    const userB = await registerUser(app, 'bob@example.com');

    const created = await request(app)
      .post('/api/tasks')
      .set('Cookie', userA.cookie)
      .set('X-CSRF-Token', userA.csrfToken)
      .send({ title: 'Alice private task', description: 'Secret notes', priority: 'high' })
      .expect(201);
    const taskId = created.body.data.id as string;

    // User B cannot list, fetch, edit, or delete User A's task
    const listB = await request(app).get('/api/tasks').set('Cookie', userB.cookie).expect(200);
    expect(listB.body.data).toEqual([]);

    await request(app).get(`/api/tasks/${taskId}`).set('Cookie', userB.cookie).expect(404);
    await request(app)
      .patch(`/api/tasks/${taskId}`)
      .set('Cookie', userB.cookie)
      .set('X-CSRF-Token', userB.csrfToken)
      .send({ title: 'Hacked', completed: true })
      .expect(404);
    await request(app)
      .delete(`/api/tasks/${taskId}`)
      .set('Cookie', userB.cookie)
      .set('X-CSRF-Token', userB.csrfToken)
      .expect(404);

    // User A's task is untouched
    const fetchedA = await request(app).get(`/api/tasks/${taskId}`).set('Cookie', userA.cookie).expect(200);
    expect(fetchedA.body.data).toMatchObject({
      title: 'Alice private task',
      description: 'Secret notes',
      priority: 'high',
      completed: false,
    });
  });

  it('lists with validated filters, rejects invalid input, updates completion, and deletes own task', async () => {
    const { app, tasks } = await setupTestApp();
    const alice = await registerUser(app, 'crud@example.com');

    const created = await request(app)
      .post('/api/tasks')
      .set('Cookie', alice.cookie)
      .set('X-CSRF-Token', alice.csrfToken)
      .send({ title: 'Write summary', description: 'One paragraph', priority: 'high' })
      .expect(201);

    const listed = await request(app)
      .get('/api/tasks?status=pending&priority=high')
      .set('Cookie', alice.cookie)
      .expect(200);
    expect(listed.body.data).toHaveLength(1);
    expect(tasks.lastFilters).toEqual({ status: 'pending', priority: 'high' });

    await request(app)
      .post('/api/tasks')
      .set('Cookie', alice.cookie)
      .set('X-CSRF-Token', alice.csrfToken)
      .send({ title: '   ' })
      .expect(400);
    await request(app)
      .post('/api/tasks')
      .set('Cookie', alice.cookie)
      .set('X-CSRF-Token', alice.csrfToken)
      .send({ title: 'Valid title', unexpected: true })
      .expect(400);
    await request(app)
      .patch(`/api/tasks/${created.body.data.id}`)
      .set('Cookie', alice.cookie)
      .set('X-CSRF-Token', alice.csrfToken)
      .send({})
      .expect(400);
    await request(app).get('/api/tasks/not-a-uuid').set('Cookie', alice.cookie).expect(400);
    await request(app).get('/api/tasks/c234db0c-7ab1-49d5-815e-15a6903803a1').set('Cookie', alice.cookie).expect(404);

    await request(app)
      .patch(`/api/tasks/${created.body.data.id}`)
      .set('Cookie', alice.cookie)
      .set('X-CSRF-Token', alice.csrfToken)
      .send({ completed: true })
      .expect(200)
      .expect(({ body }) => expect(body.data.completed).toBe(true));

    await request(app)
      .delete(`/api/tasks/${created.body.data.id}`)
      .set('Cookie', alice.cookie)
      .set('X-CSRF-Token', alice.csrfToken)
      .expect(204);
  });
});
