import React, { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { AppShell } from '../components/layout/AppShell';
import { Card } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { Select } from '../components/ui/Select';
import { Avatar } from '../components/ui/Avatar';
import { PriorityBadge } from '../components/ui/Badge';
import { GripIcon, SearchIcon } from '../components/ui/Icons';
import { QuickCreateModal } from '../components/tickets/QuickCreateModal';
import { TicketDetailModal } from '../components/tickets/TicketDetailModal';
import { KanbanCalendarView } from '../components/kanban/KanbanCalendarView';
import { useAuth } from '../context/AuthContext';
import { useProject } from '../context/ProjectContext';
import { formatShortDate, isTicketOverdue, TICKET_TYPES } from '../utils/formatters';
import { isUserAssigned } from '../utils/permissions';
import { api } from '../services/api';
import './KanbanBoardPage.css';

const COLUMNS = [
  {
    key: 'TODO',
    label: 'TODO',
    subtitle: 'Waiting for development',
    dotColor: '#98A2B3',
  },
  {
    key: 'IN PROGRESS',
    label: 'IN PROGRESS',
    subtitle: 'Development underway',
    dotColor: '#063E9E',
  },
  {
    key: 'DONE',
    label: 'DONE',
    subtitle: 'Ready for QA testing',
    dotColor: '#E59A32',
  },
  {
    key: 'VERIFIED',
    label: 'VERIFIED',
    subtitle: 'Passed tester review',
    dotColor: '#16A36A',
  },
];

function formatCardMetaRight(ticket) {
  const files = ticket.attachments?.length || 0;
  const replies = ticket.replyCount ?? 1;
  const parts = [];
  if (files > 0) parts.push(`${files} ${files === 1 ? 'file' : 'files'}`);
  parts.push(`${replies} ${replies === 1 ? 'reply' : 'replies'}`);
  return parts.join(' · ');
}

export function KanbanBoardPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { activeProjectId, projectModules, capabilities } = useProject();
  const abortRef = useRef(null);

  const [tickets, setTickets] = useState([]);
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [draggedId, setDraggedId] = useState(null);
  const [dragOverCol, setDragOverCol] = useState(null);
  const [quickCreateOpen, setQuickCreateOpen] = useState(false);
  const [selectedTicket, setSelectedTicket] = useState(null);
  const [viewMode, setViewMode] = useState('board'); // 'board' | 'calendar'

  const [search, setSearch] = useState('');
  const [assignee, setAssignee] = useState('ALL');
  const [priority, setPriority] = useState('ALL');
  const [ticketType, setTicketType] = useState('ALL');
  const [moduleName, setModuleName] = useState('ALL');
  const [sort, setSort] = useState('newest');

  const fetchBoard = useCallback(async () => {
    if (!activeProjectId) {
      setTickets([]);
      setUsers([]);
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
      const [ticketRes, usersRes] = await Promise.all([
        api.getTickets(
          {
            search,
            assignee,
            priority,
            type: ticketType,
            module: moduleName,
            sort,
            limit: 100,
          },
          { signal: controller.signal }
        ),
        api.getUsers({ projectId: activeProjectId }, { signal: controller.signal }),
      ]);
      if (controller.signal.aborted) return;
      setTickets(ticketRes.tickets || []);
      setUsers(usersRes.users || []);
    } catch (err) {
      if (err.name === 'AbortError' || controller.signal.aborted) return;
      setError(err.message || 'Unable to load Kanban board.');
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
      }
    }
  }, [activeProjectId, search, assignee, priority, ticketType, moduleName, sort]);

  useEffect(() => {
    setTickets([]);
    setUsers([]);
    setSelectedTicket(null);
    setQuickCreateOpen(false);
    setDraggedId(null);
    setAssignee('ALL');
    setModuleName('ALL');
  }, [activeProjectId]);

  useEffect(() => {
    fetchBoard();
    return () => {
      if (abortRef.current) {
        abortRef.current.abort();
      }
    };
  }, [fetchBoard]);

  const grouped = useMemo(() => {
    const map = { TODO: [], 'IN PROGRESS': [], DONE: [], VERIFIED: [] };
    tickets.forEach((t) => {
      if (map[t.status]) map[t.status].push(t);
    });
    return map;
  }, [tickets]);

  const handleDrop = async (targetStatus) => {
    setDragOverCol(null);
    if (!draggedId) return;
    const moving = tickets.find((t) => t._id === draggedId);
    setDraggedId(null);
    if (!moving || moving.status === targetStatus) return;

    if (!capabilities.canWriteWork) {
      setError('This project is read-only for your role or is archived.');
      return;
    }

    if (targetStatus === 'VERIFIED' && !capabilities.canVerifyQa) {
      setError('Verification restricted. Only authorized testers can verify a ticket.');
      return;
    }

    const assigned = isUserAssigned(moving, user);
    const isQaReturn =
      targetStatus === 'IN PROGRESS' &&
      (moving.status === 'DONE' || moving.status === 'VERIFIED') &&
      capabilities.canVerifyQa;

    if (targetStatus === 'DONE' && !assigned) {
      setError('Only assigned team members can complete this task.');
      return;
    }

    if (targetStatus === 'IN PROGRESS' && !assigned && !isQaReturn) {
      setError('Only assigned team members can start this task.');
      return;
    }

    if (targetStatus === 'TODO' && !assigned) {
      setError('Only assigned team members can stop or move this task.');
      return;
    }

    setError('');
    const prev = tickets;
    setTickets((curr) =>
      curr.map((t) => (t._id === moving._id ? { ...t, status: targetStatus } : t))
    );

    try {
      await api.updateTicketStatus(moving._id, targetStatus);
    } catch (err) {
      setTickets(prev);
      setError(err.message || 'Could not update ticket status.');
    }
  };

  return (
    <AppShell breadcrumb="Kanban Board">
      <div className="tolii-page-header">
        <div>
          <h1 className="tolii-page-title">Kanban Board</h1>
          <p className="tolii-page-subtitle">
            Track development and QA progress across all tickets.
          </p>
        </div>
        <div className="tolii-page-actions">
          <div className="tolii-view-switcher" role="group" aria-label="Kanban view mode">
            <button
              type="button"
              className={`tolii-view-switcher__btn ${viewMode === 'board' ? 'is-active' : ''}`}
              onClick={() => setViewMode('board')}
            >
              Board
            </button>
            <button
              type="button"
              className={`tolii-view-switcher__btn ${viewMode === 'calendar' ? 'is-active' : ''}`}
              onClick={() => setViewMode('calendar')}
            >
              Calendar
            </button>
          </div>
          {capabilities.canWriteWork && (
            <Button variant="primary" size="md" onClick={() => navigate('/tickets/new')}>
              + Create Ticket
            </Button>
          )}
        </div>
      </div>

      {/* Filter Toolbar */}
      <Card padding="sm" className="tolii-kanban-toolbar">
        <div className="tolii-kanban-toolbar__row">
          <div className="tolii-kanban-toolbar__search">
            <Input
              icon={<SearchIcon size={14} />}
              placeholder="Search board"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <Select
            compact
            value={assignee}
            onChange={(e) => setAssignee(e.target.value)}
            options={[
              { value: 'ALL', label: 'Assignee' },
              ...users.map((u) => ({ value: u._id, label: u.name })),
            ]}
          />
          <Select
            compact
            value={priority}
            onChange={(e) => setPriority(e.target.value)}
            options={[
              { value: 'ALL', label: 'Priority' },
              { value: 'CRITICAL', label: 'Critical' },
              { value: 'HIGH', label: 'High' },
              { value: 'MEDIUM', label: 'Medium' },
              { value: 'LOW', label: 'Low' },
            ]}
          />
          <Select
            compact
            value={ticketType}
            onChange={(e) => setTicketType(e.target.value)}
            options={[
              { value: 'ALL', label: 'Ticket type' },
              ...TICKET_TYPES,
            ]}
          />
          <Select
            compact
            value={moduleName}
            onChange={(e) => setModuleName(e.target.value)}
            options={[
              { value: 'ALL', label: 'Module' },
              ...projectModules,
            ]}
          />
          <Select
            compact
            value={sort}
            onChange={(e) => setSort(e.target.value)}
            options={[
              { value: 'newest', label: 'Sort: Newest' },
              { value: 'oldest', label: 'Sort: Oldest' },
              { value: 'deadline', label: 'Sort: Deadline' },
              { value: 'priority', label: 'Sort: Priority' },
            ]}
          />
        </div>
      </Card>

      {/* QA Handoff Banner */}
      <div className="tolii-qa-banner">
        <span className="tolii-qa-banner__tag">QA HANDOFF</span>
        <span className="tolii-qa-banner__text">
          DONE means ready for QA. Only authorized testers can verify a ticket; failed QA returns it to In Progress.
        </span>
      </div>

      {error && <div className="tolii-error-banner">{error}</div>}

      {viewMode === 'calendar' ? (
        loading && tickets.length === 0 ? (
          <Card>
            <div className="tolii-state-message">Loading calendar tickets...</div>
          </Card>
        ) : (
          <KanbanCalendarView tickets={tickets} onTicketUpdated={fetchBoard} />
        )
      ) : loading && tickets.length === 0 ? (
        <Card>
          <div className="tolii-state-message">Loading board tickets...</div>
        </Card>
      ) : (
        <div className="tolii-kanban-grid">
          {COLUMNS.map((col) => {
            const colTickets = grouped[col.key] || [];
            const isOver = dragOverCol === col.key;
            return (
              <div
                key={col.key}
                className={`tolii-kanban-col ${isOver ? 'tolii-kanban-col--dragover' : ''}`}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOverCol(col.key);
                }}
                onDragLeave={() => setDragOverCol(null)}
                onDrop={() => handleDrop(col.key)}
              >
                <div className="tolii-kanban-col__header">
                  <div className="tolii-kanban-col__title-row">
                    <span className="tolii-kanban-col__title-left">
                      <span
                        className="tolii-dot"
                        style={{ backgroundColor: col.dotColor }}
                      />
                      <span>{col.label}</span>
                    </span>
                    <span className="tolii-kanban-col__count">
                      {String(colTickets.length).padStart(2, '0')}
                    </span>
                  </div>
                  <div className="tolii-kanban-col__sub">{col.subtitle}</div>
                </div>

                <div className="tolii-kanban-col__cards">
                  {colTickets.map((t) => {
                    const primaryAssignee = t.assignees?.[0];
                    const overdue = isTicketOverdue(t);
                    const canMoveCard =
                      capabilities.canWriteWork &&
                      (isUserAssigned(t, user) ||
                        ((t.status === 'DONE' || t.status === 'VERIFIED') &&
                          capabilities.canVerifyQa));
                    return (
                      <div
                        key={t._id}
                        draggable={canMoveCard}
                        onDragStart={() => setDraggedId(t._id)}
                        onDragEnd={() => {
                          setDraggedId(null);
                          setDragOverCol(null);
                        }}
                        onClick={() =>
                          navigate(`/tickets/${t.ticketId}`, {
                            state: { from: 'board', fromPath: '/kanban' },
                          })
                        }
                        className="tolii-kanban-card"
                      >
                        <div className="tolii-kanban-card__top">
                          <span className="tolii-ticket-id">{t.ticketId}</span>
                          <span className="tolii-kanban-card__grip" aria-hidden="true">
                            <GripIcon size={13} />
                          </span>
                        </div>

                        <div className="tolii-kanban-card__title">{t.title}</div>

                        {(t.parent || (t.children && t.children.length > 0)) && (
                          <div className="tolii-kanban-card__hierarchy">
                            {t.parent && <span>↳ {t.parent.ticketId}</span>}
                            {t.children && t.children.length > 0 && (
                              <span>
                                {t.children.filter((c) => c.status === 'DONE' || c.status === 'VERIFIED').length}/
                                {t.children.length} children
                              </span>
                            )}
                          </div>
                        )}

                        <div className="tolii-kanban-card__meta">
                          <span className="tolii-kanban-card__module">
                            {t.type} · {t.module}
                          </span>
                          <PriorityBadge priority={t.priority} />
                        </div>

                        <div className="tolii-kanban-card__footer">
                          <div className="tolii-kanban-card__due-group">
                            {primaryAssignee && (
                              <Avatar
                                initial={primaryAssignee.avatarInitial}
                                tone={primaryAssignee.avatarTone}
                                src={primaryAssignee.avatarUrl}
                                size="sm"
                              />
                            )}
                            <span
                              className={`tolii-kanban-card__date ${
                                overdue ? 'tolii-kanban-card__date--overdue' : ''
                              }`}
                            >
                              {formatShortDate(t.deadline)}
                            </span>
                          </div>
                          <span className="tolii-kanban-card__replies">
                            {formatCardMetaRight(t)}
                          </span>
                        </div>
                      </div>
                    );
                  })}

                  {col.key === 'TODO' && capabilities.canWriteWork && (
                    <button
                      type="button"
                      className="tolii-kanban-add-btn"
                      onClick={() => setQuickCreateOpen(true)}
                    >
                      + Add ticket
                    </button>
                  )}

                  {col.key === 'DONE' && !capabilities.canVerifyQa && (
                    <div className="tolii-verification-restricted">
                      <div className="tolii-verification-restricted__title">
                        Verification restricted
                      </div>
                      <div className="tolii-verification-restricted__sub">
                        Open as an authorized tester to verify.
                      </div>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <QuickCreateModal
        open={quickCreateOpen}
        onClose={() => setQuickCreateOpen(false)}
        onCreated={fetchBoard}
      />

      <TicketDetailModal
        ticket={selectedTicket}
        open={Boolean(selectedTicket)}
        onClose={() => setSelectedTicket(null)}
        onUpdated={(updated) => {
          setSelectedTicket(updated);
          fetchBoard();
        }}
      />
    </AppShell>
  );
}
