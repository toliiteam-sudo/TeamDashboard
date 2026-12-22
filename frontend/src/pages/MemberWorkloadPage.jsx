import React, { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { AppShell } from '../components/layout/AppShell';
import { Card } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Select } from '../components/ui/Select';
import { Avatar } from '../components/ui/Avatar';
import { PriorityBadge, StatusBadge } from '../components/ui/Badge';
import { WorkloadOverviewCard } from '../components/team/WorkloadOverviewCard';
import { useProject } from '../context/ProjectContext';
import { formatShortDate } from '../utils/formatters';
import { api } from '../services/api';
import './MemberWorkloadPage.css';

export function MemberWorkloadPage() {
  const { memberId } = useParams();
  const navigate = useNavigate();
  const { activeProjectId } = useProject();
  const abortRef = useRef(null);

  const [members, setMembers] = useState([]);
  const [tickets, setTickets] = useState([]);
  const [totalTickets, setTotalTickets] = useState(0);
  const [memberFilter, setMemberFilter] = useState(memberId || 'ALL');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (memberId) setMemberFilter(memberId);
  }, [memberId]);

  const loadData = useCallback(async () => {
    if (!activeProjectId) {
      setMembers([]);
      setTickets([]);
      setTotalTickets(0);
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
      const res = await api.getTeamOverview({ signal: controller.signal });
      if (controller.signal.aborted) return;
      setMembers(res.members || []);
      setTickets(res.tickets || []);
      setTotalTickets(res.totalTickets || 0);
    } catch (err) {
      if (err.name === 'AbortError' || controller.signal.aborted) return;
      setError(err.message || 'Unable to load member workload.');
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
      }
    }
  }, [activeProjectId]);

  useEffect(() => {
    setMembers([]);
    setTickets([]);
    loadData();
    return () => {
      if (abortRef.current) {
        abortRef.current.abort();
      }
    };
  }, [loadData]);

  const activeMember = useMemo(
    () => members.find((m) => m.user._id === memberId) || members[0],
    [members, memberId]
  );

  const filteredTickets = useMemo(() => {
    if (memberFilter === 'ALL') return tickets;
    return tickets.filter((t) =>
      (t.assignees || []).some((a) => String(a._id) === String(memberFilter))
    );
  }, [tickets, memberFilter]);

  return (
    <AppShell breadcrumb="Member Workload">
      <div className="tolii-page-header">
        <div>
          <h1 className="tolii-page-title">
            {activeMember ? `${activeMember.user.name} · Member workload` : 'Member workload'}
          </h1>
          <p className="tolii-page-subtitle">
            Team / {activeMember?.user.name || 'Member'} · Assigned development and QA work
          </p>
        </div>
        <div className="tolii-page-actions">
          <Button variant="primary" size="md" onClick={() => navigate('/team')}>
            Back to Team
          </Button>
        </div>
      </div>

      {error && <div className="tolii-error-banner">{error}</div>}

      {loading && !activeMember ? (
        <Card>
          <div className="tolii-state-message">Loading member workload...</div>
        </Card>
      ) : activeMember ? (
        <div className="tolii-team-stack">
          {/* Member Profile Summary */}
          <Card>
            <h2 className="tolii-card-title">Member profile</h2>
            <p className="tolii-card-subtitle" style={{ marginBottom: '16px' }}>
              {activeMember.user.role === 'Administrator'
                ? 'Administrator · Full workspace access'
                : `${activeMember.user.displayRole || 'Team Member / Tester'} · Authorized to verify eligible QA tickets`}
            </p>

            <div className="tolii-member-profile-stats">
              <Avatar
                initial={activeMember.user.avatarInitial}
                tone={activeMember.user.avatarTone}
                src={activeMember.user.avatarUrl}
                size="md"
              />
              <span className="tolii-member-inline-stat">
                <strong>{activeMember.stats.activeTasks}</strong> Active Tasks
              </span>
              <span className="tolii-member-inline-stat" style={{ color: '#067647' }}>
                <strong>{activeMember.stats.completedTasks}</strong> Completed Tasks
              </span>
              <span className="tolii-member-inline-stat" style={{ color: '#063E9E' }}>
                <strong>{activeMember.stats.totalTasks}</strong> Total Tasks
              </span>
              <span className="tolii-member-inline-stat">
                <strong>{activeMember.stats.inProgress}</strong> in progress
              </span>
              <span className="tolii-member-inline-stat">
                <strong>{activeMember.stats.done}</strong> done
              </span>
              <span className="tolii-member-inline-stat">
                <strong>{activeMember.stats.verified}</strong> verified
              </span>
              <span className="tolii-member-inline-stat">
                <strong>{activeMember.stats.overdue}</strong> overdue
              </span>
            </div>
          </Card>

          {/* Workload Overview */}
          <WorkloadOverviewCard
            title="Workload overview"
            subtitle={`Unique workspace tickets: ${totalTickets} · Active vs. completed workload by member`}
            rows={members}
          />

          {/* Team Tickets */}
          <Card padding="none" className="tolii-tickets-table-card">
            <div className="tolii-team-table-head">
              <div>
                <h2 className="tolii-card-title">Team tickets</h2>
                <p className="tolii-card-subtitle">Assignments and deadlines</p>
              </div>
              <div style={{ width: '165px' }}>
                <Select
                  compact
                  value={memberFilter}
                  onChange={(e) => setMemberFilter(e.target.value)}
                  options={[
                    { value: 'ALL', label: 'Filter by member' },
                    ...members.map((m) => ({
                      value: m.user._id,
                      label: m.user.name,
                    })),
                  ]}
                />
              </div>
            </div>

            <div className="tolii-table-scroll">
              <table className="tolii-tickets-table">
                <thead>
                  <tr>
                    <th>Member</th>
                    <th>Ticket ID</th>
                    <th>Ticket title</th>
                    <th>Priority</th>
                    <th>Status</th>
                    <th>Deadline</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredTickets.map((t) => {
                    const member = t.assignees?.[0];
                    return (
                      <tr
                        key={t._id}
                        onClick={() => navigate(`/tickets/${t.ticketId}`)}
                      >
                        <td>
                          {member ? (
                            <div className="tolii-table-user">
                              <Avatar
                                initial={member.avatarInitial}
                                tone={member.avatarTone}
                                src={member.avatarUrl}
                                size="sm"
                              />
                              <span>{member.name}</span>
                            </div>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td>
                          <span className="tolii-ticket-id">{t.ticketId}</span>
                        </td>
                        <td className="tolii-tickets-table__title">{t.title}</td>
                        <td>
                          <PriorityBadge priority={t.priority} />
                        </td>
                        <td>
                          <StatusBadge status={t.status} />
                        </td>
                        <td className="tolii-tickets-table__muted">
                          {formatShortDate(t.deadline)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      ) : null}
    </AppShell>
  );
}
