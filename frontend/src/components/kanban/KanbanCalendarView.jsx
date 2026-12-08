import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Card } from '../ui/Card';
import { Button } from '../ui/Button';
import { Select } from '../ui/Select';
import { Avatar } from '../ui/Avatar';
import { StatusBadge, PriorityBadge } from '../ui/Badge';
import { useAuth } from '../../context/AuthContext';
import { isTicketOverdue, TICKET_TYPES } from '../../utils/formatters';
import { hasRole, isUserAssigned } from '../../utils/permissions';
import { api } from '../../services/api';
import './KanbanCalendarView.css';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function toUtcDateKey(dateValue) {
  if (!dateValue) return null;
  const d = new Date(dateValue);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 10);
}

function toLocalDateKey(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function startOfWeek(date) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  d.setDate(d.getDate() - d.getDay());
  return d;
}

function formatRangeLabel(mode, anchorDate) {
  if (mode === 'week') {
    const start = startOfWeek(anchorDate);
    const end = new Date(start);
    end.setDate(start.getDate() + 6);
    const sLabel = start.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    const eLabel = end.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
    return `${sLabel} – ${eLabel}`;
  }
  return anchorDate.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
}

export function KanbanCalendarView({ tickets = [], onTicketUpdated }) {
  const navigate = useNavigate();
  const { user } = useAuth();

  const [calMode, setCalMode] = useState('month'); // 'month' | 'week'
  const [anchorDate, setAnchorDate] = useState(() => new Date());
  const [scopeFilter, setScopeFilter] = useState('ALL'); // 'ALL' | 'MINE'
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [editingTicketId, setEditingTicketId] = useState(null);
  const [editingDateValue, setEditingDateValue] = useState('');
  const [savingDate, setSavingDate] = useState(false);
  const [calError, setCalError] = useState('');

  const canEditDueDate = (ticket) => {
    if (!user || !ticket) return false;
    const isReporter =
      String(ticket.reporter?._id || ticket.reporter?.id || '') ===
      String(user._id || user.id || '');
    return isUserAssigned(ticket, user) || isReporter || hasRole(user, 'Administrator');
  };

  const filteredTickets = useMemo(() => {
    return tickets.filter((t) => {
      if (scopeFilter === 'MINE' && !isUserAssigned(t, user)) return false;
      if (typeFilter !== 'ALL' && t.type !== typeFilter) return false;
      if (statusFilter !== 'ALL' && t.status !== statusFilter) return false;
      return true;
    });
  }, [tickets, scopeFilter, typeFilter, statusFilter, user]);

  const { scheduledByDate, unscheduledTickets } = useMemo(() => {
    const map = {};
    const unscheduled = [];
    filteredTickets.forEach((t) => {
      const key = toUtcDateKey(t.deadline);
      if (!key) {
        unscheduled.push(t);
      } else {
        if (!map[key]) map[key] = [];
        map[key].push(t);
      }
    });
    return { scheduledByDate: map, unscheduledTickets: unscheduled };
  }, [filteredTickets]);

  const days = useMemo(() => {
    if (calMode === 'week') {
      const start = startOfWeek(anchorDate);
      return Array.from({ length: 7 }, (_, i) => {
        const d = new Date(start);
        d.setDate(start.getDate() + i);
        return d;
      });
    }
    const year = anchorDate.getFullYear();
    const month = anchorDate.getMonth();
    const firstOfMonth = new Date(year, month, 1);
    const gridStart = startOfWeek(firstOfMonth);
    return Array.from({ length: 42 }, (_, i) => {
      const d = new Date(gridStart);
      d.setDate(gridStart.getDate() + i);
      return d;
    });
  }, [calMode, anchorDate]);

  const todayKey = toLocalDateKey(new Date());

  const handlePrev = () => {
    setAnchorDate((prev) => {
      const d = new Date(prev);
      if (calMode === 'week') d.setDate(d.getDate() - 7);
      else d.setMonth(d.getMonth() - 1);
      return d;
    });
  };

  const handleNext = () => {
    setAnchorDate((prev) => {
      const d = new Date(prev);
      if (calMode === 'week') d.setDate(d.getDate() + 7);
      else d.setMonth(d.getMonth() + 1);
      return d;
    });
  };

  const handleToday = () => {
    setAnchorDate(new Date());
  };

  const handleSaveDueDate = async (ticket) => {
    setSavingDate(true);
    setCalError('');
    try {
      await api.updateTicket(ticket._id, {
        deadline: editingDateValue || null,
      });
      setEditingTicketId(null);
      setEditingDateValue('');
      onTicketUpdated?.();
    } catch (err) {
      setCalError(err.message || 'Could not update due date.');
    } finally {
      setSavingDate(false);
    }
  };

  return (
    <div className="tolii-cal-wrap">
      {/* Calendar Controls & Filters */}
      <Card padding="sm" className="tolii-cal-toolbar">
        <div className="tolii-cal-toolbar__left">
          <div className="tolii-cal-nav">
            <Button variant="secondary" size="sm" onClick={handlePrev} aria-label="Previous period">
              ‹
            </Button>
            <Button variant="secondary" size="sm" onClick={handleToday}>
              Today
            </Button>
            <Button variant="secondary" size="sm" onClick={handleNext} aria-label="Next period">
              ›
            </Button>
          </div>
          <h2 className="tolii-cal-period">{formatRangeLabel(calMode, anchorDate)}</h2>
        </div>

        <div className="tolii-cal-toolbar__right">
          <div className="tolii-cal-seg" role="group" aria-label="Task scope">
            <button
              type="button"
              className={`tolii-cal-seg__btn ${scopeFilter === 'ALL' ? 'is-active' : ''}`}
              onClick={() => setScopeFilter('ALL')}
            >
              All team tasks
            </button>
            <button
              type="button"
              className={`tolii-cal-seg__btn ${scopeFilter === 'MINE' ? 'is-active' : ''}`}
              onClick={() => setScopeFilter('MINE')}
            >
              My tasks
            </button>
          </div>

          <Select
            compact
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            options={[{ value: 'ALL', label: 'Issue type' }, ...TICKET_TYPES]}
          />

          <Select
            compact
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            options={[
              { value: 'ALL', label: 'Status' },
              'TODO',
              'IN PROGRESS',
              'DONE',
              'VERIFIED',
            ]}
          />

          <div className="tolii-cal-seg" role="group" aria-label="Calendar granularity">
            <button
              type="button"
              className={`tolii-cal-seg__btn ${calMode === 'week' ? 'is-active' : ''}`}
              onClick={() => setCalMode('week')}
            >
              Week
            </button>
            <button
              type="button"
              className={`tolii-cal-seg__btn ${calMode === 'month' ? 'is-active' : ''}`}
              onClick={() => setCalMode('month')}
            >
              Month
            </button>
          </div>
        </div>
      </Card>

      {calError && <div className="tolii-error-banner">{calError}</div>}

      {/* Calendar Grid */}
      <Card padding="none" className="tolii-cal-card">
        <div className="tolii-cal-scroll">
          <div className={`tolii-cal-grid ${calMode === 'week' ? 'tolii-cal-grid--week' : ''}`}>
            {WEEKDAYS.map((dayName) => (
              <div key={dayName} className="tolii-cal-weekday">
                {dayName}
              </div>
            ))}

            {days.map((day) => {
              const key = toLocalDateKey(day);
              const isToday = key === todayKey;
              const isOutsideMonth =
                calMode === 'month' && day.getMonth() !== anchorDate.getMonth();
              const dayTickets = scheduledByDate[key] || [];

              return (
                <div
                  key={key}
                  className={`tolii-cal-cell ${isToday ? 'is-today' : ''} ${
                    isOutsideMonth ? 'is-outside' : ''
                  }`}
                >
                  <div className="tolii-cal-cell__head">
                    <span className={`tolii-cal-daynum ${isToday ? 'is-today' : ''}`}>
                      {day.getDate()}
                    </span>
                    {dayTickets.length > 0 && (
                      <span className="tolii-cal-daycount">{dayTickets.length}</span>
                    )}
                  </div>

                  <div className="tolii-cal-cell__items">
                    {dayTickets.map((t) => {
                      const overdue = isTicketOverdue(t);
                      const primaryAssignee = t.assignees?.[0];
                      const editable = canEditDueDate(t);
                      const isEditing = editingTicketId === t._id;

                      return (
                        <div
                          key={t._id}
                          className={`tolii-cal-ticket ${overdue ? 'is-overdue' : ''}`}
                          onClick={() =>
                            navigate(`/tickets/${t.ticketId}`, {
                              state: { from: 'board', fromPath: '/kanban' },
                            })
                          }
                          role="button"
                          tabIndex={0}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              navigate(`/tickets/${t.ticketId}`, {
                                state: { from: 'board', fromPath: '/kanban' },
                              });
                            }
                          }}
                        >
                          <div className="tolii-cal-ticket__top">
                            <span className="tolii-ticket-id">{t.ticketId}</span>
                            {overdue && <span className="tolii-cal-overdue-tag">Overdue</span>}
                          </div>
                          <div className="tolii-cal-ticket__title">{t.title}</div>
                          <div className="tolii-cal-ticket__meta">
                            <span>{t.type}</span>
                            <div className="tolii-cal-ticket__right">
                              {primaryAssignee && (
                                <Avatar
                                  initial={primaryAssignee.avatarInitial}
                                  tone={primaryAssignee.avatarTone}
                                  size="sm"
                                />
                              )}
                              {editable && (
                                <button
                                  type="button"
                                  className="tolii-cal-date-btn"
                                  title="Change due date"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setEditingTicketId(isEditing ? null : t._id);
                                    setEditingDateValue(toUtcDateKey(t.deadline) || '');
                                  }}
                                >
                                  ✎
                                </button>
                              )}
                            </div>
                          </div>

                          {isEditing && (
                            <div
                              className="tolii-cal-date-editor"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <input
                                type="date"
                                value={editingDateValue}
                                onChange={(e) => setEditingDateValue(e.target.value)}
                                className="tolii-cal-date-input"
                              />
                              <Button
                                type="button"
                                size="sm"
                                variant="primary"
                                loading={savingDate}
                                onClick={() => handleSaveDueDate(t)}
                              >
                                Save
                              </Button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </Card>

      {/* Unscheduled Tickets (No invented dates) */}
      <Card className="tolii-cal-unscheduled">
        <div className="tolii-cal-unscheduled__head">
          <div>
            <h3 className="tolii-cal-unscheduled__title">
              Unscheduled ({unscheduledTickets.length})
            </h3>
            <p className="tolii-cal-unscheduled__sub">
              Tickets without a due date are listed here instead of using artificial dates.
            </p>
          </div>
        </div>

        {unscheduledTickets.length === 0 ? (
          <div className="tolii-detail-empty-note">All matching tickets have due dates.</div>
        ) : (
          <div className="tolii-cal-unscheduled__list">
            {unscheduledTickets.map((t) => {
              const editable = canEditDueDate(t);
              const isEditing = editingTicketId === t._id;
              return (
                <div key={t._id} className="tolii-cal-unscheduled__row">
                  <div
                    className="tolii-cal-unscheduled__info"
                    onClick={() =>
                      navigate(`/tickets/${t.ticketId}`, {
                        state: { from: 'board', fromPath: '/kanban' },
                      })
                    }
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        navigate(`/tickets/${t.ticketId}`, {
                          state: { from: 'board', fromPath: '/kanban' },
                        });
                      }
                    }}
                  >
                    <span className="tolii-ticket-id">{t.ticketId}</span>
                    <span className="tolii-detail-type">{t.type}</span>
                    <span className="tolii-cal-unscheduled__name">{t.title}</span>
                  </div>
                  <div className="tolii-cal-unscheduled__actions">
                    <PriorityBadge priority={t.priority} />
                    <StatusBadge status={t.status} />
                    {editable && !isEditing && (
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          setEditingTicketId(t._id);
                          setEditingDateValue('');
                        }}
                      >
                        Set due date
                      </Button>
                    )}
                    {isEditing && (
                      <div className="tolii-cal-date-editor-inline">
                        <input
                          type="date"
                          value={editingDateValue}
                          onChange={(e) => setEditingDateValue(e.target.value)}
                          className="tolii-cal-date-input"
                        />
                        <Button
                          type="button"
                          size="sm"
                          variant="primary"
                          loading={savingDate}
                          onClick={() => handleSaveDueDate(t)}
                        >
                          Save
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          onClick={() => setEditingTicketId(null)}
                        >
                          Cancel
                        </Button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>
    </div>
  );
}
