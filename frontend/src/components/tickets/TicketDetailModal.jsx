import React, { useState } from 'react';
import { Modal } from '../ui/Modal';
import { StatusBadge, PriorityBadge } from '../ui/Badge';
import { Avatar } from '../ui/Avatar';
import { Select } from '../ui/Select';
import { Button } from '../ui/Button';
import { formatShortDate } from '../../utils/formatters';
import { api } from '../../services/api';

export function TicketDetailModal({ ticket, open, onClose, onUpdated }) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  if (!ticket) return null;

  const handleStatusChange = async (e) => {
    const nextStatus = e.target.value;
    setError('');
    setSaving(true);
    try {
      const res = await api.updateTicketStatus(ticket._id, nextStatus);
      onUpdated?.(res.ticket);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const primaryAssignee = ticket.assignees?.[0];

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`${ticket.ticketId} · ${ticket.title}`}
      subtitle={`${ticket.type} · ${ticket.module}`}
      width={580}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        {error && <div className="tolii-error-banner" style={{ marginBottom: 0 }}>{error}</div>}
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          <StatusBadge status={ticket.status} />
          <PriorityBadge priority={ticket.priority} />
          <span style={{ fontSize: '12px', color: 'var(--tolii-muted)' }}>
            Deadline: {formatShortDate(ticket.deadline)}
          </span>
        </div>

        <div>
          <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--tolii-muted)', marginBottom: '4px' }}>
            Description
          </div>
          <p style={{ fontSize: '13px', color: 'var(--tolii-ink)', lineHeight: 1.55 }}>
            {ticket.description}
          </p>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px', padding: '12px', background: 'var(--tolii-bg)', borderRadius: '8px', border: '1px solid var(--tolii-line)' }}>
          <div>
            <div style={{ fontSize: '11.5px', color: 'var(--tolii-muted)', marginBottom: '6px' }}>Assignee</div>
            {primaryAssignee ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Avatar initial={primaryAssignee.avatarInitial} tone={primaryAssignee.avatarTone} size="sm" />
                <span style={{ fontSize: '13px', fontWeight: 500 }}>{primaryAssignee.name}</span>
              </div>
            ) : (
              <span style={{ fontSize: '13px', color: 'var(--tolii-muted)' }}>Unassigned</span>
            )}
          </div>
          <div>
            <div style={{ fontSize: '11.5px', color: 'var(--tolii-muted)', marginBottom: '6px' }}>Reporter</div>
            {ticket.reporter ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Avatar initial={ticket.reporter.avatarInitial} tone={ticket.reporter.avatarTone} size="sm" />
                <span style={{ fontSize: '13px', fontWeight: 500 }}>{ticket.reporter.name}</span>
              </div>
            ) : (
              <span style={{ fontSize: '13px', color: 'var(--tolii-muted)' }}>—</span>
            )}
          </div>
        </div>

        <Select
          label="Workflow Status"
          value={ticket.status}
          disabled={saving}
          onChange={handleStatusChange}
          options={['TODO', 'IN PROGRESS', 'DONE', 'VERIFIED']}
        />

        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
        </div>
      </div>
    </Modal>
  );
}
