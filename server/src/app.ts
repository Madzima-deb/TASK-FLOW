import cors from 'cors';
import express, { type ErrorRequestHandler } from 'express';
import { ZodError } from 'zod';
import { createOriginCheck, createSessionMiddleware } from './auth/auth.middleware.js';
import { createAuthRouter } from './auth/auth.routes.js';
import type {
  PasswordHasher,
  RateLimitRepository,
  RateLimitRule,
  SessionRepository,
  UserRepository,
} from './auth/auth.types.js';
import { createTaskRouter } from './tasks/task.routes.js';
import type { TaskRepository } from './tasks/task.types.js';

export interface AppDependencies {
  tasks: TaskRepository;
  users: UserRepository;
  sessions: SessionRepository;
  rateLimits: RateLimitRepository;
  passwordHasher: PasswordHasher;
  clientOrigin?: string;
  sessionTtlDays?: number;
  cookieSecure?: boolean;
  now?: () => Date;
  loginAccountRule?: RateLimitRule;
  loginIpRule?: RateLimitRule;
  registerIpRule?: RateLimitRule;
}

export const createApp = (deps: AppDependencies) => {
  const clientOrigin = deps.clientOrigin ?? 'http://localhost:5173';
  const cookieOptions = { secure: deps.cookieSecure ?? false };
  const sessionTtlDays = deps.sessionTtlDays ?? 7;
  const now = deps.now ?? (() => new Date());

  const app = express();
  app.disable('x-powered-by');
  app.use(
    cors({
      origin: clientOrigin,
      credentials: true,
      exposedHeaders: ['Retry-After'],
    }),
  );
  app.use(express.json({ limit: '32kb' }));
  app.use('/api', createOriginCheck([clientOrigin]));

  app.get('/api/health', (_req, res) => res.json({ data: { status: 'ok' } }));

  app.use(
    '/api/auth',
    createAuthRouter({
      users: deps.users,
      sessions: deps.sessions,
      rateLimits: deps.rateLimits,
      passwordHasher: deps.passwordHasher,
      cookieOptions,
      sessionTtlDays,
      now,
      loginAccountRule: deps.loginAccountRule,
      loginIpRule: deps.loginIpRule,
      registerIpRule: deps.registerIpRule,
    }),
  );

  const { requireAuth, requireCsrf } = createSessionMiddleware(deps.sessions, cookieOptions, now);
  app.use('/api/tasks', requireAuth, requireCsrf, createTaskRouter(deps.tasks));

  app.use((_req, res) => res.status(404).json({ error: { message: 'Route not found' } }));

  const errors: ErrorRequestHandler = (error, _req, res, _next) => {
    if (error instanceof ZodError) {
      res.status(400).json({
        error: {
          message: 'Request validation failed',
          details: error.issues.map(({ path, message }) => ({
            path: path.join('.'),
            message,
          })),
        },
      });
      return;
    }
    if (error instanceof SyntaxError && 'body' in error) {
      res.status(400).json({ error: { message: 'Invalid JSON body' } });
      return;
    }
    console.error('API request failed', error);
    res.status(500).json({ error: { message: 'Something went wrong. Please try again.' } });
  };
  app.use(errors);

  return app;
};
