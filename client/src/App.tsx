import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, Check, CheckCheck, ChevronDown, Clock3, Command, LayoutDashboard, ListTodo, LogOut, Plus, Search, Sparkles, Target, X } from 'lucide-react';
import { ApiError, authApi, taskApi } from './api';
import { AuthScreen } from './components/AuthScreen';
import { TaskDialog } from './components/TaskDialog';
import { TaskRow } from './components/TaskRow';
import type { AuthSession, PriorityFilter, StatusFilter, Task, TaskInput, User } from './types';

type Notice = { tone: 'success' | 'error'; message: string };

const userInitial = (user: User): string => {
  const source = user.name.trim() || user.email.trim();
  return (source[0] ?? 'Y').toUpperCase();
};

const userDisplayName = (user: User): string => user.name.trim() || user.email.split('@')[0] || 'Your account';

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authChecking, setAuthChecking] = useState(true);
  const [authNotice, setAuthNotice] = useState('');
  const [signingOut, setSigningOut] = useState(false);

  const [tasks, setTasks] = useState<Task[]>([]);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [priorityFilter, setPriorityFilter] = useState<PriorityFilter>('all');
  const [search, setSearch] = useState('');
  const [dialogTask, setDialogTask] = useState<Task | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);

  const resetToSignedOut = useCallback((message = '') => {
    setUser(null);
    setTasks([]);
    setDialogOpen(false);
    setDialogTask(null);
    setSearch('');
    setStatusFilter('all');
    setPriorityFilter('all');
    setListError('');
    setAuthNotice(message);
  }, []);

  const handleSessionExpired = useCallback((error: unknown): boolean => {
    if (error instanceof ApiError && error.status === 401) {
      resetToSignedOut('Your session expired. Sign in again to continue.');
      return true;
    }
    return false;
  }, [resetToSignedOut]);

  useEffect(() => {
    let active = true;
    authApi.me()
      .then((session) => {
        if (active) setUser(session.user);
      })
      .catch((error) => {
        if (active && !(error instanceof ApiError && error.status === 401)) {
          setAuthNotice(error instanceof Error ? error.message : 'Could not verify your session.');
        }
      })
      .finally(() => {
        if (active) setAuthChecking(false);
      });
    return () => { active = false; };
  }, []);

  const loadTasks = useCallback(async () => {
    setLoading(true);
    setListError('');
    try {
      setTasks(await taskApi.list());
    } catch (error) {
      if (!handleSessionExpired(error)) {
        setListError(error instanceof Error ? error.message : 'Could not load tasks.');
      }
    } finally {
      setLoading(false);
    }
  }, [handleSessionExpired]);

  useEffect(() => {
    if (user) void loadTasks();
  }, [user, loadTasks]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 3400);
    return () => window.clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      const target = event.target;
      if (event.key === '/' && !(target instanceof HTMLInputElement) && !(target instanceof HTMLTextAreaElement) && !(target instanceof HTMLSelectElement)) {
        event.preventDefault();
        document.getElementById('task-search')?.focus();
      }
    };
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, []);

  const handleAuthenticated = (session: AuthSession) => {
    setAuthNotice('');
    setUser(session.user);
    setNotice(null);
  };

  const handleSignOut = async () => {
    setSigningOut(true);
    try {
      await authApi.logout();
      resetToSignedOut('');
    } catch (error) {
      if (!handleSessionExpired(error)) {
        setNotice({ tone: 'error', message: error instanceof Error ? error.message : 'Could not sign out.' });
      }
    } finally {
      setSigningOut(false);
    }
  };

  const completed = tasks.filter((task) => task.completed).length;
  const pending = tasks.length - completed;
  const visibleTasks = useMemo(() => tasks.filter((task) => {
    const matchesStatus = statusFilter === 'all' || task.completed === (statusFilter === 'completed');
    const matchesPriority = priorityFilter === 'all' || task.priority === priorityFilter;
    const query = search.trim().toLocaleLowerCase();
    return matchesStatus && matchesPriority && (!query || `${task.title} ${task.description}`.toLocaleLowerCase().includes(query));
  }), [tasks, statusFilter, priorityFilter, search]);

  const saveTask = async (input: TaskInput) => {
    setSaving(true);
    try {
      if (dialogTask) {
        const updated = await taskApi.update(dialogTask.id, input);
        setTasks((current) => current.map((task) => task.id === updated.id ? updated : task));
        setNotice({ tone: 'success', message: 'Your changes are saved.' });
      } else {
        const created = await taskApi.create(input);
        setTasks((current) => [created, ...current]);
        setNotice({ tone: 'success', message: 'A new task is on your list.' });
      }
      setDialogOpen(false);
      setDialogTask(null);
    } catch (error) {
      if (handleSessionExpired(error)) return;
      throw error;
    } finally {
      setSaving(false);
    }
  };

  const toggleTask = async (task: Task) => {
    setBusyId(task.id);
    try {
      const updated = await taskApi.update(task.id, { completed: !task.completed });
      setTasks((current) => current.map((item) => item.id === updated.id ? updated : item));
      setNotice({ tone: 'success', message: updated.completed ? 'One less thing on your mind.' : 'Task moved back to your list.' });
    } catch (error) {
      if (!handleSessionExpired(error)) {
        setNotice({ tone: 'error', message: error instanceof Error ? error.message : 'Could not update task.' });
      }
    } finally {
      setBusyId(null);
    }
  };

  const deleteTask = async (task: Task) => {
    if (!window.confirm(`Remove “${task.title}” from your list?`)) return;
    setBusyId(task.id);
    try {
      await taskApi.remove(task.id);
      setTasks((current) => current.filter((item) => item.id !== task.id));
      setNotice({ tone: 'success', message: 'Task removed from your list.' });
    } catch (error) {
      if (!handleSessionExpired(error)) {
        setNotice({ tone: 'error', message: error instanceof Error ? error.message : 'Could not remove task.' });
      }
    } finally {
      setBusyId(null);
    }
  };

  if (authChecking) {
    return (
      <main className="auth-shell">
        <div className="list-state">
          <span aria-hidden="true" className="loader" />
          <h3>Checking your session</h3>
          <p>Getting your workspace ready…</p>
        </div>
      </main>
    );
  }

  if (!user) {
    return <AuthScreen notice={authNotice} onAuthenticated={handleAuthenticated} />;
  }

  const openCreate = () => { setDialogTask(null); setDialogOpen(true); };
  const openEdit = (task: Task) => { setDialogTask(task); setDialogOpen(true); };
  const greeting = new Intl.DateTimeFormat('en', { weekday: 'long' }).format(new Date());
  const displayName = userDisplayName(user);
  const initial = userInitial(user);

  return <div className="app-shell">
    <aside className="sidebar">
      <a aria-label="TaskFlow home" className="brand" href="#home"><span className="brand-icon"><CheckCheck size={19} strokeWidth={2.6} /></span><span>taskflow<span className="brand-period">.</span></span></a>
      <div className="workspace-switcher"><div className="workspace-avatar">{initial}</div><span className="workspace-name">{displayName}<small>Personal plan</small></span></div>
      <div className="sidebar-section"><span className="sidebar-label">WORKSPACE</span><nav aria-label="Main navigation"><a className="nav-link active" href="#overview"><LayoutDashboard size={17} /><span>Overview</span><span className="nav-active-dot" /></a><a aria-current="page" className="nav-link" href="#tasks"><ListTodo size={17} /><span>My tasks</span><span className="nav-count">{pending}</span></a></nav></div>
      <div className="sidebar-section quick-section"><span className="sidebar-label">QUICK FILTERS</span><button className={`quick-link${statusFilter === 'pending' ? ' selected' : ''}`} onClick={() => setStatusFilter(statusFilter === 'pending' ? 'all' : 'pending')}><span className="quick-bullet today" />Today<span className="quick-count">{pending}</span></button><button className={`quick-link${priorityFilter === 'high' ? ' selected' : ''}`} onClick={() => setPriorityFilter(priorityFilter === 'high' ? 'all' : 'high')}><span className="quick-bullet priority-high" />High priority<span className="quick-count">{tasks.filter((task) => task.priority === 'high' && !task.completed).length}</span></button></div>
      <div className="sidebar-spacer" /><div className="sidebar-bottom"><div className="profile-card"><div className="profile-avatar">{initial}</div><div className="profile-name">{displayName}<small>{user.email}</small></div><button aria-label="Sign out" className="icon-button small profile-menu" disabled={signingOut} onClick={() => void handleSignOut()} title="Sign out" type="button"><LogOut size={15} /></button></div></div>
    </aside>

    <main className="main-panel" id="overview">
      <header className="topbar"><div className="breadcrumb">Workspace <span>/</span> <strong>Overview</strong></div><div className="topbar-actions"><button aria-label="Search tasks" className="top-icon" onClick={() => document.getElementById('task-search')?.focus()} type="button"><Search size={17} /></button><button className="btn-quiet signout-topbar" disabled={signingOut} onClick={() => void handleSignOut()} type="button"><LogOut size={14} /><span>Sign out</span></button><span className="topbar-divider" /><div aria-label={user.email} className="profile-avatar mini">{initial}</div></div></header>

      <div className="dashboard-content">
        <div className="welcome-row"><div><div className="greeting"><Sparkles size={14} /> YOUR CALM, CLEAR WORKSPACE</div><h1>Make room for <span>what matters.</span></h1><p className="welcome-subtitle">A clear mind starts with a clear next step. Here's your {greeting.toLocaleLowerCase()} at a glance.</p></div><button className="btn-primary top-create" onClick={openCreate} type="button"><Plus size={17} /> New task</button></div>

        <section aria-label="Task overview statistics" className="stats-grid">
          <article className="stat-card total-card"><div className="stat-top"><span className="stat-icon purple-icon"><Target size={17} /></span><span className="stat-caption">ALL TIME</span></div><div className="stat-number">{loading ? <span className="skeleton-number" /> : tasks.length}</div><div className="stat-label">Total tasks<span>Every little thing counts</span></div><span aria-hidden="true" className="stat-decoration total-decoration"><Command size={78} strokeWidth={0.8} /></span></article>
          <article className="stat-card pending-card"><div className="stat-top"><span className="stat-icon amber-icon"><Clock3 size={17} /></span><span className="stat-trend"><ArrowUpRight size={13} /> IN PROGRESS</span></div><div className="stat-number">{loading ? <span className="skeleton-number" /> : pending}</div><div className="stat-label">Still in progress<span>One step at a time</span></div><span aria-hidden="true" className="stat-decoration pending-decoration"><ArrowDownRight size={84} strokeWidth={0.8} /></span></article>
          <article className="stat-card done-card"><div className="stat-top"><span className="stat-icon green-icon"><Check size={17} /></span><span className="stat-trend done-trend"><Check size={13} /> YOU DID IT</span></div><div className="stat-number">{loading ? <span className="skeleton-number" /> : completed}</div><div className="stat-label">Completed<span>{tasks.length ? `${Math.round(completed / tasks.length * 100)}% of your list` : 'Your wins add up'}</span></div><span aria-hidden="true" className="stat-decoration done-decoration">✳</span></article>
        </section>

        <section aria-label="Your tasks" className="tasks-section" id="tasks"><div className="tasks-heading"><div><span className="eyebrow">YOUR TASKS</span><h2>A good place to start<span className="heading-period">.</span></h2></div><button className="btn-primary mobile-create" onClick={openCreate} type="button"><Plus size={17} /> New task</button></div>
          <div className="task-toolbar"><div aria-label="Filter by status" className="filter-tabs" role="group">{(['all', 'pending', 'completed'] as const).map((filter) => <button aria-pressed={statusFilter === filter} className={`filter-tab${statusFilter === filter ? ' active' : ''}`} key={filter} onClick={() => setStatusFilter(filter)} type="button">{filter === 'all' ? 'All tasks' : filter === 'pending' ? 'To do' : 'Completed'}{filter === 'all' && <span className="filter-count">{tasks.length}</span>}</button>)}</div><div className="toolbar-right"><label className="search-box" htmlFor="task-search"><Search aria-hidden="true" size={15} /><input id="task-search" onChange={(event) => setSearch(event.target.value)} placeholder="Find a task..." type="search" value={search} /><kbd>/</kbd></label><label className="select-wrap"><span className="sr-only">Filter by priority</span><select aria-label="Filter by priority" onChange={(event) => setPriorityFilter(event.target.value as PriorityFilter)} value={priorityFilter}><option value="all">All priorities</option><option value="high">High priority</option><option value="medium">Medium priority</option><option value="low">Low priority</option></select><ChevronDown aria-hidden="true" size={13} /></label></div></div>

          <div aria-live="polite" className="task-list" aria-busy={loading || busyId !== null}>{loading ? <div className="list-state"><span aria-hidden="true" className="loader" /><h3>Gathering your tasks</h3><p>Getting your workspace ready…</p></div> : listError ? <div className="list-state error-state"><span className="state-art"><X size={23} /></span><h3>We couldn’t reach your list</h3><p>{listError}</p><button className="btn-secondary" onClick={() => void loadTasks()} type="button">Try again</button></div> : visibleTasks.length ? <>{visibleTasks.map((task) => <div className={busyId === task.id ? 'row-busy' : ''} key={task.id}><TaskRow task={task} onDelete={(item) => void deleteTask(item)} onEdit={openEdit} onToggle={(item) => void toggleTask(item)} /></div>)}<div className="list-footer"><span>Showing <strong>{visibleTasks.length}</strong> of <strong>{tasks.length}</strong> tasks</span><span>Small steps, steady progress <span className="footer-sparkle">✳</span></span></div></> : <div className="list-state empty-state"><span className="state-art"><ListTodo size={24} strokeWidth={1.5} /></span><h3>{tasks.length ? 'Nothing matches those filters' : 'Your list is a blank page'}</h3><p>{tasks.length ? 'Try a different search or filter to find your task.' : 'Take a breath, then add one thing you’d like to move forward.'}</p>{tasks.length ? <button className="btn-secondary" onClick={() => { setSearch(''); setStatusFilter('all'); setPriorityFilter('all'); }} type="button">Clear filters</button> : <button className="btn-primary" onClick={openCreate} type="button"><Plus size={16} /> Add your first task</button>}</div>}</div>
        </section>
        <footer className="page-footer"><span>Make progress at your own pace.</span><span>Made for your next small win <span className="footer-sparkle">✳</span></span></footer>
      </div>
    </main>

    <TaskDialog busy={saving} onClose={() => { setDialogOpen(false); setDialogTask(null); }} onSave={saveTask} open={dialogOpen} task={dialogTask} />
    {notice && <div className={`toast ${notice.tone}`} role={notice.tone === 'error' ? 'alert' : 'status'}><span className="toast-mark">{notice.tone === 'success' ? <Check size={14} /> : <X size={14} />}</span>{notice.message}<button aria-label="Dismiss notification" className="toast-close" onClick={() => setNotice(null)}><X size={15} /></button></div>}
  </div>;
}
