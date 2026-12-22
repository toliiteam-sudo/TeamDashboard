import React, { useEffect, useState, useCallback, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { AppShell } from '../components/layout/AppShell';
import { Card } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { Select } from '../components/ui/Select';
import { Avatar } from '../components/ui/Avatar';
import { StatusBadge, PriorityBadge } from '../components/ui/Badge';
import { SearchIcon } from '../components/ui/Icons';
import { TicketDetailModal } from '../components/tickets/TicketDetailModal';
import { useProject } from '../context/ProjectContext';
import { formatShortDate, isTicketOverdue, TICKET_TYPES } from '../utils/formatters';
import { api } from '../services/api';
import './AllTicketsPage.css';

export function AllTicketsPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { activeProjectId, projectModules, capabilities } = useProject();
  const abortRef = useRef(null);

  const [tickets, setTickets] = useState([]);
  const [users, setUsers] = useState([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selectedTicket, setSelectedTicket] = useState(null);

  const [search, setSearch] = useState(searchParams.get('search') || '');
  const [savedView, setSavedView] = useState(searchParams.get('view') || 'all');
  const [sort, setSort] = useState('newest');
  const [status, setStatus] = useState(
    searchParams.get('status') || (searchParams.get('view') === 'drafts' ? 'DRAFT' : 'ALL')
  );
  const [priority, setPriority] = useState(searchParams.get('priority') || 'ALL');
  const [ticketType, setTicketType] = useState(searchParams.get('type') || 'ALL');
  const [assignee, setAssignee] = useState(searchParams.get('assignee') || 'ALL');
  const [reporter, setReporter] = useState(searchParams.get('reporter') || 'ALL');
  const [moduleName, setModuleName] = useState(searchParams.get('module') || 'ALL');
  const [deadlineFilter, setDeadlineFilter] = useState(searchParams.get('deadline') || 'ALL');
  const [createdDate, setCreatedDate] = useState('ALL');

  useEffect(() => {
    const q = searchParams.get('search');
    if (q !== null) setSearch(q);
    const st = searchParams.get('status');
    if (st !== null) setStatus(st);
    const asg = searchParams.get('assignee');
    if (asg !== null) setAssignee(asg);
    const dl = searchParams.get('deadline');
    if (dl !== null) setDeadlineFilter(dl);
    const v = searchParams.get('view');
    if (v === 'drafts') {
      setSavedView('drafts');
      setStatus('DRAFT');
    }
  }, [searchParams]);

  const fetchTickets = useCallback(async () => {
    if (!activeProjectId) {
      setTickets([]);
      setUsers([]);
      setTotal(0);
      setTotalPages(1);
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
      const [res, userRes] = await Promise.all([
        api.getTickets(
          {
            search,
            sort,
            status,
            priority,
            type: ticketType,
            assignee,
            reporter,
            module: moduleName,
            deadline: deadlineFilter,
            createdDate,
            includeDrafts: status === 'DRAFT' || savedView === 'drafts' ? 'true' : 'false',
            page,
            limit: 10,
          },
          { signal: controller.signal }
        ),
        api.getUsers({ projectId: activeProjectId }, { signal: controller.signal }),
      ]);
      if (controller.signal.aborted) return;
      setTickets(res.tickets || []);
      setTotal(res.total || 0);
      setTotalPages(res.totalPages || 1);
      setUsers(userRes.users || []);
    } catch (err) {
      if (err.name === 'AbortError' || controller.signal.aborted) return;
      setError(err.message || 'Failed to load tickets.');
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
      }
    }
  }, [
    activeProjectId,
    search,
    sort,
    status,
    priority,
    ticketType,
    assignee,
    reporter,
    moduleName,
    deadlineFilter,
    createdDate,
    page,
  ]);

  useEffect(() => {
    setTickets([]);
    setUsers([]);
    setSelectedTicket(null);
    setPage(1);
    setAssignee('ALL');
    setReporter('ALL');
    setModuleName('ALL');
  }, [activeProjectId]);

  useEffect(() => {
    fetchTickets();
    return () => {
      if (abortRef.current) {
        abortRef.current.abort();
      }
    };
  }, [fetchTickets]);

  const handleSavedView = (val) => {
    setSavedView(val);
    setPage(1);
    if (val === 'all') {
      setStatus('ALL');
      setPriority('ALL');
      setDeadlineFilter('ALL');
    } else if (val === 'qa') {
      setStatus('DONE');
      setPriority('ALL');
      setDeadlineFilter('ALL');
    } else if (val === 'overdue') {
      setStatus('ALL');
      setPriority('ALL');
      setDeadlineFilter('overdue');
    } else if (val === 'critical') {
      setStatus('ALL');
      setPriority('CRITICAL');
      setDeadlineFilter('ALL');
    } else if (val === 'drafts') {
      setStatus('DRAFT');
      setPriority('ALL');
      setDeadlineFilter('ALL');
    }
  };

  const handleClearFilters = () => {
    setSearch('');
    setSavedView('all');
    setSort('newest');
    setStatus('ALL');
    setPriority('ALL');
    setTicketType('ALL');
    setAssignee('ALL');
    setReporter('ALL');
    setModuleName('ALL');
    setDeadlineFilter('ALL');
    setCreatedDate('ALL');
    setPage(1);
  };

  const startIdx = total === 0 ? 0 : (page - 1) * 10 + 1;
  const endIdx = Math.min(total, page * 10);

  const isLoadingView = loading;
  const isEmptyView = !isLoadingView && tickets.length === 0;

  return (
    <AppShell breadcrumb="All Tickets">
      <div className="tolii-page-header">
        <div>
          <h1 className="tolii-page-title">All Tickets</h1>
          <p className="tolii-page-subtitle">
            Browse and manage all development and QA tickets.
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

      {/* Filters Card */}
      <Card padding="sm" className="tolii-tickets-filters">
        <div className="tolii-tickets-filters__top">
          <div className="tolii-tickets-filters__search">
            <Input
              icon={<SearchIcon size={14} />}
              placeholder="Search ID, title, assignee, type, or status"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
            />
          </div>
          <Select
            compact
            value={savedView}
            onChange={(e) => handleSavedView(e.target.value)}
            options={[
              { value: 'all', label: 'Saved views' },
              { value: 'qa', label: 'Ready for QA' },
              { value: 'overdue', label: 'Overdue tickets' },
              { value: 'critical', label: 'Critical priority' },
              { value: 'drafts', label: 'Saved drafts' },
            ]}
          />
          <Select
            compact
            value={sort}
            onChange={(e) => {
              setSort(e.target.value);
              setPage(1);
            }}
            options={[
              { value: 'newest', label: 'Sort: Newest' },
              { value: 'oldest', label: 'Sort: Oldest' },
              { value: 'deadline', label: 'Sort: Deadline' },
              { value: 'priority', label: 'Sort: Priority' },
            ]}
          />
        </div>

        <div className="tolii-tickets-filters__row2">
          <Select
            compact
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
            options={[
              { value: 'ALL', label: 'Status' },
              'TODO',
              'IN PROGRESS',
              'DONE',
              'VERIFIED',
              'DRAFT',
            ]}
          />
          <Select
            compact
            value={priority}
            onChange={(e) => {
              setPriority(e.target.value);
              setPage(1);
            }}
            options={[
              { value: 'ALL', label: 'Priority' },
              { value: 'LOW', label: 'Low' },
              { value: 'MEDIUM', label: 'Medium' },
              { value: 'HIGH', label: 'High' },
              { value: 'CRITICAL', label: 'Critical' },
            ]}
          />
          <Select
            compact
            value={ticketType}
            onChange={(e) => {
              setTicketType(e.target.value);
              setPage(1);
            }}
            options={[
              { value: 'ALL', label: 'Ticket type' },
              ...TICKET_TYPES,
            ]}
          />
          <Select
            compact
            value={assignee}
            onChange={(e) => {
              setAssignee(e.target.value);
              setPage(1);
            }}
            options={[
              { value: 'ALL', label: 'Assignee' },
              ...users.map((u) => ({ value: u._id, label: u.name })),
            ]}
          />
          <Select
            compact
            value={reporter}
            onChange={(e) => {
              setReporter(e.target.value);
              setPage(1);
            }}
            options={[
              { value: 'ALL', label: 'Reporter' },
              ...users.map((u) => ({ value: u._id, label: u.name })),
            ]}
          />
          <Select
            compact
            value={moduleName}
            onChange={(e) => {
              setModuleName(e.target.value);
              setPage(1);
            }}
            options={[
              { value: 'ALL', label: 'Module' },
              ...projectModules,
            ]}
          />
          <Select
            compact
            value={deadlineFilter}
            onChange={(e) => {
              setDeadlineFilter(e.target.value);
              setPage(1);
            }}
            options={[
              { value: 'ALL', label: 'Deadline' },
              { value: 'today', label: 'Due Today' },
              { value: 'overdue', label: 'Overdue' },
              { value: 'upcoming', label: 'Upcoming' },
            ]}
          />
          <Select
            compact
            value={createdDate}
            onChange={(e) => {
              setCreatedDate(e.target.value);
              setPage(1);
            }}
            options={[
              { value: 'ALL', label: 'Created date' },
              { value: 'today', label: 'Today' },
              { value: 'week', label: 'Past 7 days' },
            ]}
          />
          <Button variant="secondary" size="sm" onClick={handleClearFilters}>
            Clear filters
          </Button>
        </div>
      </Card>

      {error && <div className="tolii-error-banner">{error}</div>}

      {/* Table Card */}
      <Card padding="none" className="tolii-tickets-table-card">
        <div className="tolii-table-scroll">
          <table className="tolii-tickets-table">
            <thead>
              <tr>
                <th>Ticket ID</th>
                <th>Title</th>
                <th>Type</th>
                <th>Priority</th>
                <th>Status</th>
                <th>Assignee</th>
                <th>Reporter</th>
                <th>Deadline</th>
                <th>Updated</th>
              </tr>
            </thead>
            <tbody>
              {isLoadingView ? (
                Array.from({ length: 5 }).map((_, idx) => (
                  <tr key={idx} className="tolii-skeleton-row">
                    <td colSpan={9}>
                      <div className="tolii-skeleton-bar" />
                    </td>
                  </tr>
                ))
              ) : isEmptyView ? (
                <tr>
                  <td colSpan={9}>
                    <div className="tolii-table-empty">
                      <div className="tolii-table-empty__title">No matching tickets</div>
                      <div className="tolii-table-empty__sub">
                        Adjust your search or clear active filters to view workspace tickets.
                      </div>
                    </div>
                  </td>
                </tr>
              ) : (
                tickets.map((t) => {
                  const primaryAssignee = t.assignees?.[0];
                  const overdue = isTicketOverdue(t);
                  return (
                    <tr
                      key={t._id}
                      onClick={() =>
                        navigate(`/tickets/${t.ticketId}`, {
                          state: {
                            from: 'tickets',
                            fromPath: `/tickets${searchParams.toString() ? `?${searchParams.toString()}` : ''}`,
                          },
                        })
                      }
                    >
                      <td>
                        <span className="tolii-ticket-id">{t.ticketId}</span>
                      </td>
                      <td className="tolii-tickets-table__title">{t.title}</td>
                      <td className="tolii-tickets-table__muted">{t.type}</td>
                      <td>
                        <PriorityBadge priority={t.priority} />
                      </td>
                      <td>
                        <StatusBadge status={t.status} />
                      </td>
                      <td>
                        {primaryAssignee ? (
                          <div className="tolii-table-user">
                            <Avatar
                              initial={primaryAssignee.avatarInitial}
                              tone={primaryAssignee.avatarTone}
                              src={primaryAssignee.avatarUrl}
                              size="sm"
                            />
                            <span>{primaryAssignee.name}</span>
                          </div>
                        ) : (
                          <span className="tolii-tickets-table__muted">—</span>
                        )}
                      </td>
                      <td>
                        {t.reporter ? (
                          <div className="tolii-table-user">
                            <Avatar
                              initial={t.reporter.avatarInitial}
                              tone={t.reporter.avatarTone}
                              src={t.reporter.avatarUrl}
                              size="sm"
                            />
                            <span>{t.reporter.name}</span>
                          </div>
                        ) : (
                          <span className="tolii-tickets-table__muted">—</span>
                        )}
                      </td>
                      <td className={overdue ? 'tolii-tickets-table__overdue' : 'tolii-tickets-table__muted'}>
                        {formatShortDate(t.deadline)}
                      </td>
                      <td className="tolii-tickets-table__muted">
                        {formatShortDate(t.updatedAt)}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <div className="tolii-tickets-footer">
          <div className="tolii-tickets-footer__count">
            Showing {startIdx}–{endIdx} of {total} tickets
          </div>

          <div className="tolii-tickets-footer__right">
            <div className="tolii-pagination">
              <button
                type="button"
                className="tolii-page-btn"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                aria-label="Previous page"
              >
                ‹
              </button>
              {Array.from({ length: totalPages }).map((_, idx) => {
                const pageNum = idx + 1;
                return (
                  <button
                    key={pageNum}
                    type="button"
                    className={`tolii-page-btn ${
                      page === pageNum ? 'tolii-page-btn--active' : ''
                    }`}
                    onClick={() => setPage(pageNum)}
                  >
                    {pageNum}
                  </button>
                );
              })}
              <button
                type="button"
                className="tolii-page-btn"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                aria-label="Next page"
              >
                ›
              </button>
            </div>
          </div>
        </div>
      </Card>

      <TicketDetailModal
        ticket={selectedTicket}
        open={Boolean(selectedTicket)}
        onClose={() => setSelectedTicket(null)}
        onUpdated={(updated) => {
          setSelectedTicket(updated);
          fetchTickets();
        }}
      />
    </AppShell>
  );
}
