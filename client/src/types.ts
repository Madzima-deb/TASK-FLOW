export type Priority = 'low' | 'medium' | 'high';
export type StatusFilter = 'all' | 'pending' | 'completed';
export type PriorityFilter = 'all' | Priority;

export interface Task {
  id: string;
  title: string;
  description: string;
  priority: Priority;
  completed: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface TaskInput {
  title: string;
  description: string;
  priority: Priority;
}
