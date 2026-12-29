import { Router, type NextFunction, type Request, type Response } from 'express';
import type { TaskRepository } from './task.types.js';
import { createTaskSchema, filtersSchema, taskIdSchema, updateTaskSchema } from './task.validation.js';

export const createTaskRouter = (repository: TaskRepository): Router => {
  const router = Router();

  router.get('/', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const filters = filtersSchema.parse(req.query);
      res.json({ data: await repository.list(req.auth!.user.id, filters) });
    } catch (error) {
      next(error);
    }
  });

  router.post('/', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const input = createTaskSchema.parse(req.body);
      res.status(201).json({ data: await repository.create(req.auth!.user.id, input) });
    } catch (error) {
      next(error);
    }
  });

  router.get('/:id', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const id = taskIdSchema.parse(req.params.id);
      const task = await repository.find(req.auth!.user.id, id);
      if (!task) {
        res.status(404).json({ error: { message: 'Task not found' } });
        return;
      }
      res.json({ data: task });
    } catch (error) {
      next(error);
    }
  });

  router.patch('/:id', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const id = taskIdSchema.parse(req.params.id);
      const input = updateTaskSchema.parse(req.body);
      const task = await repository.update(req.auth!.user.id, id, input);
      if (!task) {
        res.status(404).json({ error: { message: 'Task not found' } });
        return;
      }
      res.json({ data: task });
    } catch (error) {
      next(error);
    }
  });

  router.delete('/:id', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const id = taskIdSchema.parse(req.params.id);
      if (!(await repository.remove(req.auth!.user.id, id))) {
        res.status(404).json({ error: { message: 'Task not found' } });
        return;
      }
      res.status(204).end();
    } catch (error) {
      next(error);
    }
  });

  return router;
};
