import React, { useEffect, useState, useCallback, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AppShell } from '../components/layout/AppShell';
import { Card } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Avatar } from '../components/ui/Avatar';
import { StatusBadge, PriorityBadge } from '../components/ui/Badge';
import { Modal } from '../components/ui/Modal';
import { QuickCreateModal } from '../components/tickets/QuickCreateModal';
import { TicketDetailModal } from '../components/tickets/TicketDetailModal';
import { WorkloadOverviewCard } from '../components/team/WorkloadOverviewCard';
import { CheckIcon, ClockIcon, CubeIcon, KanbanIcon, ListIcon } from '../components/ui/Icons';
import { useAuth } from '../context/AuthContext';
import { useProject } from '../context/ProjectContext';
import {
  APP_TIMEZONE,
  formatDeadlineRelative,
  formatShortDateTime,
} from '../utils/formatters';
import { api } from '../services/api';
import './DashboardPage.css';

const DONUT_COLORS = {
  TODO: '#98A2B3',
  'IN PROGRESS': '#063E9E',
  DONE: '#E59A32',
  VERIFIED: '#16A36A',
};

function DonutChart({ distribution, total }) {
  const radius = 44;
  const circumference = 2 * Math.PI * radius;
  const safeTotal = total || 1;
  let cumulative = 0;

  return (
    <div className="tolii-donut">
      <svg width="120" height="120" viewBox="0 0 120 120" className="tolii-donut__svg">
        <circle
          cx="60"
          cy="60"
          r={radius}
          fill="none"
          stroke="#F4F7FC"
          strokeWidth="16"
        />
        {distribution.map((item) => {
          const fraction = item.count / safeTotal;
          const dashLength = Math.max(0, fraction * circumference - 3);
          const dashOffset = -(cumulative * circumference);
          cumulative += fraction;
          if (item.count === 0) return null;
          return (
            <circle
              key={item.key}
              cx="60"
              cy="60"
              r={radius}
              fill="none"
              stroke={DONUT_COLORS[item.key]}
              strokeWidth="16"
              strokeDasharray={`${dashLength} ${circumference}`}
              strokeDashoffset={dashOffset}
              transform="rotate(-90 60 60)"
            />
          );
        })}
      </svg>
      <div className="tolii-donut__center">
        <div className="tolii-donut__total">{total}</div>
        <div className="tolii-donut__label">TICKETS</div>
      </div>
    </div>
  );
}

