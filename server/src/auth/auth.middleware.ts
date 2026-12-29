import type { RequestHandler, Response } from 'express';
import {
  CSRF_HEADER_NAME,
  SESSION_COOKIE_NAME,
  hashSessionToken,
  parseCookies,
  safeEqualString,
} from './auth.crypto.js';
import type { SessionRepository } from './auth.types.js';

const UNSAFE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export interface CookieOptions {
  secure: boolean;
}

export const setSessionCookie = (
  res: Response,
  rawToken: string,
  expiresAt: Date,
  options: CookieOptions,
): void => {
  res.cookie(SESSION_COOKIE_NAME, rawToken, {
    httpOnly: true,
    sameSite: 'lax',
    secure: options.secure,
    path: '/',
    expires: expiresAt,
  });
};

export const clearSessionCookie = (res: Response, options: CookieOptions): void => {
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    secure: options.secure,
    path: '/',
  });
};

export const createOriginCheck = (allowedOrigins: string[]): RequestHandler => {
  const allowed = new Set(allowedOrigins.map((origin) => origin.replace(/\/+$/, '')));
  return (req, res, next) => {
    if (!UNSAFE_METHODS.has(req.method)) {
      next();
      return;
    }
    const origin = req.get('origin');
    if (origin && !allowed.has(origin.replace(/\/+$/, ''))) {
      res.status(403).json({ error: { message: 'Request origin is not allowed' } });
      return;
    }
    next();
  };
};

export const createSessionMiddleware = (
  sessions: SessionRepository,
  cookieOptions: CookieOptions,
  now: () => Date = () => new Date(),
) => {
  const loadSession: RequestHandler = async (req, res, next) => {
    try {
      const rawToken = parseCookies(req.headers.cookie)[SESSION_COOKIE_NAME];
      if (!rawToken) {
        next();
        return;
      }
      const tokenHash = hashSessionToken(rawToken);
      const current = now();
      const found = await sessions.findActiveByTokenHash(tokenHash, current);
      if (!found) {
        clearSessionCookie(res, cookieOptions);
        next();
        return;
      }
      req.auth = { user: found.user, session: found.session, tokenHash };
      void sessions.touch(found.session.id, current).catch(() => {});
      next();
    } catch (error) {
      next(error);
    }
  };

  const requireAuth: RequestHandler = async (req, res, next) => {
    await loadSession(req, res, (error?: unknown) => {
      if (error) {
        next(error);
        return;
      }
      if (!req.auth) {
        res.status(401).json({ error: { message: 'Authentication required' } });
        return;
      }
      next();
    });
  };

  const requireCsrf: RequestHandler = (req, res, next) => {
    if (!UNSAFE_METHODS.has(req.method)) {
      next();
      return;
    }
    const expected = req.auth?.session.csrfToken;
    const provided = req.get(CSRF_HEADER_NAME);
    if (!expected || !provided || !safeEqualString(provided, expected)) {
      res.status(403).json({ error: { message: 'Invalid CSRF token' } });
      return;
    }
    next();
  };

  return { loadSession, requireAuth, requireCsrf };
};
