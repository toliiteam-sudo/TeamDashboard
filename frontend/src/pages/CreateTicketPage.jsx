import React, { useEffect, useState, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { AppShell } from '../components/layout/AppShell';
import { Card } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Input, Textarea } from '../components/ui/Input';
import { RichTextEditor } from '../components/ui/RichTextEditor';
import { isRichTextEmpty } from '../utils/richText';
import { Select } from '../components/ui/Select';
import { UploadArrowIcon } from '../components/ui/Icons';
import { useAuth } from '../context/AuthContext';
import { useProject } from '../context/ProjectContext';
import { formatFileSize, TICKET_TYPES } from '../utils/formatters';
import { api } from '../services/api';
import './CreateTicketPage.css';

export function CreateTicketPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { user } = useAuth();
  const { activeProjectId, activeProject, projectModules, capabilities, isArchived } = useProject();
  const fileInputRef = useRef(null);
  const assigneeDropdownRef = useRef(null);

  const [users, setUsers] = useState([]);
  const [parentOptions, setParentOptions] = useState([]);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [type, setType] = useState(searchParams.get('type') || 'Bug');
  const [parentId, setParentId] = useState(searchParams.get('parent') || '');
  const [priority, setPriority] = useState('HIGH');
  const [moduleName, setModuleName] = useState('Booking');
  const [selectedAssignees, setSelectedAssignees] = useState([]);
  const [assigneeMenuOpen, setAssigneeMenuOpen] = useState(false);
  const [deadline, setDeadline] = useState('');
  const [expectedBehaviour, setExpectedBehaviour] = useState('');
  const [actualBehaviour, setActualBehaviour] = useState('');
  const [stepsToReproduce, setStepsToReproduce] = useState('');
  const [device, setDevice] = useState('');
  const [operatingSystem, setOperatingSystem] = useState('');
  const [appVersion, setAppVersion] = useState('');

  // Attachments (supports real file uploads via Multer; initially empty or user-selected)
  const [files, setFiles] = useState([]);
  const [dragActive, setDragActive] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!activeProjectId) return;
    const controller = new AbortController();
    setParentId('');
    setSelectedAssignees([]);
    setModuleName((prev) => (projectModules.includes(prev) ? prev : projectModules[0] || 'General'));

    const projectDefaultPriority = String(activeProject?.defaultPriority || '').toUpperCase();
    if (['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'].includes(projectDefaultPriority)) {
      setPriority(projectDefaultPriority);
    }

    api
      .getUsers({ projectId: activeProjectId }, { signal: controller.signal })
      .then((res) => {
        if (!controller.signal.aborted) setUsers(res.users || []);
      })
      .catch(() => {});
    api
      .getTickets({ limit: 100 }, { signal: controller.signal })
      .then((res) => {
        if (controller.signal.aborted) return;
        const validParents = (res.tickets || []).filter((t) => t.type !== 'Subtask');
        setParentOptions(validParents);
        const paramParent = searchParams.get('parent');
        if (paramParent) {
          const matched = validParents.find(
            (t) => t.ticketId === paramParent || t._id === paramParent
          );
          if (matched) setParentId(matched._id);
        }
      })
      .catch(() => {});
    if (!['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'].includes(projectDefaultPriority)) {
      api
        .getSettings({ signal: controller.signal })
        .then((res) => {
          if (controller.signal.aborted) return;
          const def = String(res.settings?.defaultPriority || '').toUpperCase();
          if (['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'].includes(def)) {
            setPriority(def);
          }
        })
        .catch(() => {});
    }

    return () => controller.abort();
  }, [activeProjectId, activeProject, projectModules, searchParams]);

  useEffect(() => {
    const handleOutside = (e) => {
      if (assigneeDropdownRef.current && !assigneeDropdownRef.current.contains(e.target)) {
        setAssigneeMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const toggleAssignee = (uid) => {
    setSelectedAssignees((prev) =>
      prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid]
    );
  };

  const handleFilesAdded = (fileList) => {
    const incoming = Array.from(fileList || []);
    if (incoming.length > 0) {
      setFiles((prev) => [...prev, ...incoming]);
    }
  };

  const submitTicket = async (isDraft = false) => {
    if (!title.trim() || isRichTextEmpty(description)) {
      setError('Please complete the required Ticket title and Detailed description fields.');
      return;
    }

    setError('');
    setSubmitting(true);
    try {
      const formData = new FormData();
      formData.append('title', title.trim());
      formData.append('description', description.trim());
      formData.append('type', type);
      formData.append('priority', priority);
      formData.append('module', moduleName);
      if (type !== 'Epic' && parentId) formData.append('parentId', parentId);
      formData.append('assignees', selectedAssignees.join(','));
      if (deadline) formData.append('deadline', deadline);
      formData.append('expectedBehaviour', expectedBehaviour);
      formData.append('actualBehaviour', actualBehaviour);
      formData.append('stepsToReproduce', stepsToReproduce);
      formData.append('device', device);
      formData.append('operatingSystem', operatingSystem);
      formData.append('appVersion', appVersion);
      formData.append('isDraft', String(isDraft));

      files.forEach((file) => {
        formData.append('attachments', file);
      });

      await api.createTicket(formData);
      navigate(isDraft ? '/tickets?view=drafts' : '/tickets');
    } catch (err) {
      setError(err.message || 'Could not save ticket.');
    } finally {
      setSubmitting(false);
    }
  };

  const selectedAssigneeNames = users
    .filter((u) => selectedAssignees.includes(u._id))
    .map((u) => u.name);

  return (
    <AppShell breadcrumb="Create Ticket">
      <div className="tolii-page-header">
        <div>
          <h1 className="tolii-page-title">Create New Ticket</h1>
          <p className="tolii-page-subtitle">
            Capture the details your team needs to build, reproduce, and verify.
          </p>
        </div>
      </div>

      {error && <div className="tolii-error-banner">{error}</div>}

      {!capabilities.canWriteWork ? (
        <Card>
          <div className="tolii-state-message" style={{ padding: '24px' }}>
            {isArchived
              ? 'This project is archived and read-only. New tickets cannot be created.'
              : 'Your role in this project is read-only. You do not have permission to create tickets.'}
            <div style={{ marginTop: '14px' }}>
              <Button variant="secondary" onClick={() => navigate('/tickets')}>
                Back to All Tickets
              </Button>
            </div>
          </div>
        </Card>
      ) : (
      <div className="tolii-create-grid">
        <form
          className="tolii-create-main"
          onSubmit={(e) => {
            e.preventDefault();
            submitTicket(false);
          }}
        >
          {/* Section A */}
          <Card className="tolii-form-section">
            <h2 className="tolii-section-title">A · Basic information</h2>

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
              minHeight={130}
              placeholder="Describe the issue or change, including context and impact."
              value={description}
              onChange={setDescription}
            />

            <div className="tolii-form-cols-3">
              <Select
                label="Ticket type"
                required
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
                required
                value={priority}
                onChange={(e) => setPriority(e.target.value)}
                options={[
                  { value: 'HIGH', label: 'High' },
                  { value: 'CRITICAL', label: 'Critical' },
                  { value: 'MEDIUM', label: 'Medium' },
                  { value: 'LOW', label: 'Low' },
                ]}
              />
              <Select
                label="Module"
                required
                value={moduleName}
                onChange={(e) => setModuleName(e.target.value)}
                options={projectModules}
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
          </Card>

          {/* Section B */}
          <Card className="tolii-form-section">
            <h2 className="tolii-section-title">B · Assignment</h2>

            <div className="tolii-form-cols-3">
              <Input
                label="Reporter"
                readOnly
                value={`${user?.name || 'Kuldip'} · signed-in user`}
              />

              <div className="tolii-field" ref={assigneeDropdownRef}>
                <label className="tolii-field__label">Assignee</label>
                <div className="tolii-multiselect">
                  <button
                    type="button"
                    className="tolii-multiselect__trigger"
                    onClick={() => setAssigneeMenuOpen((o) => !o)}
                  >
                    <span
                      className={
                        selectedAssigneeNames.length === 0
                          ? 'tolii-multiselect__placeholder'
                          : ''
                      }
                    >
                      {selectedAssigneeNames.length > 0
                        ? selectedAssigneeNames.join(', ')
                        : 'Choose one or more'}
                    </span>
                    <span className="tolii-select-wrap__caret">▾</span>
                  </button>

                  {assigneeMenuOpen && (
                    <div className="tolii-multiselect__menu">
                      {users.map((u) => {
                        const checked = selectedAssignees.includes(u._id);
                        return (
                          <label key={u._id} className="tolii-multiselect__option">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleAssignee(u._id)}
                            />
                            <span>{u.name}</span>
                            <span className="tolii-multiselect__role">{u.role}</span>
                          </label>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              <div className="tolii-field">
                <label className="tolii-field__label">Deadline</label>
                <div className="tolii-input-wrap">
                  <input
                    type="date"
                    className="tolii-input"
                    value={deadline}
                    onChange={(e) => setDeadline(e.target.value)}
                    aria-label="Deadline"
                  />
                </div>
              </div>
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
          </Card>

          {/* Section C */}
          <Card className="tolii-form-section">
            <div>
              <h2 className="tolii-section-title">C · Bug and QA information</h2>
              <p className="tolii-section-sub">Use these fields for Bug and QA tickets.</p>
            </div>

            <div className="tolii-form-cols-2">
              <Textarea
                label="Expected behaviour"
                rows={2}
                placeholder="What should happen?"
                value={expectedBehaviour}
                onChange={(e) => setExpectedBehaviour(e.target.value)}
              />
              <Textarea
                label="Actual behaviour"
                rows={2}
                placeholder="What happened instead?"
                value={actualBehaviour}
                onChange={(e) => setActualBehaviour(e.target.value)}
              />
            </div>

            <Textarea
              label="Steps to reproduce"
              rows={2}
              placeholder={'1. Open the app...\n2. Navigate to...'}
              value={stepsToReproduce}
              onChange={(e) => setStepsToReproduce(e.target.value)}
            />

            <div className="tolii-form-cols-3">
              <Input
                label="Device"
                placeholder="e.g. Pixel 7a"
                value={device}
                onChange={(e) => setDevice(e.target.value)}
              />
              <Input
                label="Operating system"
                placeholder="e.g. Android 14"
                value={operatingSystem}
                onChange={(e) => setOperatingSystem(e.target.value)}
              />
              <Input
                label="App version"
                placeholder="e.g. 1.2.0 · build 25"
                value={appVersion}
                onChange={(e) => setAppVersion(e.target.value)}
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
          </Card>

          {/* Section D */}
          <Card className="tolii-form-section">
            <h2 className="tolii-section-title">D · Attachments</h2>

            <div
              className={`tolii-dropzone ${dragActive ? 'tolii-dropzone--active' : ''}`}
              onClick={() => fileInputRef.current?.click()}
              onDragOver={(e) => {
                e.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragActive(false);
                handleFilesAdded(e.dataTransfer.files);
              }}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') fileInputRef.current?.click();
              }}
            >
              <input
                ref={fileInputRef}
                type="file"
                multiple
                className="tolii-dropzone__input"
                onChange={(e) => handleFilesAdded(e.target.files)}
              />
              <div className="tolii-dropzone__title">
                <UploadArrowIcon size={14} />
                <span>Drop files here or browse</span>
              </div>
              <div className="tolii-dropzone__sub">
                Screenshots, images, short recordings, and documents
              </div>
            </div>

            {files.length > 0 && (
              <div className="tolii-attachments-list">
                {files.map((file, idx) => {
                  const ext = (file.name.split('.').pop() || 'FILE').toUpperCase();
                  return (
                    <div key={`${file.name}-${idx}`} className="tolii-attachment-meta">
                      {file.name} · {ext} · {formatFileSize(file.size)} · Ready to attach
                    </div>
                  );
                })}
                <div>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setFiles([])}
                  >
                    Remove attachment
                  </Button>
                </div>
              </div>
            )}
          </Card>

          {/* Bottom Actions */}
          <div className="tolii-create-actions">
            <Button variant="secondary" onClick={() => navigate(-1)}>
              Cancel
            </Button>
            <Button
              variant="secondary"
              disabled={submitting}
              onClick={() => submitTicket(true)}
            >
              Save as Draft
            </Button>
            <Button variant="primary" type="submit" loading={submitting}>
              Create Ticket
            </Button>
          </div>
        </form>

        {/* Right Info Sidebar */}
        <aside className="tolii-create-aside">
          <Card tint className="tolii-ref-card">
            <div className="tolii-ref-card__kicker">TICKET REFERENCE</div>
            <div className="tolii-ref-card__title">Assigned on creation</div>
            <p className="tolii-ref-card__body">
              A ticket ID is generated after submission. No number is reserved in this preview.
            </p>
          </Card>

          <Card>
            <div className="tolii-helpful-title">A helpful report includes</div>
            <ol className="tolii-helpful-list">
              <li>
                <span className="tolii-helpful-num">01</span>
                <span>One issue per ticket</span>
              </li>
              <li>
                <span className="tolii-helpful-num">02</span>
                <span>Device and app version</span>
              </li>
              <li>
                <span className="tolii-helpful-num">03</span>
                <span>Clear steps and evidence</span>
              </li>
            </ol>
          </Card>
        </aside>
      </div>
      )}
    </AppShell>
  );
}
