import type { Pool, QueryResultRow } from 'pg';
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
} from './auth.types.js';

interface UserRow extends QueryResultRow {
  id: string;
  email: string;
  name: string;
  password_hash: string;
  created_at: Date;
  updated_at: Date;
}

interface PublicUserRow extends QueryResultRow {
  id: string;
  email: string;
  name: string;
  created_at: Date;
}

interface SessionRow extends QueryResultRow {
  id: string;
  token_hash: string;
  user_id: string;
  csrf_token: string;
  expires_at: Date;
  created_at: Date;
  last_seen_at: Date;
}

interface SessionUserRow extends SessionRow {
  user_email: string;
  user_name: string;
  user_created_at: Date;
}

interface RateLimitRow extends QueryResultRow {
  attempt_count: number;
  window_started_at: Date;
  locked_until: Date | null;
}

const toUserRecord = (row: UserRow): UserRecord => ({
  id: row.id,
  email: row.email,
  name: row.name,
  passwordHash: row.password_hash,
  createdAt: row.created_at.toISOString(),
  updatedAt: row.updated_at.toISOString(),
});

const toPublicUserRow = (row: PublicUserRow): PublicUser => ({
  id: row.id,
  email: row.email,
  name: row.name,
  createdAt: row.created_at.toISOString(),
});

const toSessionRecord = (row: SessionRow): SessionRecord => ({
  id: row.id,
  tokenHash: row.token_hash.trim(),
  userId: row.user_id,
  csrfToken: row.csrf_token.trim(),
  expiresAt: row.expires_at.toISOString(),
  createdAt: row.created_at.toISOString(),
  lastSeenAt: row.last_seen_at.toISOString(),
});

const isUniqueViolation = (error: unknown): boolean =>
  typeof error === 'object' && error !== null && 'code' in error && error.code === '23505';

export class DuplicateEmailError extends Error {
  constructor() {
    super('An account with this email already exists');
    this.name = 'DuplicateEmailError';
  }
}

export class PostgresUserRepository implements UserRepository {
  constructor(private readonly pool: Pool) {}

  async findByEmail(email: string): Promise<UserRecord | undefined> {
    const { rows } = await this.pool.query<UserRow>(
      'SELECT id, email, name, password_hash, created_at, updated_at FROM users WHERE LOWER(email) = LOWER($1)',
      [email],
    );
    return rows[0] ? toUserRecord(rows[0]) : undefined;
  }

  async findById(id: string): Promise<PublicUser | undefined> {
    const { rows } = await this.pool.query<PublicUserRow>(
      'SELECT id, email, name, created_at FROM users WHERE id = $1',
      [id],
    );
    return rows[0] ? toPublicUserRow(rows[0]) : undefined;
  }

  async create(input: CreateUserInput): Promise<PublicUser> {
    try {
      const { rows } = await this.pool.query<PublicUserRow>(
        'INSERT INTO users (email, name, password_hash) VALUES ($1, $2, $3) RETURNING id, email, name, created_at',
        [input.email.toLowerCase(), input.name, input.passwordHash],
      );
      return toPublicUserRow(rows[0]!);
    } catch (error) {
      if (isUniqueViolation(error)) throw new DuplicateEmailError();
      throw error;
    }
  }
}

export class PostgresSessionRepository implements SessionRepository {
  constructor(private readonly pool: Pool) {}

  async create(input: CreateSessionInput): Promise<SessionRecord> {
    const { rows } = await this.pool.query<SessionRow>(
      `INSERT INTO sessions (token_hash, user_id, csrf_token, expires_at)
       VALUES ($1, $2, $3, $4)
       RETURNING id, token_hash, user_id, csrf_token, expires_at, created_at, last_seen_at`,
      [input.tokenHash, input.userId, input.csrfToken, input.expiresAt],
    );
    return toSessionRecord(rows[0]!);
  }

  async findActiveByTokenHash(tokenHash: string, now: Date): Promise<SessionWithUser | undefined> {
    const { rows } = await this.pool.query<SessionUserRow>(
      `SELECT
         s.id, s.token_hash, s.user_id, s.csrf_token, s.expires_at, s.created_at, s.last_seen_at,
         u.email AS user_email, u.name AS user_name, u.created_at AS user_created_at
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = $1 AND s.expires_at > $2`,
      [tokenHash, now],
    );
    const row = rows[0];
    if (!row) return undefined;
    return {
      session: toSessionRecord(row),
      user: {
        id: row.user_id,
        email: row.user_email,
        name: row.user_name,
        createdAt: row.user_created_at.toISOString(),
      },
    };
  }

