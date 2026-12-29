import type { Task, TaskInput } from './types';

const request = async <T>(path: string, init?: RequestInit): Promise<T> => {
  let response: Response;
  try { response = await fetch(path, { ...init, headers: { 'Content-Type': 'application/json', ...init?.headers } }); }
  catch { throw new Error('Could not connect to TaskFlow. Check that the API is running and try again.'); }
  if (!response.ok) {
    const payload = await response.json().catch(() => null) as { error?: { message?: string; details?: { message: string }[] } } | null;
    const detail = payload?.error?.details?.[0]?.message;
    throw new Error(detail ?? payload?.error?.message ?? 'The request could not be completed. Try again.');
  }
  if (response.status === 204) return undefined as T;
  const payload = await response.json() as { data: T };
  return payload.data;
};

export const taskApi = {
  list: () => request<Task[]>('/api/tasks'),
  create: (input: TaskInput) => request<Task>('/api/tasks', { method: 'POST', body: JSON.stringify(input) }),
  update: (id: string, input: Partial<TaskInput> & { completed?: boolean }) => request<Task>(`/api/tasks/${id}`, { method: 'PATCH', body: JSON.stringify(input) }),
  remove: (id: string) => request<void>(`/api/tasks/${id}`, { method: 'DELETE' }),
};
