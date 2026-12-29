import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  Check,
  CheckCheck,
  CheckCircle2,
  ChevronDown,
  Clock3,
  LayoutDashboard,
  ListTodo,
  LogOut,
  Plus,
  Search,
  X,
} from 'lucide-react';
import { ApiError, authApi, taskApi } from './api';
import { AuthScreen } from './components/AuthScreen';
import { PriorityChart } from './components/PriorityChart';
import { TaskDialog } from './components/TaskDialog';
import { TaskRow } from './components/TaskRow';
import type { AuthSession, PriorityFilter, StatusFilter, Task, TaskInput, User } from './types';

type Notice = { tone: 'success' | 'error'; message: string };

const timeGreeting = (date: Date): string => {
  const hour = date.getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
};

const formatGreeting = (user: User, date: Date): string => {
  const base = timeGreeting(date);
  const name = user.name.trim();
  return name ? `${base}, ${name}` : base;
};

const formatToday = (date: Date): string =>
  new Intl.DateTimeFormat('en', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(date);

const userInitial = (user: User): string => {
  const trimmedName = user.name.trim();
  if (trimmedName) return trimmedName[0]!.toUpperCase();
  const trimmedEmail = user.email.trim();
  return (trimmedEmail[0] ?? 'A').toUpperCase();
};

const accountLabel = (user: User): string => user.name.trim() || 'Your account';

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authChecking, setAuthChecking] = useState(true);
  const [authNotice, setAuthNotice] = useState('');
  const [signingOut, setSigningOut] = useState(false);

  const [tasks, setTasks] = useState<Task[]>([]);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState('');

  // Single shared filter state used by both sidebar and task list toolbar.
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

  const handleSessionExpired = useCallback(
    (error: unknown): boolean => {
      if (error instanceof ApiError && error.status === 401) {
        resetToSignedOut('Your session expired. Sign in again to continue.');
        return true;
      }
      return false;
    },
    [resetToSignedOut],
  );

  useEffect(() => {
    let active = true;
    authApi
      .me()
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
    return () => {
      active = false;
    };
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
      if (
        event.key === '/' &&
        !(target instanceof HTMLInputElement) &&
        !(target instanceof HTMLTextAreaElement) &&
        !(target instanceof HTMLSelectElement)
      ) {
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
        setNotice({
          tone: 'error',
          message: error instanceof Error ? error.message : 'Could not sign out.',
        });
      }
    } finally {
      setSigningOut(false);
    }
  };

  const completed = tasks.filter((task) => task.completed).length;
  const pending = tasks.length - completed;
  const totalHighPriority = tasks.filter((task) => task.priority === 'high').length;
  const openHighPriority = tasks.filter((task) => task.priority === 'high' && !task.completed).length;
  const completionPct = tasks.length > 0 ? Math.round((completed / tasks.length) * 100) : 0;

  const visibleTasks = useMemo(
    () =>
      tasks.filter((task) => {
        const matchesStatus = statusFilter === 'all' || task.completed === (statusFilter === 'completed');
        const matchesPriority = priorityFilter === 'all' || task.priority === priorityFilter;
        const query = search.trim().toLocaleLowerCase();
        return (
          matchesStatus &&
          matchesPriority &&
          (!query || `${task.title} ${task.description}`.toLocaleLowerCase().includes(query))
        );
      }),
    [tasks, statusFilter, priorityFilter, search],
  );

  const applyFilter = (status: StatusFilter, priority: PriorityFilter) => {
    setStatusFilter(status);
    setPriorityFilter(priority);
  };

  const isSidebarActive = (status: StatusFilter, priority: PriorityFilter): boolean =>
    statusFilter === status && priorityFilter === priority;

  const saveTask = async (input: TaskInput) => {
    setSaving(true);
    try {
      if (dialogTask) {
        const updated = await taskApi.update(dialogTask.id, input);
        setTasks((current) => current.map((task) => (task.id === updated.id ? updated : task)));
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
      setTasks((current) => current.map((item) => (item.id === updated.id ? updated : item)));
      setNotice({
        tone: 'success',
        message: updated.completed ? 'Task marked completed.' : 'Task moved back to pending.',
      });
    } catch (error) {
      if (!handleSessionExpired(error)) {
        setNotice({
          tone: 'error',
          message: error instanceof Error ? error.message : 'Could not update task.',
        });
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
        setNotice({
          tone: 'error',
          message: error instanceof Error ? error.message : 'Could not remove task.',
        });
      }
    } finally {
      setBusyId(null);
    }
  };

  if (authChecking) {
    return (
      <main className="auth-loading-shell">
        <div className="glass-card list-state">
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

  const now = new Date();
  const greetingText = formatGreeting(user, now);
  const todayLabel = formatToday(now);
  const initial = userInitial(user);
  const displayName = accountLabel(user);
  const openCreate = () => {
    setDialogTask(null);
    setDialogOpen(true);
  };
  const openEdit = (task: Task) => {
    setDialogTask(task);
    setDialogOpen(true);
  };

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="sidebar-header">
          <a aria-label="TaskFlow home" className="brand" href="#dashboard">
            <span className="brand-icon">
              <CheckCheck size={19} strokeWidth={2.5} />
            </span>
            <span>
              taskflow<span className="brand-period">.</span>
            </span>
          </a>
        </div>

        <div className="sidebar-section">
          <span className="sidebar-label">VIEWS</span>
          <nav aria-label="Task views">
            <button
              aria-pressed={isSidebarActive('all', 'all')}
              className={`nav-link${isSidebarActive('all', 'all') ? ' active' : ''}`}
              onClick={() => applyFilter('all', 'all')}
              type="button"
            >
              <LayoutDashboard size={16} />
              <span>All tasks</span>
              <span className="nav-count">{tasks.length}</span>
            </button>
            <button
              aria-pressed={isSidebarActive('pending', 'all')}
              className={`nav-link${isSidebarActive('pending', 'all') ? ' active' : ''}`}
              onClick={() => applyFilter('pending', 'all')}
              type="button"
            >
              <Clock3 size={16} />
              <span>Pending</span>
              <span className="nav-count">{pending}</span>
            </button>
            <button
              aria-pressed={isSidebarActive('completed', 'all')}
              className={`nav-link${isSidebarActive('completed', 'all') ? ' active' : ''}`}
              onClick={() => applyFilter('completed', 'all')}
              type="button"
            >
              <CheckCircle2 size={16} />
              <span>Completed</span>
              <span className="nav-count">{completed}</span>
            </button>
            <button
              aria-pressed={isSidebarActive('pending', 'high')}
              className={`nav-link${isSidebarActive('pending', 'high') ? ' active' : ''}`}
              onClick={() => applyFilter('pending', 'high')}
              type="button"
            >
              <AlertCircle size={16} />
              <span>High priority</span>
              <span className="nav-count high">{openHighPriority}</span>
            </button>
          </nav>
        </div>

        <div className="sidebar-spacer" />

        <div className="sidebar-bottom">
          <div className="profile-card">
            <div aria-hidden="true" className="profile-avatar">
              {initial}
            </div>
            <div className="profile-name">
              <span>{displayName}</span>
              <small>Personal workspace</small>
            </div>
            <button
              aria-label="Sign out"
              className="icon-button small profile-menu"
              disabled={signingOut}
              onClick={() => void handleSignOut()}
              title="Sign out"
              type="button"
            >
              <LogOut size={15} />
            </button>
          </div>
        </div>
      </aside>

      <main className="main-panel" id="dashboard">
        <header className="topbar">
          <div className="breadcrumb">
            Workspace <span>/</span> <strong>Dashboard</strong>
          </div>
          <div className="topbar-actions">
            <button
              aria-label="Search tasks"
              className="top-icon"
              onClick={() => document.getElementById('task-search')?.focus()}
              title="Search tasks (/)"
              type="button"
            >
              <Search size={16} />
            </button>
            <button
              aria-label="Sign out"
              className="btn-quiet signout-topbar"
              disabled={signingOut}
              onClick={() => void handleSignOut()}
              type="button"
            >
              <LogOut size={15} />
              <span>Sign out</span>
            </button>
          </div>
        </header>

        <div className="dashboard-content">
          <section aria-label="Greeting" className="glass-card welcome-banner">
            <div className="welcome-copy">
              <div className="date-pill">
                <Calendar size={13} aria-hidden="true" />
                <time dateTime={now.toISOString().slice(0, 10)}>{todayLabel}</time>
              </div>
              <h1>{greetingText}</h1>
              <p className="welcome-subtitle">
                {loading
                  ? 'Loading your tasks…'
                  : pending === 0
                    ? tasks.length === 0
                      ? 'Your list is clear. Add a task to plan your day.'
                      : 'All caught up — every task is completed.'
                    : `You have ${pending} pending ${pending === 1 ? 'task' : 'tasks'}${openHighPriority > 0 ? `, including ${openHighPriority} high priority` : ''}.`}
              </p>
            </div>
            <button className="btn-primary create-cta" onClick={openCreate} type="button">
              <Plus size={16} />
              New task
            </button>
          </section>

          <section aria-label="Task summary" className="stats-grid">
            <article className="stat-card accent-blue">
              <div className="stat-top">
                <span aria-hidden="true" className="stat-icon">
                  <ListTodo size={17} />
                </span>
                <span className="stat-caption">ALL TASKS</span>
              </div>
              <div className="stat-number">
                {loading ? <span className="skeleton-number" /> : tasks.length}
              </div>
              <div className="stat-label">Total tasks</div>
              <div className="stat-meta">Across all priorities</div>
            </article>

            <article className="stat-card accent-amber">
              <div className="stat-top">
                <span aria-hidden="true" className="stat-icon">
                  <Clock3 size={17} />
                </span>
                <span className="stat-caption">OPEN</span>
              </div>
              <div className="stat-number">
                {loading ? <span className="skeleton-number" /> : pending}
              </div>
              <div className="stat-label">Pending</div>
              <div className="stat-meta">Waiting to be finished</div>
            </article>

            <article className="stat-card accent-emerald">
              <div className="stat-top">
                <span aria-hidden="true" className="stat-icon">
                  <CheckCircle2 size={17} />
                </span>
                <span className="stat-caption">DONE</span>
              </div>
              <div className="stat-number">
                {loading ? <span className="skeleton-number" /> : completed}
              </div>
              <div className="stat-label">Completed</div>
              <div className="stat-meta">
                {tasks.length > 0 ? `${completionPct}% of all tasks` : 'No completed tasks yet'}
              </div>
            </article>

            <article className="stat-card accent-rose">
              <div className="stat-top">
                <span aria-hidden="true" className="stat-icon">
                  <AlertCircle size={17} />
                </span>
                <span className="stat-caption">FOCUS</span>
              </div>
              <div className="stat-number">
                {loading ? <span className="skeleton-number" /> : openHighPriority}
              </div>
              <div className="stat-label">High priority</div>
              <div className="stat-meta">
                {totalHighPriority > openHighPriority
                  ? `${totalHighPriority} total (${totalHighPriority - openHighPriority} done)`
                  : 'Pending high-priority tasks'}
              </div>
            </article>
          </section>

          <PriorityChart loading={loading} tasks={tasks} />

          <section aria-label="Your tasks" className="glass-card tasks-panel" id="tasks">
            <div className="tasks-panel-header">
              <div>
                <span className="eyebrow">TASK LIST</span>
                <h2>Your tasks</h2>
              </div>
              <button className="btn-secondary panel-create-btn" onClick={openCreate} type="button">
                <Plus size={15} />
                Add task
              </button>
            </div>

            <div className="task-toolbar">
              <div aria-label="Filter by status" className="filter-tabs" role="group">
                {(['all', 'pending', 'completed'] as const).map((filter) => (
                  <button
                    aria-pressed={statusFilter === filter}
                    className={`filter-tab${statusFilter === filter ? ' active' : ''}`}
                    key={filter}
                    onClick={() => setStatusFilter(filter)}
                    type="button"
                  >
                    {filter === 'all' ? 'All tasks' : filter === 'pending' ? 'Pending' : 'Completed'}
                    {filter === 'all' && <span className="filter-count">{tasks.length}</span>}
                  </button>
                ))}
              </div>

              <div className="toolbar-right">
                <label className="search-box" htmlFor="task-search">
                  <Search aria-hidden="true" size={14} />
                  <input
                    id="task-search"
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder="Find a task…"
                    type="search"
                    value={search}
                  />
                  <kbd>/</kbd>
                </label>

                <label className="select-wrap">
                  <span className="sr-only">Filter by priority</span>
                  <select
                    aria-label="Filter by priority"
                    onChange={(event) => setPriorityFilter(event.target.value as PriorityFilter)}
                    value={priorityFilter}
                  >
                    <option value="all">All priorities</option>
                    <option value="high">High priority</option>
                    <option value="medium">Medium priority</option>
                    <option value="low">Low priority</option>
                  </select>
                  <ChevronDown aria-hidden="true" size={13} />
                </label>
              </div>
            </div>

            <div aria-busy={loading || busyId !== null} aria-live="polite" className="task-list">
              {loading ? (
                <div className="list-state">
                  <span aria-hidden="true" className="loader" />
                  <h3>Loading your tasks</h3>
                  <p>Getting your workspace ready…</p>
                </div>
              ) : listError ? (
                <div className="list-state error-state">
                  <span className="state-art">
                    <X size={22} />
                  </span>
                  <h3>Couldn’t load your tasks</h3>
                  <p>{listError}</p>
                  <button className="btn-secondary" onClick={() => void loadTasks()} type="button">
                    Try again
                  </button>
                </div>
              ) : visibleTasks.length > 0 ? (
                <>
                  {visibleTasks.map((task) => (
                    <div className={busyId === task.id ? 'row-busy' : ''} key={task.id}>
                      <TaskRow
                        onDelete={(item) => void deleteTask(item)}
                        onEdit={openEdit}
                        onToggle={(item) => void toggleTask(item)}
                        task={task}
                      />
                    </div>
                  ))}
                  <div className="list-footer">
                    <span>
                      Showing <strong>{visibleTasks.length}</strong> of <strong>{tasks.length}</strong>{' '}
                      {tasks.length === 1 ? 'task' : 'tasks'}
                    </span>
                    {(statusFilter !== 'all' || priorityFilter !== 'all' || search.trim() !== '') && (
                      <button
                        className="clear-link"
                        onClick={() => {
                          setSearch('');
                          applyFilter('all', 'all');
                        }}
                        type="button"
                      >
                        Reset filters
                      </button>
                    )}
                  </div>
                </>
              ) : (
                <div className="list-state empty-state">
                  <span className="state-art">
                    <ListTodo size={23} strokeWidth={1.6} />
                  </span>
                  <h3>{tasks.length > 0 ? 'Nothing matches those filters' : 'No tasks yet'}</h3>
                  <p>
                    {tasks.length > 0
                      ? 'Try a different search, status, or priority filter.'
                      : 'Add your first task to start tracking what matters next.'}
                  </p>
                  {tasks.length > 0 ? (
                    <button
                      className="btn-secondary"
                      onClick={() => {
                        setSearch('');
                        applyFilter('all', 'all');
                      }}
                      type="button"
                    >
                      Clear filters
                    </button>
                  ) : (
                    <button className="btn-primary" onClick={openCreate} type="button">
                      <Plus size={15} /> Add your first task
                    </button>
                  )}
                </div>
              )}
            </div>
          </section>
        </div>
      </main>

      <TaskDialog
        busy={saving}
        onClose={() => {
          setDialogOpen(false);
          setDialogTask(null);
        }}
        onSave={saveTask}
        open={dialogOpen}
        task={dialogTask}
      />

      {notice && (
        <div
          className={`toast ${notice.tone}`}
          role={notice.tone === 'error' ? 'alert' : 'status'}
        >
          <span className="toast-mark">
            {notice.tone === 'success' ? <Check size={14} /> : <X size={14} />}
          </span>
          <span>{notice.message}</span>
          <button
            aria-label="Dismiss notification"
            className="toast-close"
            onClick={() => setNotice(null)}
            type="button"
          >
            <X size={15} />
          </button>
        </div>
      )}
    </div>
  );
}
