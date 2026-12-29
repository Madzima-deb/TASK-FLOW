import { BarChart3 } from 'lucide-react';
import type { Priority, Task } from '../types';

interface Props {
  tasks: Task[];
  loading: boolean;
}

const PRIORITY_META: Array<{ key: Priority; label: string; colorClass: string }> = [
  { key: 'high', label: 'High priority', colorClass: 'high' },
  { key: 'medium', label: 'Medium priority', colorClass: 'medium' },
  { key: 'low', label: 'Low priority', colorClass: 'low' },
];

export function PriorityChart({ tasks, loading }: Props) {
  const total = tasks.length;
  const counts: Record<Priority, number> = { high: 0, medium: 0, low: 0 };
  for (const task of tasks) {
    counts[task.priority] += 1;
  }

  const summaryLabel = PRIORITY_META.map(
    ({ key, label }) => `${label}: ${counts[key]}`,
  ).join(', ');

  return (
    <section aria-labelledby="priority-chart-title" className="glass-card priority-chart-card">
      <div className="chart-header">
        <div className="chart-title-wrap">
          <span className="chart-icon" aria-hidden="true">
            <BarChart3 size={16} />
          </span>
          <div>
            <h2 id="priority-chart-title">Tasks by priority</h2>
            <p className="chart-subtitle">
              {loading
                ? 'Loading breakdown…'
                : total === 0
                  ? 'Distribution across all tasks'
                  : `Breakdown of ${total} ${total === 1 ? 'task' : 'tasks'}`}
            </p>
          </div>
        </div>
        {!loading && total > 0 && (
          <span className="chart-total-badge">{total} total</span>
        )}
      </div>

      {loading ? (
        <div className="chart-skeleton" aria-hidden="true">
          <div className="skeleton-bar wide" />
          <div className="skeleton-bar" />
          <div className="skeleton-bar" />
          <div className="skeleton-bar" />
        </div>
      ) : total === 0 ? (
        <div className="chart-empty">
          <p>No tasks yet — add a task to see your priority breakdown.</p>
        </div>
      ) : (
        <div className="chart-body">
          <div
            aria-label={`Tasks by priority: ${summaryLabel}`}
            className="chart-segmented-bar"
            role="img"
          >
            {PRIORITY_META.map(({ key, colorClass }) => {
              const count = counts[key];
              if (count === 0) return null;
              const pct = (count / total) * 100;
              return (
                <span
                  className={`chart-segment ${colorClass}`}
                  key={key}
                  style={{ width: `${pct}%` }}
                />
              );
            })}
          </div>

          <ul className="chart-breakdown">
            {PRIORITY_META.map(({ key, label, colorClass }) => {
              const count = counts[key];
              const pct = Math.round((count / total) * 100);
              return (
                <li className="chart-row" key={key}>
                  <span className="chart-row-label">
                    <span aria-hidden="true" className={`priority-dot ${colorClass}`} />
                    {label}
                  </span>
                  <div aria-hidden="true" className="chart-row-track">
                    <span
                      className={`chart-row-fill ${colorClass}`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <span className="chart-row-value">
                    <strong>{count}</strong>
                    <span className="chart-row-pct">{pct}%</span>
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}
