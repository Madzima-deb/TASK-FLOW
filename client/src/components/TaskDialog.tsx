import { useEffect, useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import type { Priority, Task, TaskInput } from '../types';

interface Props { open: boolean; task: Task | null; busy: boolean; onClose: () => void; onSave: (input: TaskInput) => Promise<void> }

export function TaskDialog({ open, task, busy, onClose, onSave }: Props) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<Priority>('medium');
  const [error, setError] = useState('');

  useEffect(() => {
    if (open) { setTitle(task?.title ?? ''); setDescription(task?.description ?? ''); setPriority(task?.priority ?? 'medium'); setError(''); }
  }, [open, task]);
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape' && !busy) onClose(); };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, busy, onClose]);
  if (!open) return null;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!title.trim()) { setError('Add a title so you know what to tackle.'); return; }
    setError('');
    try { await onSave({ title: title.trim(), description: description.trim(), priority }); }
    catch (caught) { setError(caught instanceof Error ? caught.message : 'Could not save your task. Try again.'); }
  };

  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}>
    <section aria-labelledby="dialog-title" aria-modal="true" className="task-dialog" role="dialog">
      <div className="dialog-heading"><div><span className="eyebrow">{task ? 'REFINE THE PLAN' : 'A FRESH START'}</span><h2 id="dialog-title">{task ? 'Edit task' : 'Add a task'}</h2><p>A little clarity goes a long way.</p></div><button aria-label="Close dialog" className="icon-button" disabled={busy} onClick={onClose} type="button"><X size={19} /></button></div>
      <form onSubmit={(event) => void submit(event)}>
        <label className="field-label" htmlFor="task-title">What needs doing?<span className="required"> *</span></label>
        <input autoFocus className="form-input" id="task-title" maxLength={160} onChange={(event) => setTitle(event.target.value)} placeholder="e.g. Send the project proposal" value={title} />
        <label className="field-label spaced" htmlFor="task-description">A little more context <span className="optional">OPTIONAL</span></label>
        <textarea className="form-input form-textarea" id="task-description" maxLength={2000} onChange={(event) => setDescription(event.target.value)} placeholder="Add notes, details, or a helpful reminder…" rows={3} value={description} />
        <label className="field-label spaced" htmlFor="task-priority">Priority</label>
        <div className="priority-select-wrap"><select className="form-input form-select" id="task-priority" onChange={(event) => setPriority(event.target.value as Priority)} value={priority}><option value="low">Low — When there’s room</option><option value="medium">Medium — Keep it moving</option><option value="high">High — Needs my attention</option></select><span aria-hidden="true" className={`priority-dot ${priority}`} /></div>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="dialog-actions"><button className="btn-quiet" disabled={busy} onClick={onClose} type="button">Cancel</button><button className="btn-primary" disabled={busy} type="submit">{busy ? 'Saving…' : task ? 'Save changes' : 'Create task'}</button></div>
      </form>
    </section>
  </div>;
}