export function DashboardPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { activeProjectId, activeProject, capabilities } = useProject();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [quickCreateOpen, setQuickCreateOpen] = useState(false);
  const [releaseNotesOpen, setReleaseNotesOpen] = useState(false);
  const [selectedTicket, setSelectedTicket] = useState(null);
  const abortRef = useRef(null);

  const loadDashboard = useCallback(async () => {
    if (!activeProjectId) {
      setData(null);
      setLoading(false);
      return;
    }
    if (abortRef.current) {
      abortRef.current.abort();
    }
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    setError('');
    try {
      const res = await api.getDashboard({ signal: controller.signal });
      if (controller.signal.aborted) return;
      setData(res);
    } catch (err) {
      if (err.name === 'AbortError' || controller.signal.aborted) return;
      setError(err.message || 'Unable to load dashboard.');
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
      }
    }
  }, [activeProjectId]);

  useEffect(() => {
    setData(null);
    setQuickCreateOpen(false);
    setReleaseNotesOpen(false);
    setSelectedTicket(null);
    loadDashboard();
    return () => {
      if (abortRef.current) {
        abortRef.current.abort();
      }
    };
  }, [loadDashboard]);

  const kpis = data?.kpis || { total: 0, todo: 0, inProgress: 0, done: 0, verified: 0, overdue: 0 };
  const myTasks = data?.myTasks || {
    totalAssignedActive: 0,
    inProgress: 0,
    dueToday: 0,
    overdue: 0,
    completed: 0,
  };
  const projectProgress = data?.projectProgress || {
    total: kpis.total,
    todo: kpis.todo,
    inProgress: kpis.inProgress,
    done: kpis.done,
    verified: kpis.verified,
    completionPercent: kpis.total > 0 ? Math.round((kpis.verified / kpis.total) * 100) : 0,
  };
  const myUid = user?._id || user?.id || '';
  const distribution = data?.distribution || [];
  const workload = data?.workload || [];
  const release = data?.latestRelease;

  return (
    <AppShell breadcrumb="Dashboard">
      <div className="tolii-page-header">
        <div>
          <h1 className="tolii-page-title">Dashboard</h1>
          <p className="tolii-page-subtitle">
            Overview of {activeProject?.name || 'project'} development and testing activities.
          </p>
        </div>

        <div className="tolii-page-actions">
          <Button variant="secondary" size="md" onClick={loadDashboard} loading={loading}>
            Today ·{' '}
            {new Date().toLocaleDateString('en-US', {
              month: 'short',
              day: 'numeric',
              year: 'numeric',
              timeZone: APP_TIMEZONE,
            })}
          </Button>
          {capabilities.canWriteWork && (
            <>
              <Button variant="primary" size="md" onClick={() => navigate('/tickets/new')}>
                + Create Ticket
              </Button>
              <Button variant="secondary" size="md" onClick={() => setQuickCreateOpen(true)}>
                Quick create
              </Button>
            </>
          )}
        </div>
      </div>

      {error && <div className="tolii-error-banner">{error}</div>}

      {loading && !data ? (
        <Card>
          <div className="tolii-state-message">Loading workspace metrics...</div>
        </Card>
      ) : (
        <div className="tolii-dash">
          {/* Row 1: 6 KPI Cards */}
          <div className="tolii-kpi-grid">
            <Card padding="sm" className="tolii-kpi-card">
              <div className="tolii-kpi-card__top">
                <span>Total Tickets</span>
                <ListIcon size={14} />
              </div>
              <div className="tolii-kpi-card__val">{kpis.total}</div>
              <div className="tolii-kpi-card__sub">Across all modules</div>
            </Card>

            <Card padding="sm" className="tolii-kpi-card">
              <div className="tolii-kpi-card__top">
                <span>To Do</span>
                <ListIcon size={14} />
              </div>
              <div className="tolii-kpi-card__val">{kpis.todo}</div>
              <div className="tolii-kpi-card__sub">Ready to start</div>
            </Card>

            <Card padding="sm" className="tolii-kpi-card">
              <div className="tolii-kpi-card__top">
                <span>In Progress</span>
                <KanbanIcon size={14} />
              </div>
              <div className="tolii-kpi-card__val">{kpis.inProgress}</div>
              <div className="tolii-kpi-card__sub">In development</div>
            </Card>

            <Card padding="sm" className="tolii-kpi-card">
              <div className="tolii-kpi-card__top">
                <span>Done</span>
                <ClockIcon size={14} />
              </div>
              <div className="tolii-kpi-card__val">{kpis.done}</div>
              <div className="tolii-kpi-card__sub">Awaiting QA</div>
            </Card>

            <Card padding="sm" className="tolii-kpi-card">
              <div className="tolii-kpi-card__top">
                <span>Verified</span>
                <CheckIcon size={14} />
              </div>
              <div className="tolii-kpi-card__val">{kpis.verified}</div>
              <div className="tolii-kpi-card__sub">Passed testing</div>
            </Card>

            <Card padding="sm" className="tolii-kpi-card">
              <div className="tolii-kpi-card__top">
                <span>Overdue</span>
                <ClockIcon size={14} />
              </div>
              <div className="tolii-kpi-card__val">{kpis.overdue}</div>
              <div className="tolii-kpi-card__sub">Need attention</div>
            </Card>
          </div>

          {/* Row 1.5: My Tasks Summary & Project Progress Overview */}
          <div className="tolii-dash-row-2">
            <Card>
              <div className="tolii-card-head-row">
                <div>
                  <h2 className="tolii-card-title">My Tasks Summary</h2>
                  <p className="tolii-card-subtitle">
                    Assigned work for {user?.name || 'you'}
                  </p>
                </div>
                <Link to="/my-tasks" className="tolii-text-link">
                  Open My Tasks
                </Link>
              </div>

              <div className="tolii-summary-grid">
                <button
                  type="button"
                  className="tolii-summary-stat"
                  onClick={() => navigate(`/tickets?assignee=${encodeURIComponent(myUid)}`)}
                >
                  <span className="tolii-summary-stat__val">{myTasks.totalAssignedActive}</span>
                  <span className="tolii-summary-stat__label">Active Assigned</span>
                </button>
                <button
                  type="button"
                  className="tolii-summary-stat"
                  onClick={() =>
                    navigate(`/tickets?assignee=${encodeURIComponent(myUid)}&status=${encodeURIComponent('IN PROGRESS')}`)
                  }
                >
                  <span className="tolii-summary-stat__val">{myTasks.inProgress}</span>
                  <span className="tolii-summary-stat__label">In Progress</span>
                </button>
                <button
                  type="button"
                  className="tolii-summary-stat"
                  onClick={() =>
                    navigate(`/tickets?assignee=${encodeURIComponent(myUid)}&deadline=today`)
                  }
                >
                  <span className="tolii-summary-stat__val">{myTasks.dueToday}</span>
                  <span className="tolii-summary-stat__label">Due Today</span>
                </button>
                <button
                  type="button"
                  className={`tolii-summary-stat ${myTasks.overdue > 0 ? 'is-danger' : ''}`}
                  onClick={() =>
                    navigate(`/tickets?assignee=${encodeURIComponent(myUid)}&deadline=overdue`)
                  }
                >
                  <span className="tolii-summary-stat__val">{myTasks.overdue}</span>
                  <span className="tolii-summary-stat__label">Overdue</span>
                </button>
                <button
                  type="button"
                  className="tolii-summary-stat"
                  onClick={() =>
                    navigate(`/tickets?assignee=${encodeURIComponent(myUid)}&status=VERIFIED`)
                  }
                >
                  <span className="tolii-summary-stat__val">{myTasks.completed}</span>
                  <span className="tolii-summary-stat__label">Done / Verified</span>
                </button>
              </div>
            </Card>

            <Card>
              <div className="tolii-card-head-row">
                <div>
                  <h2 className="tolii-card-title">Project Progress</h2>
                  <p className="tolii-card-subtitle">
                    Completion across {projectProgress.total} active workspace tickets
                  </p>
                </div>
                <span className="tolii-progress-pct">
                  {projectProgress.completionPercent}% verified
                </span>
              </div>

              <div className="tolii-progress-track" aria-label="Workspace completion progress">
                <div
                  className="tolii-progress-fill"
                  style={{ width: `${projectProgress.completionPercent}%` }}
                />
              </div>

              <div className="tolii-summary-grid">
                <button
                  type="button"
                  className="tolii-summary-stat"
                  onClick={() => navigate('/tickets')}
                >
                  <span className="tolii-summary-stat__val">{projectProgress.total}</span>
                  <span className="tolii-summary-stat__label">Total</span>
                </button>
                <button
                  type="button"
                  className="tolii-summary-stat"
                  onClick={() => navigate('/tickets?status=TODO')}
                >
                  <span className="tolii-summary-stat__val">{projectProgress.todo}</span>
                  <span className="tolii-summary-stat__label">To Do</span>
                </button>
                <button
                  type="button"
                  className="tolii-summary-stat"
                  onClick={() => navigate(`/tickets?status=${encodeURIComponent('IN PROGRESS')}`)}
                >
                  <span className="tolii-summary-stat__val">{projectProgress.inProgress}</span>
                  <span className="tolii-summary-stat__label">In Progress</span>
                </button>
                <button
                  type="button"
                  className="tolii-summary-stat"
                  onClick={() => navigate('/tickets?status=DONE')}
                >
                  <span className="tolii-summary-stat__val">{projectProgress.done}</span>
                  <span className="tolii-summary-stat__label">Done (QA)</span>
                </button>
                <button
                  type="button"
                  className="tolii-summary-stat"
                  onClick={() => navigate('/tickets?status=VERIFIED')}
                >
                  <span className="tolii-summary-stat__val">{projectProgress.verified}</span>
                  <span className="tolii-summary-stat__label">Verified</span>
                </button>
              </div>
            </Card>
          </div>

          {/* Row 2: Distribution & Workload */}
          <div className="tolii-dash-row-2">
            <Card>
              <h2 className="tolii-card-title">Ticket Status Distribution</h2>
              <p className="tolii-card-subtitle">Tickets by current workflow status</p>

              <div className="tolii-dist-body">
                <DonutChart distribution={distribution} total={kpis.total} />
                <div className="tolii-dist-legend">
                  {distribution.map((item) => (
                    <div key={item.key} className="tolii-dist-legend__row">
                      <span className="tolii-dist-legend__left">
                        <span
                          className="tolii-dot"
                          style={{ backgroundColor: DONUT_COLORS[item.key] }}
                        />
                        <span>{item.label}</span>
                      </span>
                      <span className="tolii-dist-legend__count">{item.count}</span>
                    </div>
                  ))}
                </div>
              </div>
            </Card>

            <WorkloadOverviewCard
              title="Team Workload"
              subtitle="Active, completed, and total tasks by team member"
              rows={workload}
            />
          </div>

          {/* Row 3: Recent Activity + Release & Deadlines */}
          <div className="tolii-dash-row-3">
            <Card>
              <div className="tolii-card-head-row">
                <h2 className="tolii-card-title">Recent activity</h2>
                <Link to="/notifications" className="tolii-text-link">
                  View notifications
                </Link>
              </div>

              <div className="tolii-activity-list">
                {(data?.recentActivities || []).length === 0 ? (
                  <div className="tolii-state-message" style={{ padding: '18px 0' }}>
                    No recent workspace activity yet.
                  </div>
                ) : (
                  (data?.recentActivities || []).map((act) => (
                    <div key={act._id} className="tolii-activity-item">
                      <Avatar
                        initial={act.actor?.avatarInitial || 'T'}
                        tone={act.actor?.avatarTone || 'blue'}
                        src={act.actor?.avatarUrl}
                        size="sm"
                      />
                      <div>
                        <div className="tolii-activity-item__text">{act.description}</div>
                        <div className="tolii-activity-item__time">
                          {act.createdAt ? formatShortDateTime(act.createdAt) : act.displayTime}
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </Card>

            <div className="tolii-dash-right-stack">
              <Card tint className="tolii-release-card">
                <div className="tolii-release-card__top">
                  <span className="tolii-release-card__kicker">
                    <CubeIcon size={14} />
                    <span>LATEST APK RELEASE</span>
                  </span>
                  {release && (
                    <span className="tolii-release-card__status">
                      <span className="tolii-dot" style={{ backgroundColor: 'var(--tolii-green)' }} />
                      <span>Current</span>
                    </span>
                  )}
                </div>
                {release ? (
                  <>
                    <div className="tolii-release-card__version">
                      {release.name || `${activeProject?.projectKey || 'Project'} v${release.version}`}
                    </div>
                    <div className="tolii-release-card__meta">
                      Build {release.buildNumber} ·{' '}
                      {new Date(release.releaseDate).toLocaleDateString('en-US', {
                        month: 'short',
                        day: 'numeric',
                        year: 'numeric',
                        timeZone: 'UTC',
                      })}{' '}
                      · {release.platform}
                    </div>
                    <div className="tolii-release-card__actions">
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => navigate(`/releases/${release._id}`)}
                      >
                        View Release Notes
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => navigate('/releases')}
                      >
                        Open APK Link
                      </Button>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="tolii-release-card__version">No releases published</div>
                    <div className="tolii-release-card__meta">
                      Publish a Flutter build in Release Management.
                    </div>
                    <div className="tolii-release-card__actions">
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => navigate('/releases')}
                      >
                        Manage Releases
                      </Button>
                    </div>
                  </>
                )}
              </Card>

              <Card>
                <h2 className="tolii-card-title" style={{ marginBottom: '12px' }}>
                  Upcoming deadlines
                </h2>
                <div className="tolii-deadlines-list">
                  {(data?.upcomingDeadlines || []).length === 0 ? (
                    <div className="tolii-state-message" style={{ padding: '12px 0' }}>
                      No upcoming deadlines.
                    </div>
                  ) : (
                    (data?.upcomingDeadlines || []).map((t) => {
                      const rel = formatDeadlineRelative(t);
                      return (
                        <div
                          key={t._id}
                          className="tolii-deadline-row"
                          onClick={() => navigate(`/tickets/${t.ticketId}`)}
                        >
                          <span className="tolii-deadline-row__title">
                            {t.ticketId} · {t.title}
                          </span>
                          <span className={`tolii-deadline-row__due tolii-deadline-row__due--${rel.tone}`}>
                            {rel.text}
                          </span>
                        </div>
                      );
                    })
                  )}
                </div>
              </Card>
            </div>
          </div>

          {/* Row 4: Recently created tickets */}
          <Card>
            <div className="tolii-card-head-row" style={{ marginBottom: '14px' }}>
              <h2 className="tolii-card-title">Recently created tickets</h2>
              <Button variant="secondary" size="sm" onClick={() => navigate('/tickets')}>
                View all tickets
              </Button>
            </div>

            <div className="tolii-recent-tickets">
              {(data?.recentTickets || []).length === 0 ? (
                <div className="tolii-state-message" style={{ padding: '18px 0' }}>
                  No tickets created yet.
                  {capabilities.canWriteWork
                    ? ` Click + Create Ticket to create ${activeProject?.projectKey || 'the first'}-001.`
                    : ''}
                </div>
              ) : (
                (data?.recentTickets || []).map((t) => {
                  const assignee = t.assignees?.[0];
                  return (
                    <div
                      key={t._id}
                      className="tolii-recent-ticket-row"
                      onClick={() => navigate(`/tickets/${t.ticketId}`)}
                    >
                      <div className="tolii-recent-ticket-row__left">
                        <span className="tolii-ticket-id">{t.ticketId}</span>
                        <span className="tolii-recent-ticket-row__title">{t.title}</span>
                      </div>
                      <div className="tolii-recent-ticket-row__right">
                        <span className="tolii-recent-ticket-row__type">{t.type}</span>
                        <PriorityBadge priority={t.priority} />
                        {assignee && (
                          <span className="tolii-recent-ticket-row__user">
                            <Avatar
                              initial={assignee.avatarInitial}
                              tone={assignee.avatarTone}
                              src={assignee.avatarUrl}
                              size="sm"
                            />
                            <span>{assignee.name}</span>
                          </span>
                        )}
                        <StatusBadge status={t.status} />
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </Card>
        </div>
      )}

      <QuickCreateModal
        open={quickCreateOpen}
        onClose={() => setQuickCreateOpen(false)}
        onCreated={loadDashboard}
      />

      <TicketDetailModal
        ticket={selectedTicket}
        open={Boolean(selectedTicket)}
        onClose={() => setSelectedTicket(null)}
        onUpdated={(updated) => {
          setSelectedTicket(updated);
          loadDashboard();
        }}
      />

      <Modal
        open={releaseNotesOpen}
        onClose={() => setReleaseNotesOpen(false)}
        title={release?.name || 'Release Notes'}
        subtitle={
          release
            ? `Build ${release.buildNumber} · ${release.platform}`
            : 'No active release'
        }
      >
        <pre className="tolii-release-notes-pre">
          {release?.releaseNotes || 'No release notes published yet.'}
        </pre>
      </Modal>
    </AppShell>
  );
}
