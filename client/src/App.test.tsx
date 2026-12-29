import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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

const namelessUser: AuthSession = {
  user: {
    id: 'user-b',
    email: 'private.person@example.com',
    name: '',
    createdAt: '2025-01-01T00:00:00.000Z',
  },
  csrfToken: 'csrf-token-456',
};

const tasks: Task[] = [
  {
    id: '1',
    title: 'Review the proposal',
    description: 'Notes for the client call',
    priority: 'high',
    completed: false,
    createdAt: '2025-01-02T00:00:00.000Z',
    updatedAt: '2025-01-02T00:00:00.000Z',
  },
  {
    id: '2',
    title: 'Water the plants',
    description: '',
    priority: 'low',
    completed: true,
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-01T00:00:00.000Z',
  },
  {
    id: '3',
    title: 'Prepare sprint notes',
    description: 'Summarize open questions',
    priority: 'medium',
    completed: false,
    createdAt: '2025-01-03T00:00:00.000Z',
    updatedAt: '2025-01-03T00:00:00.000Z',
  },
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

  it('shows the split-screen auth view when unauthenticated and registers a new account', async () => {
    vi.mocked(authApi.me).mockRejectedValue(new ApiError('Authentication required', 401));
    vi.mocked(authApi.register).mockResolvedValue(alice);

    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeInTheDocument();
    expect(screen.getByText('Focus on what matters next.')).toBeInTheDocument();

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

  it('greets a user without a name cleanly without blank punctuation or email', async () => {
    vi.mocked(authApi.me).mockResolvedValue(namelessUser);
    render(<App />);
    await screen.findByText('Review the proposal');

    const greeting = within(screen.getByRole('region', { name: 'Greeting' })).getByRole('heading', { level: 1 });
    expect(greeting.textContent).toMatch(/^Good (morning|afternoon|evening)$/);
    expect(greeting.textContent).not.toContain(',');
    expect(greeting.textContent).not.toContain('private.person@example.com');
  });

  it('shows summary counts, priority chart breakdown, and keeps sidebar and toolbar filters in sync', async () => {
    render(<App />);
    expect(await screen.findByText('Review the proposal')).toBeInTheDocument();
    expect(screen.getByText('Water the plants')).toBeInTheDocument();

    // Summary cards reflect real task counts
    const summary = screen.getByRole('region', { name: 'Task summary' });
    expect(within(summary).getByText('Total tasks')).toBeInTheDocument();
    expect(within(summary).getByText('3')).toBeInTheDocument();
    expect(within(summary).getByText('Pending')).toBeInTheDocument();
    expect(within(summary).getByText('2')).toBeInTheDocument();
    expect(within(summary).getByText('Completed')).toBeInTheDocument();
    expect(within(summary).getByText('High priority')).toBeInTheDocument();

    // Priority chart renders real breakdown
    const chart = screen.getByRole('region', { name: 'Tasks by priority' });
    expect(within(chart).getByLabelText('Tasks by priority: High priority: 1, Medium priority: 1, Low priority: 1')).toBeInTheDocument();

    // Sidebar filter ("High priority") sets shared state to Pending + High
    const sidebarNav = screen.getByRole('navigation', { name: 'Task views' });
    fireEvent.click(within(sidebarNav).getByRole('button', { name: /High priority/ }));

    expect(screen.getByText('Review the proposal')).toBeInTheDocument();
    expect(screen.queryByText('Water the plants')).not.toBeInTheDocument();
    expect(screen.queryByText('Prepare sprint notes')).not.toBeInTheDocument();

    // Toolbar controls reflect the exact same shared state ("Pending" + "high")
    const statusGroup = screen.getByRole('group', { name: 'Filter by status' });
    expect(within(statusGroup).getByRole('button', { name: 'Pending' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByLabelText('Filter by priority')).toHaveValue('high');

    // Updating toolbar updates sidebar active state too
    fireEvent.change(screen.getByLabelText('Filter by priority'), { target: { value: 'low' } });
    expect(screen.getByText('Nothing matches those filters')).toBeInTheDocument();
    expect(within(sidebarNav).getByRole('button', { name: /High priority/ })).toHaveAttribute('aria-pressed', 'false');
  });

  it('opens the create dialog and adds a task after the API responds', async () => {
    const created: Task = {
      ...tasks[0]!,
      id: '4',
      title: 'Send the update',
      priority: 'medium',
      completed: false,
    };
    vi.mocked(taskApi.create).mockResolvedValue(created);
    render(<App />);
    await screen.findByText('Review the proposal');
    fireEvent.click(screen.getByRole('button', { name: 'New task' }));
    fireEvent.change(screen.getByLabelText(/What needs doing/), { target: { value: 'Send the update' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create task' }));
    await waitFor(() => expect(screen.getByText('Send the update')).toBeInTheDocument());
    expect(taskApi.create).toHaveBeenCalledWith({
      title: 'Send the update',
      description: '',
      priority: 'medium',
    });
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
