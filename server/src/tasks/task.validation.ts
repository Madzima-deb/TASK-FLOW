import { z } from 'zod';

const priority = z.enum(['low', 'medium', 'high']);

export const createTaskSchema = z.object({
  title: z.string().trim().min(1, 'Title is required').max(160, 'Title must be 160 characters or fewer'),
  description: z.string().trim().max(2000, 'Description must be 2,000 characters or fewer').optional().default(''),
  priority: priority.optional().default('medium'),
}).strict();

export const updateTaskSchema = z.object({
  title: z.string().trim().min(1, 'Title is required').max(160, 'Title must be 160 characters or fewer').optional(),
  description: z.string().trim().max(2000, 'Description must be 2,000 characters or fewer').optional(),
  priority: priority.optional(),
  completed: z.boolean().optional(),
}).strict().refine((value) => Object.keys(value).length > 0, 'Provide at least one field to update');

export const filtersSchema = z.object({
  status: z.enum(['pending', 'completed']).optional(),
  priority: priority.optional(),
}).strict();

export const taskIdSchema = z.string().uuid('Task id must be a valid UUID');
