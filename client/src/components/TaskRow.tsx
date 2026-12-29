import { Check, Circle, Pencil, Trash2 } from 'lucide-react';
import type { Task } from '../types';

interface Props { task: Task; onToggle: (task: Task) => void; onEdit: (task: Task) => void; onDelete: (task: Task) => void }

const formatDate = (date: string) => new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric' }).format(new Date(date));

export function TaskRow({ task, onToggle, onEdit, onDelete }: Props) {
  return <article className={`task-row${task.completed ? ' is-complete' : ''}`}>
    <button aria-label={task.completed ? `Mark ${task.title} pending` : `Mark ${task.title} complete`} className={`complete-toggle${task.completed ? ' checked' : ''}`} onClick={() => onToggle(task)} type="button">{task.completed ? <Check size={14} strokeWidth={2.7} /> : <Circle size={20} strokeWidth={1.5} />}</button>
    <div className="task-copy"><h3>{task.title}</h3>{task.description && <p>{task.description}</p>}<span className="mobile-date">{formatDate(task.createdAt)}</span></div>
    <span className={`priority-pill ${task.priority}`}><span className="priority-dot" />{task.priority}<span className="priority-word"> priority</span></span>
    <time className="task-date" dateTime={task.createdAt}>{formatDate(task.createdAt)}</time>
    <div className="task-actions"><button aria-label={`Edit ${task.title}`} className="icon-button small" onClick={() => onEdit(task)} type="button"><Pencil size={16} /></button><button aria-label={`Delete ${task.title}`} className="icon-button small delete-action" onClick={() => onDelete(task)} type="button"><Trash2 size={16} /></button></div>
  </article>;
}
