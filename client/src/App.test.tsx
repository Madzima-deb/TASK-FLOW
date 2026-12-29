import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import App from './App';
import type { AuthSession, Task } from './types';

const alice: AuthSession = {
  user: {
    id: 'user-a',
    email: 'alice@example.com',
    name: 'Alice',
    createdAt: '2025-01-01T00:00:00.000Z',
  },
  csrfToken: 'csrf-token-123',
};

const tasks: Task[] = [
  { id: '1', title: 'Review the proposal', description: 'Notes for the client call', priority: 'high', completed: false, createdAt: '2025-01-02T00:00:00.000Z', updatedAt: '2025-01-02T00:00:00.000Z' },
  { id: '2', title: 'Water the plants', description: '', priority: 'low', completed: true, createdAt: '2025-01-01T00:00:00.000Z', updatedAt: '2025-01-01T00:00:00.000Z' },
];

vi.mock('./api', () => {
  class MockApiError extends Error {
    constructor(message: string, readonly status: number) {
      super(message);
    }
  }
  return {
    ApiError: MockApiError,
    authApi: { me: vi.fn(), login: vi.fn(), register: vi.fn(), logout: vi.fn() },
    taskApi: { list: vi.fn(), create: vi.fn(), update: vi.fn(), remove: vi.fn() },
  };
});

import { ApiError, authApi, taskApi } from './api';

describe('TaskFlow dashboard', () => {
  beforeEach(() => {
    vi.mocked(authApi.me).mockResolvedValue(alice);
    vi.mocked(taskApi.list).mockResolvedValue([...tasks]);
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('shows the sign-in screen when unauthenticated and registers a new account', async () => {
    vi.mocked(authApi.me).mockRejectedValue(new ApiError('Authentication required', 401));
    vi.mocked(authApi.register).mockResolvedValue(alice);

    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Create account' }));
    fireEvent.change(screen.getByLabelText(/Name/), { target: { value: 'Alice' } });
    fireEvent.change(screen.getByLabelText(/Email/), { target: { value: 'alice@example.com' } });
    fireEvent.change(screen.getByLabelText(/Password/), { target: { value: 'password123' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));

    expect(await screen.findByText('Review the proposal')).toBeInTheDocument();
    expect(authApi.register).toHaveBeenCalledWith({
      name: 'Alice',
      email: 'alice@example.com',
      password: 'password123',
    });
  });

  it('shows task statistics and filters the task list by status and priority', async () => {
    render(<App />);
    expect(await screen.findByText('Review the proposal')).toBeInTheDocument();
    expect(screen.getByText('Water the plants')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'To do' }));
    expect(screen.getByText('Review the proposal')).toBeInTheDocument();
    expect(screen.queryByText('Water the plants')).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Filter by priority'), { target: { value: 'low' } });
    expect(screen.getByText('Nothing matches those filters')).toBeInTheDocument();
  });

  it('opens the create dialog and adds a task after the API responds', async () => {
    const created: Task = { ...tasks[0]!, id: '3', title: 'Send the update', priority: 'medium', completed: false };
    vi.mocked(taskApi.create).mockResolvedValue(created);
    render(<App />);
    await screen.findByText('Review the proposal');
    fireEvent.click(screen.getAllByRole('button', { name: 'New task' })[0]!);
    fireEvent.change(screen.getByLabelText(/What needs doing/), { target: { value: 'Send the update' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create task' }));
    await waitFor(() => expect(screen.getByText('Send the update')).toBeInTheDocument());
    expect(taskApi.create).toHaveBeenCalledWith({ title: 'Send the update', description: '', priority: 'medium' });
    expect(screen.getByRole('status')).toHaveTextContent('A new task is on your list.');
  });

  it('signs the user out and returns to the sign-in screen', async () => {
    vi.mocked(authApi.logout).mockResolvedValue(undefined);
    render(<App />);
    await screen.findByText('Review the proposal');
    fireEvent.click(screen.getAllByRole('button', { name: 'Sign out' })[0]!);
    expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeInTheDocument();
    expect(authApi.logout).toHaveBeenCalledTimes(1);
  });
});
