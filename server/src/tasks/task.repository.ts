import type { Pool, QueryResultRow } from 'pg';
import type { CreateTaskInput, Task, TaskFilters, TaskRepository, UpdateTaskInput } from './task.types.js';

interface TaskRow extends QueryResultRow { id: string; title: string; description: string; priority: Task['priority']; completed: boolean; created_at: Date; updated_at: Date }
const toTask = (row: TaskRow): Task => {
  const { created_at, updated_at, ...task } = row;
  return { ...task, createdAt: created_at.toISOString(), updatedAt: updated_at.toISOString() };
};

export class PostgresTaskRepository implements TaskRepository {
  constructor(private readonly pool: Pool) {}

  async list(filters: TaskFilters): Promise<Task[]> {
    const values: unknown[] = [];
    const clauses: string[] = [];
    if (filters.status) { values.push(filters.status === 'completed'); clauses.push(`completed = $${values.length}`); }
    if (filters.priority) { values.push(filters.priority); clauses.push(`priority = $${values.length}`); }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const { rows } = await this.pool.query<TaskRow>(`SELECT id, title, description, priority, completed, created_at, updated_at FROM tasks ${where} ORDER BY created_at DESC`, values);
    return rows.map(toTask);
  }

  async find(id: string): Promise<Task | undefined> {
    const { rows } = await this.pool.query<TaskRow>('SELECT id, title, description, priority, completed, created_at, updated_at FROM tasks WHERE id = $1', [id]);
    return rows[0] ? toTask(rows[0]) : undefined;
  }

  async create(input: CreateTaskInput): Promise<Task> {
    const { rows } = await this.pool.query<TaskRow>(
      'INSERT INTO tasks (title, description, priority) VALUES ($1, $2, $3) RETURNING id, title, description, priority, completed, created_at, updated_at',
      [input.title, input.description ?? '', input.priority ?? 'medium'],
    );
    return toTask(rows[0]!);
  }

  async update(id: string, input: UpdateTaskInput): Promise<Task | undefined> {
    const fields: string[] = [];
    const values: unknown[] = [];
    const columns = { title: 'title', description: 'description', priority: 'priority', completed: 'completed' } as const;
    for (const key of Object.keys(columns) as (keyof UpdateTaskInput)[]) {
      const value = input[key];
      if (value !== undefined) { values.push(value); fields.push(`${columns[key]} = $${values.length}`); }
    }
    values.push(id);
    const { rows } = await this.pool.query<TaskRow>(
      `UPDATE tasks SET ${fields.join(', ')}, updated_at = NOW() WHERE id = $${values.length} RETURNING id, title, description, priority, completed, created_at, updated_at`,
      values,
    );
    return rows[0] ? toTask(rows[0]) : undefined;
  }

  async remove(id: string): Promise<boolean> {
    const result = await this.pool.query('DELETE FROM tasks WHERE id = $1', [id]);
    return result.rowCount === 1;
  }
}
