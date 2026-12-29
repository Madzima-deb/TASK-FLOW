export type Priority = 'low' | 'medium' | 'high';

export interface Task {
  id: string;
  title: string;
  description: string;
  priority: Priority;
  completed: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CreateTaskInput {
  title: string;
  description?: string;
  priority?: Priority;
}

export interface UpdateTaskInput {
  title?: string;
  description?: string;
  priority?: Priority;
  completed?: boolean;
}

export interface TaskFilters {
  status?: 'pending' | 'completed';
  priority?: Priority;
}

export interface TaskRepository {
  list(userId: string, filters: TaskFilters): Promise<Task[]>;
  find(userId: string, id: string): Promise<Task | undefined>;
  create(userId: string, input: CreateTaskInput): Promise<Task>;
  update(userId: string, id: string, input: UpdateTaskInput): Promise<Task | undefined>;
  remove(userId: string, id: string): Promise<boolean>;
}
