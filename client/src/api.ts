import type { AuthSession, LoginInput, RegisterInput, Task, TaskInput } from './types';

const UNSAFE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

let csrfToken: string | null = null;

export const setCsrfToken = (token: string | null): void => {
  csrfToken = token;
};

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = 'ApiError';
  }
}

const request = async <T>(path: string, init?: RequestInit): Promise<T> => {
  const method = (init?.method ?? 'GET').toUpperCase();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(init?.headers as Record<string, string> | undefined),
  };
  if (UNSAFE_METHODS.has(method) && csrfToken) {
    headers['X-CSRF-Token'] = csrfToken;
  }

  let response: Response;
  try {
    response = await fetch(path, {
      ...init,
      credentials: 'include',
      headers,
    });
  } catch {
    throw new ApiError('Could not connect to TaskFlow. Check that the API is running and try again.', 0);
  }

  if (!response.ok) {
    const payload = (await response.json().catch(() => null)) as {
      error?: { message?: string; details?: { message: string }[] };
    } | null;
    const detail = payload?.error?.details?.[0]?.message;
    throw new ApiError(
      detail ?? payload?.error?.message ?? 'The request could not be completed. Try again.',
      response.status,
    );
  }

  if (response.status === 204) return undefined as T;
  const payload = (await response.json()) as { data: T };
  return payload.data;
};

export const authApi = {
  me: async (): Promise<AuthSession> => {
    const session = await request<AuthSession>('/api/auth/me');
    setCsrfToken(session.csrfToken);
    return session;
  },
  login: async (input: LoginInput): Promise<AuthSession> => {
    const session = await request<AuthSession>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(input),
    });
    setCsrfToken(session.csrfToken);
    return session;
  },
  register: async (input: RegisterInput): Promise<AuthSession> => {
    const session = await request<AuthSession>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(input),
    });
    setCsrfToken(session.csrfToken);
    return session;
  },
  logout: async (): Promise<void> => {
    try {
      await request<void>('/api/auth/logout', { method: 'POST' });
      setCsrfToken(null);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setCsrfToken(null);
      }
      throw error;
    }
  },
};

export const taskApi = {
  list: () => request<Task[]>('/api/tasks'),
  create: (input: TaskInput) => request<Task>('/api/tasks', { method: 'POST', body: JSON.stringify(input) }),
  update: (id: string, input: Partial<TaskInput> & { completed?: boolean }) =>
    request<Task>(`/api/tasks/${id}`, { method: 'PATCH', body: JSON.stringify(input) }),
  remove: (id: string) => request<void>(`/api/tasks/${id}`, { method: 'DELETE' }),
};
