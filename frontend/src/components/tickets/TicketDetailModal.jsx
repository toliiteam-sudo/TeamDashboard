import React, { useState } from 'react';
import { Modal } from '../ui/Modal';
import { StatusBadge, PriorityBadge } from '../ui/Badge';
import { Avatar } from '../ui/Avatar';
import { Select } from '../ui/Select';
import { Button } from '../ui/Button';
import { RichTextContent } from '../ui/RichTextEditor';
import { formatShortDate } from '../../utils/formatters';
import { useAuth } from '../../context/AuthContext';
import { useProject } from '../../context/ProjectContext';
import { isUserAssigned } from '../../utils/permissions';
import { api } from '../../services/api';

export function TicketDetailModal({ ticket, open, onClose, onUpdated }) {
  const { user } = useAuth();
  const { capabilities } = useProject();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  if (!ticket) return null;

  const isAssigned = isUserAssigned(ticket, user);
  const isTester = capabilities.canVerifyQa;
  const isReporter =
    String(ticket.reporter?._id || ticket.reporter?.id || '') ===
    String(user?._id || user?.id || '');
  const canReturnToDev =
    isAssigned || ((ticket.status === 'DONE' || ticket.status === 'VERIFIED') && isTester);

  const statusOptions = [
    {
      value: 'TODO',
      label: 'TODO',
      disabled: !capabilities.canWriteWork || !(isAssigned || (ticket.status === 'DRAFT' && isReporter)),
    },
    { value: 'IN PROGRESS', label: 'IN PROGRESS', disabled: !capabilities.canWriteWork || !canReturnToDev },
    { value: 'DONE', label: 'DONE', disabled: !capabilities.canWriteWork || !isAssigned },
    { value: 'VERIFIED', label: 'VERIFIED', disabled: !capabilities.canWriteWork || !isTester },
  ];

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
          <RichTextContent content={ticket.description} />
        </div>

        <div className="tolii-modal-meta-grid">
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
          options={statusOptions}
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
