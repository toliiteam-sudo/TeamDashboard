import React from 'react';
import { Card } from '../ui/Card';
import { Avatar } from '../ui/Avatar';
import './WorkloadOverviewCard.css';

/**
 * Shared workload bar visualization showing Active Tasks, Completed Tasks,
 * and Total Tasks separately for each member without resetting completed counts.
 */
export function WorkloadOverviewCard({
  title = 'Workload overview',
  subtitle,
  rows = [],
}) {
  const normalized = rows.map((row) => {
    const stats = row.stats || row;
    const activeTasks = Number(stats.activeTasks ?? 0);
    const completedTasks = Number(stats.completedTasks ?? 0);
    const totalTasks = Number(stats.totalTasks ?? stats.assigned ?? row.count ?? activeTasks + completedTasks);
    return {
      user: row.user,
      activeTasks,
      completedTasks,
      totalTasks,
    };
  });

  const maxTotal = Math.max(4, ...normalized.map((r) => r.totalTasks));

  return (
    <Card>
      <div className="tolii-workload-head">
        <div>
          <h2 className="tolii-card-title">{title}</h2>
          {subtitle && <p className="tolii-card-subtitle">{subtitle}</p>}
        </div>
        <div className="tolii-workload-legend">
          <span className="tolii-workload-legend__item">
            <span className="tolii-workload-legend__dot tolii-workload-legend__dot--active" />
            Active Tasks
          </span>
          <span className="tolii-workload-legend__item">
            <span className="tolii-workload-legend__dot tolii-workload-legend__dot--completed" />
            Completed Tasks
          </span>
        </div>
      </div>

      <div className="tolii-team-bars">
        {normalized.map((row) => {
          const activePct = Math.min(100, Math.round((row.activeTasks / maxTotal) * 100));
          const completedPct = Math.min(
            100 - activePct,
            Math.round((row.completedTasks / maxTotal) * 100)
          );
          return (
            <div key={row.user._id || row.user.id} className="tolii-workload-metric-row">
              <div className="tolii-team-bar-user">
                <Avatar
                  initial={row.user.avatarInitial}
                  tone={row.user.avatarTone}
                  size="sm"
                />
                <span>{row.user.name}</span>
              </div>

              <div className="tolii-workload-track tolii-workload-track--split">
                {activePct > 0 && (
                  <div
                    className="tolii-workload-fill tolii-workload-fill--active"
                    style={{ width: `${activePct}%` }}
                    title={`Active Tasks: ${row.activeTasks}`}
                  />
                )}
                {completedPct > 0 && (
                  <div
                    className="tolii-workload-fill tolii-workload-fill--completed"
                    style={{ width: `${completedPct}%` }}
                    title={`Completed Tasks: ${row.completedTasks}`}
                  />
                )}
              </div>

              <div className="tolii-workload-breakdown">
                <span className="tolii-wl-chip tolii-wl-chip--active">
                  Active: <strong>{row.activeTasks}</strong>
                </span>
                <span className="tolii-wl-chip tolii-wl-chip--completed">
                  Completed: <strong>{row.completedTasks}</strong>
                </span>
                <span className="tolii-wl-chip tolii-wl-chip--total">
                  Total: <strong>{row.totalTasks}</strong>
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </Card>
  );
}
