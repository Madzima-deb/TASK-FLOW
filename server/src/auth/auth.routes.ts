import { Router, type Request, type Response, type NextFunction } from 'express';
import {
  generateCsrfToken,
  generateOpaqueToken,
  hashSessionToken,
} from './auth.crypto.js';
import {
  clearSessionCookie,
  createSessionMiddleware,
  setSessionCookie,
  type CookieOptions,
} from './auth.middleware.js';
import { DuplicateEmailError } from './auth.repository.js';
import type {
  PasswordHasher,
  RateLimitRepository,
  RateLimitRule,
  SessionRepository,
  UserRepository,
} from './auth.types.js';
import { loginSchema, registerSchema } from './auth.validation.js';

export const DEFAULT_LOGIN_ACCOUNT_RULE: RateLimitRule = {
  maxAttempts: 5,
  windowMs: 15 * 60 * 1000,
  lockoutMs: 15 * 60 * 1000,
};

export const DEFAULT_LOGIN_IP_RULE: RateLimitRule = {
  maxAttempts: 20,
  windowMs: 15 * 60 * 1000,
  lockoutMs: 15 * 60 * 1000,
};

export const DEFAULT_REGISTER_IP_RULE: RateLimitRule = {
  maxAttempts: 5,
  windowMs: 15 * 60 * 1000,
  lockoutMs: 15 * 60 * 1000,
};

export interface AuthRouterDeps {
  users: UserRepository;
  sessions: SessionRepository;
  rateLimits: RateLimitRepository;
  passwordHasher: PasswordHasher;
  cookieOptions: CookieOptions;
  sessionTtlDays: number;
  now?: () => Date;
  loginAccountRule?: RateLimitRule;
  loginIpRule?: RateLimitRule;
  registerIpRule?: RateLimitRule;
}

const getClientIp = (req: Request): string => req.ip || req.socket.remoteAddress || 'unknown';

const sendTooManyRequests = (res: Response, retryAfterSeconds: number, message: string): void => {
  res.setHeader('Retry-After', String(retryAfterSeconds));
  res.status(429).json({ error: { message } });
};

export const createAuthRouter = (deps: AuthRouterDeps): Router => {
  const router = Router();
  const now = deps.now ?? (() => new Date());
  const loginAccountRule = deps.loginAccountRule ?? DEFAULT_LOGIN_ACCOUNT_RULE;
  const loginIpRule = deps.loginIpRule ?? DEFAULT_LOGIN_IP_RULE;
  const registerIpRule = deps.registerIpRule ?? DEFAULT_REGISTER_IP_RULE;
  const { loadSession, requireAuth, requireCsrf } = createSessionMiddleware(
    deps.sessions,
    deps.cookieOptions,
    now,
  );

  const issueSession = async (res: Response, userId: string, current: Date): Promise<string> => {
    const rawToken = generateOpaqueToken();
    const tokenHash = hashSessionToken(rawToken);
    const csrfToken = generateCsrfToken();
    const expiresAt = new Date(current.getTime() + deps.sessionTtlDays * 24 * 60 * 60 * 1000);
    await deps.sessions.create({ tokenHash, userId, csrfToken, expiresAt });
    setSessionCookie(res, rawToken, expiresAt, deps.cookieOptions);
    return csrfToken;
  };

  router.post('/register', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const current = now();
      const ip = getClientIp(req);
      const rateLimitKey = `register:ip:${ip}`;
      const limitCheck = await deps.rateLimits.check(rateLimitKey, current);
      if (!limitCheck.allowed) {
        sendTooManyRequests(
          res,
          limitCheck.retryAfterSeconds,
          'Too many registration attempts. Please try again later.',
        );
        return;
      }

      const consumed = await deps.rateLimits.consume(rateLimitKey, registerIpRule, current);
      if (!consumed.allowed) {
        sendTooManyRequests(
          res,
          consumed.retryAfterSeconds,
          'Too many registration attempts. Please try again later.',
        );
        return;
      }

      const input = registerSchema.parse(req.body);
      const existing = await deps.users.findByEmail(input.email);
      if (existing) {
        res.status(409).json({ error: { message: 'An account with this email already exists' } });
        return;
      }

      const passwordHash = await deps.passwordHasher.hash(input.password);
      const user = await deps.users.create({
        email: input.email,
        name: input.name,
        passwordHash,
      });

      const csrfToken = await issueSession(res, user.id, current);
      res.status(201).json({ data: { user, csrfToken } });
    } catch (error) {
      if (error instanceof DuplicateEmailError) {
        res.status(409).json({ error: { message: error.message } });
        return;
      }
      next(error);
    }
  });

  router.post('/login', loadSession, async (req: Request, res: Response, next: NextFunction) => {
    try {
      const input = loginSchema.parse(req.body);
      const current = now();
      const ip = getClientIp(req);
      const accountKey = `login:acct:${input.email}|${ip}`;
      const ipKey = `login:ip:${ip}`;

      const [accountCheck, ipCheck] = await Promise.all([
        deps.rateLimits.check(accountKey, current),
        deps.rateLimits.check(ipKey, current),
      ]);
      if (!accountCheck.allowed || !ipCheck.allowed) {
        const retryAfter = Math.max(accountCheck.retryAfterSeconds, ipCheck.retryAfterSeconds);
        sendTooManyRequests(
          res,
          retryAfter,
          'Too many failed login attempts. Please try again later.',
        );
        return;
      }

      const user = await deps.users.findByEmail(input.email);
      const valid = user
        ? await deps.passwordHasher.verify(user.passwordHash, input.password)
        : await deps.passwordHasher.verify(deps.passwordHasher.dummyHash, input.password).then(() => false);

      if (!user || !valid) {
        const [accountFailure, ipFailure] = await Promise.all([
          deps.rateLimits.consume(accountKey, loginAccountRule, current),
          deps.rateLimits.consume(ipKey, loginIpRule, current),
        ]);
        if (!accountFailure.allowed || !ipFailure.allowed) {
          const retryAfter = Math.max(accountFailure.retryAfterSeconds, ipFailure.retryAfterSeconds);
          sendTooManyRequests(
            res,
            retryAfter,
            'Too many failed login attempts. Please try again later.',
          );
          return;
        }
        res.status(401).json({ error: { message: 'Invalid email or password' } });
        return;
      }

      await deps.rateLimits.reset(accountKey);

      if (req.auth) {
        await deps.sessions.deleteByTokenHash(req.auth.tokenHash);
      }

      const csrfToken = await issueSession(res, user.id, current);
      res.status(200).json({
        data: {
          user: {
            id: user.id,
            email: user.email,
            name: user.name,
            createdAt: user.createdAt,
          },
          csrfToken,
        },
      });
    } catch (error) {
      next(error);
    }
  });

  router.post('/logout', loadSession, async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!req.auth) {
        clearSessionCookie(res, deps.cookieOptions);
        res.status(204).end();
        return;
      }
      requireCsrf(req, res, async (csrfError?: unknown) => {
        if (csrfError) {
          next(csrfError);
          return;
        }
        try {
          await deps.sessions.deleteByTokenHash(req.auth!.tokenHash);
          clearSessionCookie(res, deps.cookieOptions);
          res.status(204).end();
        } catch (error) {
          next(error);
        }
      });
    } catch (error) {
      next(error);
    }
  });

  router.get('/me', requireAuth, (req: Request, res: Response) => {
    res.json({
      data: {
        user: req.auth!.user,
        csrfToken: req.auth!.session.csrfToken,
      },
    });
  });

  return router;
};
