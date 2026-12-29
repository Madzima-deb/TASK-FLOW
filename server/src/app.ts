import cors from 'cors';
import express, { type ErrorRequestHandler } from 'express';
import { ZodError } from 'zod';
import type { TaskRepository } from './tasks/task.types.js';
import { createTaskRouter } from './tasks/task.routes.js';

export const createApp = (repository: TaskRepository, clientOrigin = 'http://localhost:5173') => {
  const app = express();
  app.disable('x-powered-by');
  app.use(cors({ origin: clientOrigin }));
  app.use(express.json({ limit: '32kb' }));
  app.get('/api/health', (_req, res) => res.json({ data: { status: 'ok' } }));
  app.use('/api/tasks', createTaskRouter(repository));
  app.use((_req, res) => res.status(404).json({ error: { message: 'Route not found' } }));
  const errors: ErrorRequestHandler = (error, _req, res, _next) => {
    if (error instanceof ZodError) {
      res.status(400).json({ error: { message: 'Request validation failed', details: error.issues.map(({ path, message }) => ({ path: path.join('.'), message })) } });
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
