import React, { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { AppShell } from '../components/layout/AppShell';
import { Card } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Avatar } from '../components/ui/Avatar';
import { Tabs } from '../components/ui/Tabs';
import { PriorityBadge, StatusBadge } from '../components/ui/Badge';
import { useAuth } from '../context/AuthContext';
import { useProject } from '../context/ProjectContext';
import { formatShortDate, isTicketOverdue } from '../utils/formatters';
import { api } from '../services/api';
import './MyTasksPage.css';

const STATUS_TABS = [
  { key: 'ALL', label: 'All' },
  { key: 'TODO', label: 'To Do' },
  { key: 'IN PROGRESS', label: 'In Progress' },
  { key: 'DONE', label: 'Done' },
  { key: 'VERIFIED', label: 'Verified' },
];

export function MyTasksPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { activeProjectId, capabilities } = useProject();
  const abortRef = useRef(null);

  const [tickets, setTickets] = useState([]);
  const [activeTab, setActiveTab] = useState('ALL');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadMyTasks = useCallback(async () => {
    if (!user?._id || !activeProjectId) {
      setTickets([]);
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
      const res = await api.getTickets(
        {
          assignee: user._id,
          sort: 'newest',
          limit: 100,
        },
        { signal: controller.signal }
      );
      if (controller.signal.aborted) return;
      setTickets(res.tickets || []);
    } catch (err) {
      if (err.name === 'AbortError' || controller.signal.aborted) return;
      setError(err.message || 'Unable to load your tasks.');
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
      }
    }
  }, [user?._id, activeProjectId]);

  useEffect(() => {
    setTickets([]);
    loadMyTasks();
    return () => {
      if (abortRef.current) {
        abortRef.current.abort();
      }
    };
  }, [loadMyTasks]);

  const counts = useMemo(() => {
    return {
      total: tickets.length,
      todo: tickets.filter((t) => t.status === 'TODO').length,
      inProgress: tickets.filter((t) => t.status === 'IN PROGRESS').length,
      done: tickets.filter((t) => t.status === 'DONE').length,
      verified: tickets.filter((t) => t.status === 'VERIFIED').length,
      overdue: tickets.filter((t) => isTicketOverdue(t)).length,
    };
  }, [tickets]);

  const filtered = useMemo(() => {
    if (activeTab === 'ALL') return tickets;
    return tickets.filter((t) => t.status === activeTab);
  }, [tickets, activeTab]);

  return (
    <AppShell breadcrumb="My Tasks">
      <div className="tolii-page-header">
        <div>
          <h1 className="tolii-page-title">My Tasks</h1>
          <p className="tolii-page-subtitle">
            Tickets assigned to {user?.name || 'Kuldip'} across development and QA.
          </p>
        </div>
        {capabilities.canWriteWork && (
          <div className="tolii-page-actions">
            <Button variant="primary" size="md" onClick={() => navigate('/tickets/new')}>
              + Create Ticket
            </Button>
          </div>
        )}
      </div>

      {/* 6 KPI Cards */}
      <div className="tolii-mytasks-kpis">
        <Card padding="sm">
          <div className="tolii-mytasks-kpi__label">Total Assigned</div>
          <div className="tolii-mytasks-kpi__val">{counts.total}</div>
        </Card>
        <Card padding="sm">
          <div className="tolii-mytasks-kpi__label">To Do</div>
          <div className="tolii-mytasks-kpi__val">{counts.todo}</div>
        </Card>
        <Card padding="sm">
          <div className="tolii-mytasks-kpi__label">In Progress</div>
          <div className="tolii-mytasks-kpi__val">{counts.inProgress}</div>
        </Card>
        <Card padding="sm">
          <div className="tolii-mytasks-kpi__label">Done</div>
          <div className="tolii-mytasks-kpi__val">{counts.done}</div>
        </Card>
        <Card padding="sm">
          <div className="tolii-mytasks-kpi__label">Verified</div>
          <div className="tolii-mytasks-kpi__val">{counts.verified}</div>
        </Card>
        <Card padding="sm">
          <div className="tolii-mytasks-kpi__label">Overdue</div>
          <div className="tolii-mytasks-kpi__val">{counts.overdue}</div>
        </Card>
      </div>

      {/* Filter Tabs */}
      <div className="tolii-mytasks-tabs">
        <Tabs tabs={STATUS_TABS} activeKey={activeTab} onChange={setActiveTab} />
      </div>

      {error && <div className="tolii-error-banner">{error}</div>}

      {/* Tasks Table */}
      <Card padding="none" className="tolii-tickets-table-card">
        <div className="tolii-table-scroll">
          <table className="tolii-tickets-table">
            <thead>
              <tr>
                <th>Ticket ID</th>
                <th>Title</th>
                <th>Priority Status</th>
                <th>Deadline Reporter</th>
                <th>Additional assignees</th>
              </tr>
            </thead>
            <tbody>
              {loading && tickets.length === 0 ? (
                <tr>
                  <td colSpan={5}>
                    <div className="tolii-state-message">Loading your assigned tickets...</div>
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={5}>
                    <div className="tolii-state-message">No tasks match this status.</div>
                  </td>
                </tr>
              ) : (
                filtered.map((t) => {
                  const additional = (t.assignees || [])
                    .filter((a) => String(a._id) !== String(user?._id))
                    .map((a) => a.name)
                    .join(', ');

                  return (
                    <tr
                      key={t._id}
                      onClick={() =>
                        navigate(`/tickets/${t.ticketId}`, {
                          state: { from: 'my-tasks', fromPath: '/my-tasks' },
                        })
                      }
                    >
                      <td>
                        <span className="tolii-ticket-id">{t.ticketId}</span>
                      </td>
                      <td className="tolii-tickets-table__title">{t.title}</td>
                      <td>
                        <div className="tolii-mytasks-badges">
                          <PriorityBadge priority={t.priority} />
                          <StatusBadge status={t.status} />
                        </div>
                      </td>
                      <td>
                        <div className="tolii-mytasks-due-reporter">
                          <span className="tolii-tickets-table__muted">
                            {formatShortDate(t.deadline)}
                          </span>
                          {t.reporter && (
                            <span className="tolii-table-user">
                              <Avatar
                                initial={t.reporter.avatarInitial}
                                tone={t.reporter.avatarTone}
                                src={t.reporter.avatarUrl}
                                size="sm"
                              />
                              <span>{t.reporter.name}</span>
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="tolii-tickets-table__muted">
                        {additional || '—'}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </AppShell>
  );
}
