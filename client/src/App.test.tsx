import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import App from './App';
import type { Task } from './types';

const tasks: Task[] = [
  { id: '1', title: 'Review the proposal', description: 'Notes for the client call', priority: 'high', completed: false, createdAt: '2025-01-02T00:00:00.000Z', updatedAt: '2025-01-02T00:00:00.000Z' },
  { id: '2', title: 'Water the plants', description: '', priority: 'low', completed: true, createdAt: '2025-01-01T00:00:00.000Z', updatedAt: '2025-01-01T00:00:00.000Z' },
];

vi.mock('./api', () => ({ taskApi: { list: vi.fn(), create: vi.fn(), update: vi.fn(), remove: vi.fn() } }));
import { taskApi } from './api';

describe('TaskFlow dashboard', () => {
  beforeEach(() => { vi.mocked(taskApi.list).mockResolvedValue([...tasks]); });
  afterEach(() => { cleanup(); vi.clearAllMocks(); });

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
    fireEvent.click(screen.getByRole('button', { name: 'New task' }));
    fireEvent.change(screen.getByLabelText(/What needs doing/), { target: { value: 'Send the update' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create task' }));
    await waitFor(() => expect(screen.getByText('Send the update')).toBeInTheDocument());
    expect(taskApi.create).toHaveBeenCalledWith({ title: 'Send the update', description: '', priority: 'medium' });
    expect(screen.getByRole('status')).toHaveTextContent('A new task is on your list.');
  });
});