  async touch(id: string, now: Date): Promise<void> {
    await this.pool.query('UPDATE sessions SET last_seen_at = $2 WHERE id = $1', [id, now]);
  }

  async deleteByTokenHash(tokenHash: string): Promise<void> {
    await this.pool.query('DELETE FROM sessions WHERE token_hash = $1', [tokenHash]);
  }

  async deleteExpired(now: Date): Promise<number> {
    const result = await this.pool.query('DELETE FROM sessions WHERE expires_at <= $1', [now]);
    return result.rowCount ?? 0;
  }
}

export class PostgresRateLimitRepository implements RateLimitRepository {
  constructor(private readonly pool: Pool) {}

  async check(bucketKey: string, now: Date): Promise<RateLimitDecision> {
    const { rows } = await this.pool.query<RateLimitRow>(
      'SELECT attempt_count, window_started_at, locked_until FROM auth_rate_limits WHERE bucket_key = $1',
      [bucketKey],
    );
    const row = rows[0];
    if (!row?.locked_until || row.locked_until <= now) {
      return { allowed: true, retryAfterSeconds: 0 };
    }
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((row.locked_until.getTime() - now.getTime()) / 1000)),
    };
  }

  async consume(bucketKey: string, rule: RateLimitRule, now: Date): Promise<RateLimitDecision> {
    const windowCutoff = new Date(now.getTime() - rule.windowMs);
    const lockedUntil = new Date(now.getTime() + rule.lockoutMs);
    const { rows } = await this.pool.query<RateLimitRow>(
      `INSERT INTO auth_rate_limits (bucket_key, attempt_count, window_started_at, locked_until)
       VALUES ($1, 1, $2, CASE WHEN 1 >= $3 THEN $4::timestamptz ELSE NULL END)
       ON CONFLICT (bucket_key) DO UPDATE SET
         attempt_count = CASE
           WHEN (auth_rate_limits.locked_until IS NOT NULL AND auth_rate_limits.locked_until <= $2)
             OR (auth_rate_limits.locked_until IS NULL AND auth_rate_limits.window_started_at <= $5) THEN 1
           ELSE auth_rate_limits.attempt_count + 1
         END,
         window_started_at = CASE
           WHEN (auth_rate_limits.locked_until IS NOT NULL AND auth_rate_limits.locked_until <= $2)
             OR (auth_rate_limits.locked_until IS NULL AND auth_rate_limits.window_started_at <= $5) THEN $2
           ELSE auth_rate_limits.window_started_at
         END,
         locked_until = CASE
           WHEN auth_rate_limits.locked_until IS NOT NULL AND auth_rate_limits.locked_until > $2 THEN auth_rate_limits.locked_until
           WHEN (
             CASE
               WHEN (auth_rate_limits.locked_until IS NOT NULL AND auth_rate_limits.locked_until <= $2)
                 OR (auth_rate_limits.locked_until IS NULL AND auth_rate_limits.window_started_at <= $5) THEN 1
               ELSE auth_rate_limits.attempt_count + 1
             END
           ) >= $3 THEN $4::timestamptz
           ELSE NULL
         END
       RETURNING attempt_count, window_started_at, locked_until`,
      [bucketKey, now, rule.maxAttempts, lockedUntil, windowCutoff],
    );
    const row = rows[0]!;
    if (row.attempt_count > rule.maxAttempts && row.locked_until && row.locked_until > now) {
      return {
        allowed: false,
        retryAfterSeconds: Math.max(1, Math.ceil((row.locked_until.getTime() - now.getTime()) / 1000)),
      };
    }
    return { allowed: true, retryAfterSeconds: 0 };
  }

  async reset(bucketKey: string): Promise<void> {
    await this.pool.query('DELETE FROM auth_rate_limits WHERE bucket_key = $1', [bucketKey]);
  }

  async deleteStale(cutoff: Date): Promise<number> {
    const result = await this.pool.query(
      'DELETE FROM auth_rate_limits WHERE window_started_at <= $1 AND (locked_until IS NULL OR locked_until <= NOW())',
      [cutoff],
    );
    return result.rowCount ?? 0;
  }
}
