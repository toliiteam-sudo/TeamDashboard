import React, { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { AppShell } from '../components/layout/AppShell';
import { Card } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { Select } from '../components/ui/Select';
import { Avatar } from '../components/ui/Avatar';
import { PriorityBadge, StatusBadge } from '../components/ui/Badge';
import { Modal } from '../components/ui/Modal';
import { WorkloadOverviewCard } from '../components/team/WorkloadOverviewCard';
import { useAuth } from '../context/AuthContext';
import { useProject } from '../context/ProjectContext';
import { formatShortDate } from '../utils/formatters';
import { hasRole } from '../utils/permissions';
import { api } from '../services/api';
import './TeamPage.css';

export function TeamPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { activeProjectId } = useProject();
  const tableRef = useRef(null);
  const abortRef = useRef(null);

  const [members, setMembers] = useState([]);
  const [tickets, setTickets] = useState([]);
  const [totalTickets, setTotalTickets] = useState(0);
  const [memberFilter, setMemberFilter] = useState('ALL');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteForm, setInviteForm] = useState({
    name: '',
    email: '',
    role: 'Tester',
    password: '',
  });
  const [inviting, setInviting] = useState(false);
  const [inviteNotice, setInviteNotice] = useState('');

  const loadTeam = useCallback(async () => {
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
      setError(err.message || 'Unable to load team overview.');
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
      }
    }
  }, [activeProjectId]);

  useEffect(() => {
    setMembers([]);
    setTickets([]);
    setMemberFilter('ALL');
    loadTeam();
    return () => {
      if (abortRef.current) {
        abortRef.current.abort();
      }
    };
  }, [loadTeam]);

  const filteredTickets = useMemo(() => {
    if (memberFilter === 'ALL') return tickets;
    return tickets.filter((t) =>
      (t.assignees || []).some((a) => String(a._id) === String(memberFilter))
    );
  }, [tickets, memberFilter]);

  const handleViewWorkload = (memberId) => {
    navigate(`/team/${memberId}`);
  };

  const handleInviteSubmit = async (e) => {
    e.preventDefault();
    if (!inviteForm.name.trim() || !inviteForm.email.trim()) return;
    setInviting(true);
    setError('');
    setInviteNotice('');
    try {
      const res = await api.inviteMember(inviteForm);
      if (res.temporaryPassword) {
        setInviteNotice(
          `Invited ${res.user.name} (${res.user.email}). Temporary password: ${res.temporaryPassword}`
        );
      } else {
        setInviteNotice(`Invited ${res.user.name} (${res.user.email}) to the workspace.`);
      }
      setInviteForm({ name: '', email: '', role: 'Tester', password: '' });
      setInviteOpen(false);
      await loadTeam();
    } catch (err) {
      setError(err.message || 'Could not invite member.');
    } finally {
      setInviting(false);
    }
  };

  return (
    <AppShell breadcrumb="Team">
      <div className="tolii-page-header">
        <div>
          <h1 className="tolii-page-title">Team</h1>
          <p className="tolii-page-subtitle">
            Manage team assignments and monitor individual workloads.
          </p>
        </div>
        {hasRole(user, 'Administrator') && (
          <div className="tolii-page-actions">
            <Button
              variant="secondary"
              size="md"
              onClick={() => navigate('/settings?section=mcp')}
            >
              MCP Connect
            </Button>
            <Button variant="primary" size="md" onClick={() => setInviteOpen(true)}>
              + Invite member
            </Button>
          </div>
        )}
      </div>

      {inviteNotice && <div className="tolii-success-banner">{inviteNotice}</div>}
      {error && <div className="tolii-error-banner">{error}</div>}

      {loading && members.length === 0 ? (
        <Card>
          <div className="tolii-state-message">Loading team members...</div>
        </Card>
      ) : (
        <div className="tolii-team-stack">
          {/* Member Cards */}
          <div className="tolii-team-cards">
            {members.map((m) => (
              <Card key={m.user._id} className="tolii-member-card">
                <div className="tolii-member-card__head">
                  <div className="tolii-member-card__user">
                    <Avatar
                      initial={m.user.avatarInitial}
                      tone={m.user.avatarTone}
                      src={m.user.avatarUrl}
                      size="lg"
                    />
                    <div>
                      <div className="tolii-member-card__name">{m.user.name}</div>
                      <div className="tolii-member-card__role">
                        {m.user.displayRole || m.user.role}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="tolii-member-more-btn"
                    onClick={() => handleViewWorkload(m.user._id)}
                    aria-label={`View ${m.user.name} tickets`}
                  >
                    ⋯
                  </button>
                </div>

                <div className="tolii-member-workload-kpis">
                  <div className="tolii-member-kpi-box">
                    <div className="tolii-member-stat__val">{m.stats.activeTasks}</div>
                    <div className="tolii-member-stat__lbl">Active Tasks</div>
                  </div>
                  <div className="tolii-member-kpi-box tolii-member-kpi-box--completed">
                    <div className="tolii-member-stat__val tolii-member-stat__val--green">
                      {m.stats.completedTasks}
                    </div>
                    <div className="tolii-member-stat__lbl">Completed Tasks</div>
                  </div>
                  <div className="tolii-member-kpi-box tolii-member-kpi-box--total">
                    <div className="tolii-member-stat__val tolii-member-stat__val--blue">
                      {m.stats.totalTasks}
                    </div>
                    <div className="tolii-member-stat__lbl">Total Tasks</div>
                  </div>
                </div>

                <div className="tolii-member-stats tolii-member-stats--sub">
                  <div>
                    <div className="tolii-member-substat__val">{m.stats.inProgress}</div>
                    <div className="tolii-member-stat__lbl">In progress</div>
                  </div>
                  <div>
                    <div className="tolii-member-substat__val">{m.stats.done}</div>
                    <div className="tolii-member-stat__lbl">Done</div>
                  </div>
                  <div>
                    <div className="tolii-member-substat__val">{m.stats.verified}</div>
                    <div className="tolii-member-stat__lbl">Verified</div>
                  </div>
                  <div>
                    <div className="tolii-member-substat__val tolii-member-stat__val--red">
                      {m.stats.overdue}
                    </div>
                    <div className="tolii-member-stat__lbl">Overdue</div>
                  </div>
                </div>

                <div className="tolii-member-card__footer">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => handleViewWorkload(m.user._id)}
                  >
                    View workload
                  </Button>
                </div>
              </Card>
            ))}
          </div>

          {/* Workload Overview */}
          <WorkloadOverviewCard
            title="Workload overview"
            subtitle={`Unique workspace tickets: ${totalTickets} · Active vs. completed workload by member`}
            rows={members}
          />

          {/* Team Tickets Table */}
          <Card padding="none" className="tolii-tickets-table-card" ref={tableRef}>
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
                              <span>
                                {member.name}
                                {t.assignees.length > 1
                                  ? ` +${t.assignees.length - 1}`
                                  : ''}
                              </span>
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
      )}

      <Modal
        open={inviteOpen}
        onClose={() => setInviteOpen(false)}
        title="Invite Workspace Member"
        subtitle="Add a teammate to the private TOLII workspace."
        width={420}
      >
        <form onSubmit={handleInviteSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <Input
            label="Full name"
            required
            placeholder="e.g. Aarav"
            value={inviteForm.name}
            onChange={(e) => setInviteForm((f) => ({ ...f, name: e.target.value }))}
          />
          <Input
            label="Email"
            type="email"
            required
            placeholder="member@company.com"
            value={inviteForm.email}
            onChange={(e) => setInviteForm((f) => ({ ...f, email: e.target.value }))}
          />
          <Input
            label="Initial password (optional)"
            type="password"
            placeholder="Minimum 8 characters"
            value={inviteForm.password}
            onChange={(e) => setInviteForm((f) => ({ ...f, password: e.target.value }))}
          />
          <Select
            label="Role"
            value={inviteForm.role}
            onChange={(e) => setInviteForm((f) => ({ ...f, role: e.target.value }))}
            options={[
              { value: 'Tester', label: 'Team Member / Tester' },
              { value: 'Developer', label: 'Team Member / Developer' },
              { value: 'Administrator', label: 'Administrator' },
            ]}
          />
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '6px' }}>
            <Button variant="secondary" onClick={() => setInviteOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" type="submit" loading={inviting}>
              Send Invite
            </Button>
          </div>
        </form>
      </Modal>
    </AppShell>
  );
}
