export interface UserRecord {
  id: string;
  email: string;
  name: string;
  passwordHash: string;
  createdAt: string;
  updatedAt: string;
}

export interface PublicUser {
  id: string;
  email: string;
  name: string;
  createdAt: string;
}

export interface CreateUserInput {
  email: string;
  name: string;
  passwordHash: string;
}

export interface SessionRecord {
  id: string;
  tokenHash: string;
  userId: string;
  csrfToken: string;
  expiresAt: string;
  createdAt: string;
  lastSeenAt: string;
}

export interface SessionWithUser {
  session: SessionRecord;
  user: PublicUser;
}

export interface CreateSessionInput {
  tokenHash: string;
  userId: string;
  csrfToken: string;
  expiresAt: Date;
}

export interface RateLimitDecision {
  allowed: boolean;
  retryAfterSeconds: number;
}

export interface RateLimitRule {
  maxAttempts: number;
  windowMs: number;
  lockoutMs: number;
}

export interface UserRepository {
  findByEmail(email: string): Promise<UserRecord | undefined>;
  findById(id: string): Promise<PublicUser | undefined>;
  create(input: CreateUserInput): Promise<PublicUser>;
}

export interface SessionRepository {
  create(input: CreateSessionInput): Promise<SessionRecord>;
  findActiveByTokenHash(tokenHash: string, now: Date): Promise<SessionWithUser | undefined>;
  touch(id: string, now: Date): Promise<void>;
  deleteByTokenHash(tokenHash: string): Promise<void>;
  deleteExpired(now: Date): Promise<number>;
}

export interface RateLimitRepository {
  check(bucketKey: string, now: Date): Promise<RateLimitDecision>;
  consume(bucketKey: string, rule: RateLimitRule, now: Date): Promise<RateLimitDecision>;
  reset(bucketKey: string): Promise<void>;
  deleteStale(cutoff: Date): Promise<number>;
}

export interface PasswordHasher {
  hash(password: string): Promise<string>;
  verify(hash: string, password: string): Promise<boolean>;
  readonly dummyHash: string;
}

export const toPublicUser = (user: UserRecord): PublicUser => ({
  id: user.id,
  email: user.email,
  name: user.name,
  createdAt: user.createdAt,
});

declare global {
  namespace Express {
    interface Request {
      auth?: {
        user: PublicUser;
        session: SessionRecord;
        tokenHash: string;
      };
    }
  }
}
