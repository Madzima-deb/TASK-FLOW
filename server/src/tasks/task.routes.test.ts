import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../app.js';
import type { CreateTaskInput, Task, TaskFilters, TaskRepository, UpdateTaskInput } from './task.types.js';

const id = '7dc72c8d-28f6-43dd-9843-3a2ef09a51c7';
const sample: Task = { id, title: 'Plan week', description: '', priority: 'medium', completed: false, createdAt: '2025-01-01T00:00:00.000Z', updatedAt: '2025-01-01T00:00:00.000Z' };

class MemoryRepository implements TaskRepository {
  tasks = [sample];
  lastFilters: TaskFilters | undefined;
  async list(filters: TaskFilters) { this.lastFilters = filters; return this.tasks.filter((task) => (!filters.status || task.completed === (filters.status === 'completed')) && (!filters.priority || task.priority === filters.priority)); }
  async find(taskId: string) { return this.tasks.find((task) => task.id === taskId); }
  async create(input: CreateTaskInput) { const task = { ...sample, ...input, description: input.description ?? '', priority: input.priority ?? 'medium', id: '22d39889-6328-4298-81b7-080481d1a6e2' }; this.tasks.push(task); return task; }
  async update(taskId: string, input: UpdateTaskInput) { const index = this.tasks.findIndex((task) => task.id === taskId); if (index < 0) return undefined; this.tasks[index] = { ...this.tasks[index]!, ...input }; return this.tasks[index]; }
  async remove(taskId: string) { const length = this.tasks.length; this.tasks = this.tasks.filter((task) => task.id !== taskId); return this.tasks.length < length; }
}

describe('TaskFlow task API', () => {
  it('lists tasks and applies validated filters', async () => {
    const repository = new MemoryRepository();
    const response = await request(createApp(repository)).get('/api/tasks?status=pending&priority=medium').expect(200);
    expect(response.body.data).toHaveLength(1);
    expect(repository.lastFilters).toEqual({ status: 'pending', priority: 'medium' });
  });

  it('rejects invalid input and unexpected fields', async () => {
    const app = createApp(new MemoryRepository());
    await request(app).post('/api/tasks').send({ title: '   ' }).expect(400);
    await request(app).post('/api/tasks').send({ title: 'Valid title', unexpected: true }).expect(400);
    await request(app).patch(`/api/tasks/${id}`).send({}).expect(400);
  });

  it('creates, updates completion, and deletes a task', async () => {
    const app = createApp(new MemoryRepository());
    const created = await request(app).post('/api/tasks').send({ title: 'Write summary', description: 'One paragraph', priority: 'high' }).expect(201);
    expect(created.body.data).toMatchObject({ title: 'Write summary', priority: 'high', completed: false });
    await request(app).patch(`/api/tasks/${created.body.data.id}`).send({ completed: true }).expect(200).expect(({ body }) => expect(body.data.completed).toBe(true));
    await request(app).delete(`/api/tasks/${created.body.data.id}`).expect(204);
  });

  it('returns 404 for malformed or unknown task ids', async () => {
    const app = createApp(new MemoryRepository());
    await request(app).get('/api/tasks/not-a-uuid').expect(400);
    await request(app).get('/api/tasks/c234db0c-7ab1-49d5-815e-15a6903803a1').expect(404);
  });
});
