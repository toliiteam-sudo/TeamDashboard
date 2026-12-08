import React, { useState, useEffect } from 'react';
import { Modal } from '../ui/Modal';
import { Input } from '../ui/Input';
import { RichTextEditor } from '../ui/RichTextEditor';
import { isRichTextEmpty } from '../../utils/richText';
import { Select } from '../ui/Select';
import { Button } from '../ui/Button';
import { TICKET_TYPES } from '../../utils/formatters';
import { api } from '../../services/api';

export function QuickCreateModal({
  open,
  onClose,
  onCreated,
  defaultParentTicket = null,
  defaultType = 'Bug',
}) {
  const [users, setUsers] = useState([]);
  const [parentOptions, setParentOptions] = useState([]);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [type, setType] = useState(defaultType);
  const [parentId, setParentId] = useState(defaultParentTicket?._id || '');
  const [priority, setPriority] = useState('HIGH');
  const [moduleName, setModuleName] = useState('Booking');
  const [assignee, setAssignee] = useState('');
  const [deadline, setDeadline] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setType(
      defaultParentTicket
        ? defaultParentTicket.type === 'Epic'
          ? 'Story'
          : 'Subtask'
        : defaultType
    );
    setParentId(defaultParentTicket?._id || '');
    setError('');
    Promise.all([
      api.getUsers().catch(() => ({ users: [] })),
      api.getTickets({ limit: 100 }).catch(() => ({ tickets: [] })),
    ]).then(([uRes, tRes]) => {
      setUsers(uRes.users || []);
      setParentOptions(
        (tRes.tickets || []).filter((t) => t.type !== 'Subtask')
      );
    });
  }, [open, defaultParentTicket, defaultType]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!title.trim() || isRichTextEmpty(description)) {
      setError('Please enter both a ticket title and description.');
      return;
    }
    setError('');
    setSubmitting(true);
    try {
      const res = await api.createTicket({
        title: title.trim(),
        description: description.trim(),
        type,
        priority,
        module: moduleName,
        parentId: type === 'Epic' ? null : parentId || null,
        assignees: assignee ? [assignee] : [],
        deadline: deadline || null,
      });
      setTitle('');
      setDescription('');
      setAssignee('');
      setDeadline('');
      window.dispatchEvent(new CustomEvent('tolii:notifications-updated'));
      onCreated?.(res.ticket);
      onClose();
    } catch (err) {
      setError(err.message || 'Could not create ticket.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={
        defaultParentTicket
          ? `Create Child Ticket for ${defaultParentTicket.ticketId}`
          : 'Quick Create Ticket'
      }
      subtitle={
        defaultParentTicket
          ? defaultParentTicket.title
          : 'Create a ticket without leaving your current view.'
      }
    >
      <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
        {error && <div className="tolii-error-banner" style={{ marginBottom: 0 }}>{error}</div>}
        <Input
          label="Ticket title"
          required
          placeholder="e.g. Booking confirmation does not display"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
        <RichTextEditor
          label="Detailed description"
          required
          minHeight={110}
          placeholder="Describe the issue or change, including context and impact."
          value={description}
          onChange={setDescription}
        />
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '10px' }}>
          <Select
            label="Ticket type"
            value={type}
            onChange={(e) => {
              const next = e.target.value;
              setType(next);
              if (next === 'Epic') setParentId('');
            }}
            options={TICKET_TYPES}
          />
          <Select
            label="Priority"
            value={priority}
            onChange={(e) => setPriority(e.target.value)}
            options={[
              { value: 'LOW', label: 'Low' },
              { value: 'MEDIUM', label: 'Medium' },
              { value: 'HIGH', label: 'High' },
              { value: 'CRITICAL', label: 'Critical' },
            ]}
          />
          <Select
            label="Module"
            value={moduleName}
            onChange={(e) => setModuleName(e.target.value)}
            options={['Booking', 'Authentication', 'Payments', 'Activities', 'Community', 'Cafe', 'Profile', 'Notifications']}
          />
        </div>
        {type !== 'Epic' && (
          <Select
            label="Parent ticket (optional)"
            placeholder="None (standalone ticket)"
            value={parentId}
            onChange={(e) => setParentId(e.target.value)}
            options={parentOptions.map((t) => ({
              value: t._id,
              label: `${t.ticketId} · ${t.type} · ${t.title}`,
            }))}
          />
        )}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
          <Select
            label="Assignee"
            placeholder="Unassigned"
            value={assignee}
            onChange={(e) => setAssignee(e.target.value)}
            options={users.map((u) => ({ value: u._id, label: u.name }))}
          />
          <Input
            label="Deadline"
            type="date"
            value={deadline}
            onChange={(e) => setDeadline(e.target.value)}
          />
        </div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '6px' }}>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" loading={submitting}>
            Create Ticket
          </Button>
        </div>
      </form>
    </Modal>
  );
}
