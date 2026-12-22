import React, { useEffect, useState, useCallback, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { AppShell } from '../components/layout/AppShell';
import { Card } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Avatar } from '../components/ui/Avatar';
import { StatusBadge, PriorityBadge } from '../components/ui/Badge';
import { Input, Textarea } from '../components/ui/Input';
import { RichTextEditor, RichTextContent } from '../components/ui/RichTextEditor';
import { isRichTextEmpty } from '../utils/richText';
import { Select } from '../components/ui/Select';
import { Modal } from '../components/ui/Modal';
import { useAuth } from '../context/AuthContext';
import { useProject } from '../context/ProjectContext';
import {
  formatDateTime,
  formatFileSize,
  formatFullDate,
  formatShortDateTime,
  LINK_TYPE_OPTIONS,
  TICKET_TYPES,
} from '../utils/formatters';
import { QuickCreateModal } from '../components/tickets/QuickCreateModal';
import {
  CommentMentionInput,
  splitCommentMentions,
} from '../components/tickets/CommentMentionInput';
import { isUserAssigned } from '../utils/permissions';
import { api, fetchAuthorizedBlob, getTicketAttachmentUrl } from '../services/api';
import './TicketDetailPage.css';

const IMAGE_EXTENSIONS = new Set(['PNG', 'JPG', 'JPEG', 'WEBP', 'GIF']);
const VIDEO_EXTENSIONS = new Set(['MP4', 'MOV', 'WEBM']);

function getAttachmentExtension(att) {
  const fromType = String(att?.fileType || '').trim().toUpperCase();
  if (fromType && fromType !== 'FILE') return fromType;
  const name = String(att?.originalName || att?.filename || '');
  const dot = name.lastIndexOf('.');
  return dot >= 0 ? name.slice(dot + 1).toUpperCase() : '';
}

function isImageAttachment(att) {
  return IMAGE_EXTENSIONS.has(getAttachmentExtension(att));
}

function isVideoAttachment(att) {
  return VIDEO_EXTENSIONS.has(getAttachmentExtension(att)) || Boolean(att?.durationLabel);
}

function AttachmentThumbnail({ ticketId, attachment, onPreview }) {
  const isImage = isImageAttachment(attachment);
  const isVideo = isVideoAttachment(attachment);
  const hasRealUrl = Boolean(attachment?.url && attachment.url !== '#');
  const [blobUrl, setBlobUrl] = useState('');
  const [loadingThumb, setLoadingThumb] = useState(isImage && hasRealUrl);
  const [thumbError, setThumbError] = useState('');

  useEffect(() => {
    if (!isImage || !hasRealUrl) {
      setLoadingThumb(false);
      setBlobUrl('');
      setThumbError('');
      return undefined;
    }

    let cancelled = false;
    let objectUrl = '';
    setLoadingThumb(true);
    setThumbError('');

    const sourceUrl = getTicketAttachmentUrl(ticketId, attachment);
    fetchAuthorizedBlob(sourceUrl)
      .then((res) => {
        if (cancelled) {
          URL.revokeObjectURL(res.blobUrl);
          return;
        }
        objectUrl = res.blobUrl;
        setBlobUrl(res.blobUrl);
      })
      .catch((err) => {
        if (!cancelled) {
          setThumbError(err.message || 'Image unavailable');
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoadingThumb(false);
        }
      });

    return () => {
      cancelled = true;
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [ticketId, attachment, isImage, hasRealUrl]);

  const previewLines = (attachment?.previewLabel || '').split('\n');

  if (isImage && hasRealUrl) {
    if (thumbError) {
      return (
        <div className="tolii-att-preview">
          <div className="tolii-att-preview__error">{thumbError}</div>
        </div>
      );
    }

    if (loadingThumb || !blobUrl) {
      return (
        <div className="tolii-att-preview">
          <div className="tolii-att-preview__caption">Loading image preview...</div>
        </div>
      );
    }

    return (
      <button
        type="button"
        className="tolii-att-preview tolii-att-preview--media"
        onClick={() => onPreview(attachment)}
        title={`Preview ${attachment.originalName}`}
      >
        <img
          src={blobUrl}
          alt={attachment.originalName}
          className="tolii-att-preview__img"
        />
        <span className="tolii-att-preview__badge">Click to view</span>
      </button>
    );
  }

  return (
    <div
      className={`tolii-att-preview${hasRealUrl ? ' tolii-att-preview--media' : ''}`}
      onClick={hasRealUrl ? () => onPreview(attachment) : undefined}
      role={hasRealUrl ? 'button' : undefined}
      tabIndex={hasRealUrl ? 0 : undefined}
      onKeyDown={
        hasRealUrl
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onPreview(attachment);
              }
            }
          : undefined
      }
    >
      <div className="tolii-att-preview__placeholder" style={{ padding: hasRealUrl ? '10px 12px' : 0 }}>
        <div className="tolii-att-preview__kicker">
          {isVideo
            ? `▷ ${previewLines[0] || 'Screen recording'}`
            : previewLines[0] || `${getAttachmentExtension(attachment) || 'FILE'} ATTACHMENT`}
        </div>
        <div className="tolii-att-preview__caption">
          {previewLines[1] || attachment.originalName}
        </div>
      </div>
    </div>
  );
}

export function TicketDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const discussionRef = useRef(null);
  const commentFileRef = useRef(null);
  const attachmentFileRef = useRef(null);

  const { activeProjectId, projectModules, capabilities } = useProject();
  const abortRef = useRef(null);
  const [ticket, setTicket] = useState(null);
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [statusSuccess, setStatusSuccess] = useState('');
  const [statusBusy, setStatusBusy] = useState(false);
  const [completeConfirmOpen, setCompleteConfirmOpen] = useState(false);
  const [uploadingFiles, setUploadingFiles] = useState(false);

  const [previewAttachment, setPreviewAttachment] = useState(null);
  const [previewMedia, setPreviewMedia] = useState({
    loading: false,
    blobUrl: '',
    error: '',
  });

  const [commentText, setCommentText] = useState('');
  const [commentFiles, setCommentFiles] = useState([]);
  const [postingComment, setPostingComment] = useState(false);

  const [assignModalOpen, setAssignModalOpen] = useState(false);
  const [selectedAssigneeIds, setSelectedAssigneeIds] = useState([]);

  const [editModalOpen, setEditModalOpen] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [allTickets, setAllTickets] = useState([]);
  const [childCreateOpen, setChildCreateOpen] = useState(false);
  const [linkFormOpen, setLinkFormOpen] = useState(false);
  const [linkTargetId, setLinkTargetId] = useState('');
  const [linkType, setLinkType] = useState('relates_to');
  const [linkingBusy, setLinkingBusy] = useState(false);
  const [editForm, setEditForm] = useState({
    title: '',
    description: '',
    type: 'Bug',
    parentId: '',
    priority: 'HIGH',
    module: 'Booking',
    deadline: '',
    expectedBehaviour: '',
    actualBehaviour: '',
    stepsToReproduce: '',
    device: '',
    operatingSystem: '',
    appVersion: '',
  });

  const loadTicket = useCallback(async () => {
    if (!activeProjectId) {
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
      const [ticketRes, usersRes, listRes] = await Promise.all([
        api.getTicket(id, { signal: controller.signal }),
        api.getUsers({ projectId: activeProjectId }, { signal: controller.signal }),
        api.getTickets({ limit: 100 }, { signal: controller.signal }).catch(() => ({ tickets: [] })),
      ]);
      if (controller.signal.aborted) return;
      const t = ticketRes.ticket;
      if (t?.projectId && String(t.projectId) !== String(activeProjectId)) {
        navigate('/tickets', { replace: true });
        return;
      }
      setTicket(t);
      setUsers(usersRes.users || []);
      setAllTickets(listRes.tickets || []);
      setSelectedAssigneeIds((t.assignees || []).map((a) => a._id));
      setEditForm({
        title: t.title,
        description: t.description,
        type: t.type,
        parentId: t.parentId ? String(t.parentId) : '',
        priority: t.priority,
        module: t.module,
        deadline: t.deadline ? new Date(t.deadline).toISOString().slice(0, 10) : '',
        expectedBehaviour: t.expectedBehaviour || '',
        actualBehaviour: t.actualBehaviour || '',
        stepsToReproduce: t.stepsToReproduce || '',
        device: t.device || '',
        operatingSystem: t.operatingSystem || '',
        appVersion: t.appVersion || '',
      });
    } catch (err) {
      if (err.name === 'AbortError' || controller.signal.aborted) return;
      if (err.status === 403 || err.status === 404) {
        navigate('/tickets', { replace: true });
        return;
      }
      setError(err.message || 'Unable to load ticket details.');
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
      }
    }
  }, [id, activeProjectId, navigate]);

  useEffect(() => {
    loadTicket();
    return () => {
      if (abortRef.current) {
        abortRef.current.abort();
      }
    };
  }, [loadTicket]);

  const isAuthorizedTester = capabilities.canVerifyQa;
  const isAssignedMember = isUserAssigned(ticket, user);
  const isTicketReporter =
    String(ticket?.reporter?._id || ticket?.reporter?.id || '') ===
    String(user?._id || user?.id || '');
  const canDeleteCurrentTicket =
    capabilities.canWriteWork && (capabilities.canDeleteTicket || isTicketReporter);
  const canReturnToDev =
    isAssignedMember ||
    ((ticket?.status === 'DONE' || ticket?.status === 'VERIFIED') && isAuthorizedTester);
  const canSubmitComplete =
    ticket && ticket.status !== 'DONE' && ticket.status !== 'VERIFIED';

  useEffect(() => {
    if (!previewAttachment || !ticket) {
      setPreviewMedia({ loading: false, blobUrl: '', error: '' });
      return undefined;
    }

    const hasRealUrl = Boolean(previewAttachment.url && previewAttachment.url !== '#');
    if (!hasRealUrl) {
      setPreviewMedia({
        loading: false,
        blobUrl: '',
        error: 'Attachment file is unavailable.',
      });
      return undefined;
    }

    let cancelled = false;
    let objectUrl = '';
    setPreviewMedia({ loading: true, blobUrl: '', error: '' });

    const sourceUrl = getTicketAttachmentUrl(ticket.ticketId || ticket._id, previewAttachment);
    fetchAuthorizedBlob(sourceUrl)
      .then((res) => {
        if (cancelled) {
          URL.revokeObjectURL(res.blobUrl);
          return;
        }
        objectUrl = res.blobUrl;
        setPreviewMedia({ loading: false, blobUrl: res.blobUrl, error: '' });
      })
      .catch((err) => {
        if (!cancelled) {
          setPreviewMedia({
            loading: false,
            blobUrl: '',
            error: err.message || 'Unable to load attachment preview.',
          });
        }
      });

    return () => {
      cancelled = true;
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [previewAttachment, ticket]);

  const handleStatusAction = async (targetStatus) => {
    if (!ticket) return;
    setError('');
    setStatusSuccess('');
    setStatusBusy(true);
    try {
      const res = await api.updateTicketStatus(ticket._id, targetStatus);
      setTicket(res.ticket);
      setCompleteConfirmOpen(false);
      window.dispatchEvent(new CustomEvent('tolii:notifications-updated'));
      if (targetStatus === 'DONE') {
        setStatusSuccess(
          `${res.ticket.ticketId} submitted and marked as DONE. Ready for QA verification.`
        );
      } else if (targetStatus === 'VERIFIED') {
        setStatusSuccess(`${res.ticket.ticketId} has been verified by QA.`);
      } else {
        setStatusSuccess(`${res.ticket.ticketId} moved to ${targetStatus}.`);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setStatusBusy(false);
    }
  };

  const handleAttachmentUpload = async (e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0 || !ticket) return;

    setUploadingFiles(true);
    setError('');
    setStatusSuccess('');
    try {
      const formData = new FormData();
      files.forEach((f) => formData.append('attachments', f));
      const res = await api.uploadTicketAttachments(ticket._id, formData);
      setTicket(res.ticket);
      setStatusSuccess(
        `Uploaded ${files.length} ${files.length === 1 ? 'attachment' : 'attachments'} to ${res.ticket.ticketId}.`
      );
    } catch (err) {
      setError(err.message || 'Unable to upload attachment(s).');
    } finally {
      setUploadingFiles(false);
    }
  };

  const handleDownloadAttachment = async (att) => {
    if (!ticket || !att) return;
    setError('');
    try {
      const downloadUrl = getTicketAttachmentUrl(ticket.ticketId || ticket._id, att, {
        download: true,
      });
      const { blobUrl } = await fetchAuthorizedBlob(downloadUrl);
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = att.originalName || att.filename || 'attachment';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
    } catch (err) {
      setError(err.message || 'Unable to download attachment.');
    }
  };

  const handleOpenAttachmentTab = async (att) => {
    if (!ticket || !att) return;
    setError('');
    try {
      const viewUrl = getTicketAttachmentUrl(ticket.ticketId || ticket._id, att);
      const { blobUrl } = await fetchAuthorizedBlob(viewUrl);
      window.open(blobUrl, '_blank', 'noopener,noreferrer');
      setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
    } catch (err) {
      setError(err.message || 'Unable to open attachment.');
    }
  };

  const handlePostComment = async (e) => {
    e.preventDefault();
    if (!commentText.trim() || !ticket) return;
    setPostingComment(true);
    setError('');
    try {
      const formData = new FormData();
      formData.append('text', commentText.trim());
      commentFiles.forEach((f) => formData.append('attachments', f));
      const res = await api.addComment(ticket._id, formData);
      setTicket(res.ticket);
      setCommentText('');
      setCommentFiles([]);
      window.dispatchEvent(new CustomEvent('tolii:notifications-updated'));
    } catch (err) {
      setError(err.message || 'Could not add comment.');
    } finally {
      setPostingComment(false);
    }
  };

  const handleSaveAssignees = async () => {
    if (!ticket) return;
    try {
      const res = await api.updateTicket(ticket._id, {
        assignees: selectedAssigneeIds,
      });
      setTicket(res.ticket);
      setAssignModalOpen(false);
      window.dispatchEvent(new CustomEvent('tolii:notifications-updated'));
    } catch (err) {
      setError(err.message);
    }
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    if (!ticket) return;
    if (!editForm.title?.trim() || isRichTextEmpty(editForm.description)) {
      setError('Ticket title and description are required.');
      return;
    }
    try {
      const res = await api.updateTicket(ticket._id, {
        ...editForm,
        parentId: editForm.type === 'Epic' ? null : editForm.parentId || null,
        deadline: editForm.deadline || null,
      });
      setTicket(res.ticket);
      setEditModalOpen(false);
    } catch (err) {
      setError(err.message);
    }
  };

  const handleAddLink = async (e) => {
    e.preventDefault();
    if (!ticket || !linkTargetId) return;
    setLinkingBusy(true);
    setError('');
    try {
      const res = await api.addTicketLink(ticket._id, {
        targetTicketId: linkTargetId,
        linkType,
      });
      setTicket(res.ticket);
      setLinkTargetId('');
      setLinkFormOpen(false);
    } catch (err) {
      setError(err.message || 'Could not link ticket.');
    } finally {
      setLinkingBusy(false);
    }
  };

  const handleRemoveLink = async (linkId) => {
    if (!ticket) return;
    setError('');
    try {
      const res = await api.removeTicketLink(ticket._id, linkId);
      setTicket(res.ticket);
    } catch (err) {
      setError(err.message || 'Could not remove ticket link.');
    }
  };

  const handleDeleteTicket = async () => {
    if (!ticket) return;
    setDeleting(true);
    setError('');
    try {
      await api.deleteTicket(ticket._id);
      navigate('/tickets');
    } catch (err) {
      setError(err.message || 'Unable to delete ticket.');
      setDeleting(false);
    }
  };

  const testEnvLine = [ticket?.device, ticket?.operatingSystem, ticket?.appVersion]
    .filter(Boolean)
    .join(' · ');

  return (
    <AppShell breadcrumb="Ticket Details">
      {loading && !ticket ? (
        <Card>
          <div className="tolii-state-message">Loading ticket details...</div>
        </Card>
      ) : !ticket ? (
        <Card>
          <div className="tolii-state-message">
            {error || 'Ticket not found.'}{' '}
            <Button variant="secondary" size="sm" onClick={() => navigate('/tickets')}>
              Back to All Tickets
            </Button>
          </div>
        </Card>
      ) : (
        <>
          <div className="tolii-page-header">
            <div>
              {ticket.parent && (
                <div className="tolii-detail-parent-crumb">
                  <span>Parent:</span>
                  <button
                    type="button"
                    className="tolii-detail-parent-link"
                    onClick={() => navigate(`/tickets/${ticket.parent.ticketId}`)}
                  >
                    {ticket.parent.ticketId} · {ticket.parent.title}
                  </button>
                </div>
              )}
              <h1 className="tolii-page-title">{ticket.title}</h1>
              <p className="tolii-page-subtitle">
                {ticket.ticketId} / {ticket.module}
                {ticket.workflowTag ? ` / ${ticket.workflowTag}` : ''}
              </p>
            </div>
            <div className="tolii-page-actions">
              {capabilities.canWriteWork && canSubmitComplete && (
                <Button
                  variant="primary"
                  size="md"
                  loading={statusBusy}
                  disabled={!isAssignedMember}
                  title={
                    !isAssignedMember
                      ? 'Only assigned team members can complete this task.'
                      : undefined
                  }
                  onClick={() => setCompleteConfirmOpen(true)}
                >
                  Submit / Complete Ticket
                </Button>
              )}
              {capabilities.canWriteWork && (
                <Button
                  variant={canSubmitComplete ? 'secondary' : 'primary'}
                  size="md"
                  onClick={() => setEditModalOpen(true)}
                >
                  Edit Ticket
                </Button>
              )}
              {canDeleteCurrentTicket && (
                <Button
                  variant="secondary"
                  danger
                  size="md"
                  onClick={() => setDeleteConfirmOpen(true)}
                >
                  Delete
                </Button>
              )}
            </div>
          </div>

          {statusSuccess && <div className="tolii-success-banner">{statusSuccess}</div>}
          {error && <div className="tolii-error-banner">{error}</div>}

          <div className="tolii-detail-grid">
            {/* Left Main Column */}
            <div className="tolii-detail-main">
              {/* Issue Overview */}
              <Card className="tolii-detail-card">
                <h2 className="tolii-detail-card__heading">Issue overview</h2>

                <div className="tolii-detail-badges">
                  <span className="tolii-detail-type">{ticket.type}</span>
                  <PriorityBadge priority={ticket.priority} />
                  <StatusBadge status={ticket.status} />
                  <button
                    type="button"
                    className="tolii-comments-jump-btn"
                    onClick={() =>
                      discussionRef.current?.scrollIntoView({ behavior: 'smooth' })
                    }
                  >
                    Comments ↓
                  </button>
                </div>

                <RichTextContent content={ticket.description} className="tolii-detail-desc" />

                {ticket.expectedBehaviour && (
                  <div className="tolii-detail-subblock">
                    <h3>Expected behaviour</h3>
                    <p>{ticket.expectedBehaviour}</p>
                  </div>
                )}

                {ticket.actualBehaviour && (
                  <div className="tolii-detail-subblock">
                    <h3>Actual behaviour</h3>
                    <p>{ticket.actualBehaviour}</p>
                  </div>
                )}

                {ticket.stepsToReproduce && (
                  <div className="tolii-detail-subblock">
                    <h3>Steps to reproduce</h3>
                    <p className="tolii-detail-steps">{ticket.stepsToReproduce}</p>
                  </div>
                )}

                {testEnvLine && (
                  <div className="tolii-detail-subblock">
                    <h3>Test environment</h3>
                    <p>{testEnvLine}</p>
                  </div>
                )}
              </Card>

              {/* Child Tickets & Progress */}
              {(ticket.type !== 'Subtask' || (ticket.children && ticket.children.length > 0)) && (
                <Card className="tolii-detail-card">
                  <div className="tolii-detail-card__head tolii-detail-card__head--row">
                    <div>
                      <h2 className="tolii-detail-card__heading">Child tickets</h2>
                      <p className="tolii-detail-card__sub">
                        {ticket.childProgress?.total > 0
                          ? `${ticket.childProgress.completed} of ${ticket.childProgress.total} completed (${ticket.childProgress.percent}%)`
                          : 'Break this ticket into child items (up to 3 hierarchy levels).'}
                      </p>
                    </div>
                    {capabilities.canWriteWork &&
                      ticket.type !== 'Subtask' &&
                      !(ticket.parent && ticket.parent.parentId) && (
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() => setChildCreateOpen(true)}
                      >
                        + Add child ticket
                      </Button>
                    )}
                  </div>

                  {ticket.childProgress?.total > 0 && (
                    <div className="tolii-child-progress">
                      <div className="tolii-child-progress__bar">
                        <div
                          className="tolii-child-progress__fill"
                          style={{ width: `${ticket.childProgress.percent}%` }}
                        />
                      </div>
                    </div>
                  )}

                  {ticket.children && ticket.children.length > 0 ? (
                    <div className="tolii-hierarchy-list">
                      {ticket.children.map((child) => {
                        const childAssignee = child.assignees?.[0];
                        return (
                          <div
                            key={child._id}
                            className="tolii-hierarchy-item"
                            onClick={() => navigate(`/tickets/${child.ticketId}`)}
                            role="button"
                            tabIndex={0}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                navigate(`/tickets/${child.ticketId}`);
                              }
                            }}
                          >
                            <div className="tolii-hierarchy-item__left">
                              <span className="tolii-ticket-id">{child.ticketId}</span>
                              <span className="tolii-detail-type">{child.type}</span>
                              <span className="tolii-hierarchy-item__title">{child.title}</span>
                            </div>
                            <div className="tolii-hierarchy-item__right">
                              {childAssignee && (
                                <Avatar
                                  initial={childAssignee.avatarInitial}
                                  tone={childAssignee.avatarTone}
                                  src={childAssignee.avatarUrl}
                                  size="sm"
                                />
                              )}
                              <StatusBadge status={child.status} />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="tolii-detail-empty-note">No child tickets yet.</div>
                  )}
                </Card>
              )}

              {/* Linked Tickets */}
              <Card className="tolii-detail-card">
                <div className="tolii-detail-card__head tolii-detail-card__head--row">
                  <div>
                    <h2 className="tolii-detail-card__heading">Linked tickets</h2>
                    <p className="tolii-detail-card__sub">
                      {ticket.links?.length || 0} relationships
                    </p>
                  </div>
                  {capabilities.canWriteWork && (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => setLinkFormOpen((o) => !o)}
                    >
                      {linkFormOpen ? 'Cancel' : '+ Link ticket'}
                    </Button>
                  )}
                </div>

                {linkFormOpen && (
                  <form className="tolii-link-form" onSubmit={handleAddLink}>
                    <Select
                      compact
                      value={linkType}
                      onChange={(e) => setLinkType(e.target.value)}
                      options={LINK_TYPE_OPTIONS}
                    />
                    <Select
                      compact
                      placeholder="Select ticket..."
                      value={linkTargetId}
                      onChange={(e) => setLinkTargetId(e.target.value)}
                      options={allTickets
                        .filter((t) => String(t._id) !== String(ticket._id))
                        .map((t) => ({
                          value: t._id,
                          label: `${t.ticketId} · ${t.type} · ${t.title}`,
                        }))}
                    />
                    <Button
                      type="submit"
                      variant="primary"
                      size="sm"
                      loading={linkingBusy}
                      disabled={!linkTargetId}
                    >
                      Link
                    </Button>
                  </form>
                )}

                {ticket.links && ticket.links.length > 0 ? (
                  <div className="tolii-hierarchy-list">
                    {ticket.links.map((link) => (
                      <div key={`${link.id}-${link.direction}`} className="tolii-hierarchy-item">
                        <div
                          className="tolii-hierarchy-item__left"
                          style={{ cursor: 'pointer', flex: 1 }}
                          onClick={() => navigate(`/tickets/${link.ticket.ticketId}`)}
                          role="button"
                          tabIndex={0}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              navigate(`/tickets/${link.ticket.ticketId}`);
                            }
                          }}
                        >
                          <span className="tolii-link-rel-badge">{link.label}</span>
                          <span className="tolii-ticket-id">{link.ticket.ticketId}</span>
                          <span className="tolii-detail-type">{link.ticket.type}</span>
                          <span className="tolii-hierarchy-item__title">{link.ticket.title}</span>
                        </div>
                        <div className="tolii-hierarchy-item__right">
                          <StatusBadge status={link.ticket.status} />
                          {capabilities.canWriteWork && (
                            <button
                              type="button"
                              className="tolii-att-action-btn"
                              onClick={() => handleRemoveLink(link.id)}
                            >
                              Remove
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="tolii-detail-empty-note">No linked tickets yet.</div>
                )}
              </Card>

              {/* Attachments */}
              <Card className="tolii-detail-card">
                <div className="tolii-detail-card__head tolii-detail-card__head--row">
                  <div>
                    <h2 className="tolii-detail-card__heading">Attachments</h2>
                    <p className="tolii-detail-card__sub">
                      {ticket.attachments?.length || 0} files · added by{' '}
                      {ticket.reporter?.name || 'Team'}
                    </p>
                  </div>
                  <div>
                    {capabilities.canWriteWork && (
                      <>
                        <input
                          ref={attachmentFileRef}
                          type="file"
                          multiple
                          accept=".png,.jpg,.jpeg,.gif,.webp,.mp4,.mov,.webm,.pdf,.txt,.log,.csv,.json,.zip"
                          hidden
                          onChange={handleAttachmentUpload}
                        />
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          loading={uploadingFiles}
                          onClick={() => attachmentFileRef.current?.click()}
                        >
                          + Upload Image / File
                        </Button>
                      </>
                    )}
                  </div>
                </div>

                {ticket.attachments?.length > 0 ? (
                  <div className="tolii-attachments-grid">
                    {ticket.attachments.map((att, idx) => {
                      const hasRealUrl = Boolean(att.url && att.url !== '#');
                      return (
                        <div key={att._id || idx} className="tolii-att-card">
                          <AttachmentThumbnail
                            ticketId={ticket.ticketId || ticket._id}
                            attachment={att}
                            onPreview={(item) => setPreviewAttachment(item)}
                          />
                          <div className="tolii-att-meta">
                            <div className="tolii-att-name">{att.originalName}</div>
                            <div className="tolii-att-info">
                              {att.fileType} · {formatFileSize(att.sizeBytes)}
                              {att.durationLabel ? ` · ${att.durationLabel}` : ''}
                            </div>
                            {hasRealUrl && (
                              <div className="tolii-att-actions">
                                <button
                                  type="button"
                                  className="tolii-att-action-btn"
                                  onClick={() => setPreviewAttachment(att)}
                                >
                                  Preview
                                </button>
                                <button
                                  type="button"
                                  className="tolii-att-action-btn"
                                  onClick={() => handleDownloadAttachment(att)}
                                >
                                  Download
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="tolii-detail-empty-note">No files attached yet.</div>
                )}
              </Card>

              {/* Discussion */}
              <Card className="tolii-detail-card" ref={discussionRef}>
                <div className="tolii-detail-card__head">
                  <h2 className="tolii-detail-card__heading">Discussion</h2>
                  <p className="tolii-detail-card__sub">
                    {ticket.comments?.length || 0} comments · Mention teammates with @
                  </p>
                </div>

                <div className="tolii-comments-list">
                  {(ticket.comments || []).map((c) => (
                    <div key={c._id} className="tolii-comment-item">
                      <Avatar
                        initial={c.author?.avatarInitial || 'U'}
                        tone={c.author?.avatarTone || 'blue'}
                        src={c.author?.avatarUrl}
                        size="sm"
                      />
                      <div className="tolii-comment-body">
                        <div className="tolii-comment-meta">
                          <strong>{c.author?.name || 'Team Member'}</strong>
                          <span>· {c.createdAt ? formatShortDateTime(c.createdAt) : c.displayTime}</span>
                        </div>
                        <p className="tolii-comment-text">
                          {splitCommentMentions(c.text, users).map((seg, segIdx) =>
                            seg.type === 'mention' ? (
                              <span key={segIdx} className="tolii-comment-mention">
                                {seg.value}
                              </span>
                            ) : (
                              <React.Fragment key={segIdx}>{seg.value}</React.Fragment>
                            )
                          )}
                        </p>
                        {Array.isArray(c.attachments) && c.attachments.length > 0 && (
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginTop: '6px' }}>
                            {c.attachments.map((att, attIdx) => {
                              const hasRealUrl = Boolean(att.url && att.url !== '#');
                              return (
                                <div
                                  key={att._id || attIdx}
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '8px',
                                    padding: '4px 8px',
                                    borderRadius: '6px',
                                    border: '1px solid var(--tolii-line)',
                                    background: 'var(--tolii-bg)',
                                    fontSize: '11.5px',
                                  }}
                                >
                                  <span>{att.originalName}</span>
                                  {hasRealUrl && (
                                    <>
                                      <button
                                        type="button"
                                        className="tolii-att-action-btn"
                                        onClick={() => setPreviewAttachment(att)}
                                      >
                                        Preview
                                      </button>
                                      <button
                                        type="button"
                                        className="tolii-att-action-btn"
                                        onClick={() => handleDownloadAttachment(att)}
                                      >
                                        Download
                                      </button>
                                    </>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}
                        <button
                          type="button"
                          className="tolii-comment-reply-btn"
                          onClick={() =>
                            setCommentText((prev) =>
                              prev ? `${prev} @${c.author?.name} ` : `@${c.author?.name} `
                            )
                          }
                        >
                          Reply
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                {capabilities.canWriteWork && (
                  <form className="tolii-comment-form" onSubmit={handlePostComment}>
                    <CommentMentionInput
                      label="Add a comment"
                      rows={2}
                      placeholder="Write a comment... @ to mention"
                      value={commentText}
                      onChange={setCommentText}
                      users={users}
                    />
                    {commentFiles.length > 0 && (
                      <div className="tolii-comment-files-note">
                        Attached: {commentFiles.map((f) => f.name).join(', ')}
                      </div>
                    )}
                    <div className="tolii-comment-actions">
                      <input
                        ref={commentFileRef}
                        type="file"
                        multiple
                        style={{ display: 'none' }}
                        onChange={(e) =>
                          setCommentFiles(Array.from(e.target.files || []))
                        }
                      />
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => commentFileRef.current?.click()}
                      >
                        + Attach file
                      </Button>
                      <Button
                        variant="primary"
                        size="sm"
                        type="submit"
                        loading={postingComment}
                      >
                        Post comment
                      </Button>
                    </div>
                  </form>
                )}
              </Card>
            </div>

            {/* Right Sidebar */}
            <aside className="tolii-detail-aside">
              {/* Workflow & QA Verification */}
              <Card className="tolii-aside-card">
                <h2 className="tolii-detail-card__heading">Workflow & QA verification</h2>
                <p className="tolii-qa-viewer-note">
                  {ticket.status === 'DONE'
                    ? isAuthorizedTester
                      ? `Submitted & completed. As ${user?.name || 'Tester'} (${user?.role}), you can verify this ticket.`
                      : `Submitted & completed. You're viewing as ${user?.name || 'Admin'} (${user?.role}). Verification is restricted to authorized testers.`
                    : ticket.status === 'VERIFIED'
                    ? 'This ticket has passed QA verification.'
                    : `Submit & complete your work when ready so QA testers can verify ${ticket.ticketId}.`}
                </p>

                <div style={{ margin: '10px 0 12px' }}>
                  <StatusBadge status={ticket.status} />
                </div>

                <div className="tolii-qa-actions">
                  {canSubmitComplete && (
                    <Button
                      variant="primary"
                      fullWidth
                      align="left"
                      loading={statusBusy}
                      disabled={!isAssignedMember}
                      title={!isAssignedMember ? 'Only assigned team members can complete this task.' : undefined}
                      onClick={() => setCompleteConfirmOpen(true)}
                    >
                      Submit / Complete Ticket
                    </Button>
                  )}
                  {ticket.status === 'DRAFT' && (
                    <Button
                      variant="secondary"
                      fullWidth
                      align="left"
                      loading={statusBusy}
                      disabled={
                        !isAssignedMember &&
                        String(ticket.reporter?._id || ticket.reporter?.id || '') !==
                          String(user?._id || user?.id || '')
                      }
                      onClick={() => handleStatusAction('TODO')}
                    >
                      Publish Draft to TODO
                    </Button>
                  )}
                  {(ticket.status === 'TODO' || ticket.status === 'DRAFT') && (
                    <Button
                      variant="secondary"
                      fullWidth
                      align="left"
                      loading={statusBusy}
                      disabled={!capabilities.canWriteWork || !isAssignedMember}
                      title={!isAssignedMember ? 'Only assigned team members can start this task.' : undefined}
                      onClick={() => handleStatusAction('IN PROGRESS')}
                    >
                      Start Progress
                    </Button>
                  )}
                  <Button
                    variant={ticket.status === 'DONE' && isAuthorizedTester ? 'primary' : 'secondary'}
                    fullWidth
                    align="left"
                    loading={statusBusy}
                    disabled={!capabilities.canWriteWork || !isAuthorizedTester || ticket.status !== 'DONE'}
                    onClick={() => handleStatusAction('VERIFIED')}
                  >
                    Verify Ticket
                  </Button>
                  {(ticket.status === 'DONE' || ticket.status === 'VERIFIED') && (
                    <Button
                      variant="secondary"
                      fullWidth
                      align="left"
                      loading={statusBusy}
                      disabled={!capabilities.canWriteWork || !canReturnToDev}
                      onClick={() => handleStatusAction('IN PROGRESS')}
                    >
                      Return to Development
                    </Button>
                  )}
                </div>
              </Card>

              {/* Ticket Information */}
              <Card className="tolii-aside-card">
                <h2 className="tolii-detail-card__heading" style={{ marginBottom: '12px' }}>
                  Ticket information
                </h2>

                <div className="tolii-info-rows">
                  <div className="tolii-info-row">
                    <span>Reporter</span>
                    <strong>{ticket.reporter?.name || '—'}</strong>
                  </div>
                  <div className="tolii-info-row">
                    <span>Assignees</span>
                    <strong>
                      {ticket.assignees?.length
                        ? ticket.assignees.map((a) => a.name).join(', ')
                        : 'Unassigned'}
                    </strong>
                  </div>
                  <div className="tolii-info-row">
                    <span>Deadline</span>
                    <strong>{formatFullDate(ticket.deadline, { utcDateOnly: true })}</strong>
                  </div>
                  <div className="tolii-info-row">
                    <span>Module</span>
                    <strong>{ticket.module}</strong>
                  </div>
                  <div className="tolii-info-row">
                    <span>Created</span>
                    <strong>{formatDateTime(ticket.createdAt)}</strong>
                  </div>
                  <div className="tolii-info-row">
                    <span>Last updated</span>
                    <strong>{formatDateTime(ticket.updatedAt)}</strong>
                  </div>
                </div>

                {capabilities.canWriteWork && (
                  <div style={{ marginTop: '14px' }}>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => setAssignModalOpen(true)}
                    >
                      Assign members
                    </Button>
                  </div>
                )}
              </Card>

              {/* Activity History */}
              <Card className="tolii-aside-card">
                <h2 className="tolii-detail-card__heading" style={{ marginBottom: '12px' }}>
                  Activity history
                </h2>

                <ul className="tolii-history-list">
                  {(ticket.activityHistory || []).map((entry, idx) => (
                    <li key={entry._id || idx} className="tolii-history-item">
                      <span className="tolii-history-dot" />
                      <span>
                        {entry.text} ·{' '}
                        {entry.createdAt ? formatShortDateTime(entry.createdAt) : entry.displayTime}
                      </span>
                    </li>
                  ))}
                </ul>
              </Card>
            </aside>
          </div>

          {/* Confirm Submit / Complete Modal */}
          <Modal
            open={completeConfirmOpen}
            onClose={() => !statusBusy && setCompleteConfirmOpen(false)}
            title="Submit & Complete Ticket"
            subtitle={ticket.ticketId}
            width={440}
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <p style={{ fontSize: '13.5px', lineHeight: 1.55, color: 'var(--tolii-ink)' }}>
                Confirm marking <strong>{ticket.ticketId}</strong> ({ticket.title}) as{' '}
                <strong>DONE</strong>?
              </p>
              <p style={{ fontSize: '12.5px', lineHeight: 1.5, color: 'var(--tolii-muted)' }}>
                The ticket will move to the <strong>DONE</strong> column on the Kanban board so
                authorized QA testers can verify it.
              </p>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '4px' }}>
                <Button
                  variant="secondary"
                  disabled={statusBusy}
                  onClick={() => setCompleteConfirmOpen(false)}
                >
                  Cancel
                </Button>
                <Button
                  variant="primary"
                  loading={statusBusy}
                  onClick={() => handleStatusAction('DONE')}
                >
                  Confirm & Complete Ticket
                </Button>
              </div>
            </div>
          </Modal>

          {/* Attachment Preview Lightbox Modal */}
          <Modal
            open={Boolean(previewAttachment)}
            onClose={() => setPreviewAttachment(null)}
            title={previewAttachment?.originalName || 'Attachment Preview'}
            subtitle={
              previewAttachment
                ? `${previewAttachment.fileType} · ${formatFileSize(previewAttachment.sizeBytes)}`
                : ''
            }
            width={760}
          >
            {previewAttachment && (
              <div className="tolii-lightbox-stage">
                <div className="tolii-lightbox-media-wrap">
                  {previewMedia.loading ? (
                    <span style={{ color: '#e2e8f0', fontSize: '13px' }}>
                      Loading attachment preview...
                    </span>
                  ) : previewMedia.error ? (
                    <span style={{ color: '#fecaca', fontSize: '13px' }}>
                      {previewMedia.error}
                    </span>
                  ) : isImageAttachment(previewAttachment) && previewMedia.blobUrl ? (
                    <img
                      src={previewMedia.blobUrl}
                      alt={previewAttachment.originalName}
                      className="tolii-lightbox-img"
                    />
                  ) : isVideoAttachment(previewAttachment) && previewMedia.blobUrl ? (
                    <video
                      src={previewMedia.blobUrl}
                      controls
                      className="tolii-lightbox-video"
                    />
                  ) : (
                    <span style={{ color: '#e2e8f0', fontSize: '13px' }}>
                      Inline preview is not available for this file type. Use Open or Download below.
                    </span>
                  )}
                </div>
                <div className="tolii-lightbox-footer">
                  <span style={{ fontSize: '12px', color: 'var(--tolii-muted)' }}>
                    {previewAttachment.originalName}
                  </span>
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => handleOpenAttachmentTab(previewAttachment)}
                    >
                      Open in New Tab
                    </Button>
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => handleDownloadAttachment(previewAttachment)}
                    >
                      Download
                    </Button>
                  </div>
                </div>
              </div>
            )}
          </Modal>

          {/* Assign Members Modal */}
          <Modal
            open={assignModalOpen}
            onClose={() => setAssignModalOpen(false)}
            title="Assign Team Members"
            subtitle={ticket.ticketId}
            width={400}
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {users.map((u) => {
                const checked = selectedAssigneeIds.includes(u._id);
                return (
                  <label
                    key={u._id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '10px',
                      padding: '8px 10px',
                      border: '1px solid var(--tolii-line)',
                      borderRadius: '8px',
                      cursor: 'pointer',
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setSelectedAssigneeIds((prev) =>
                          prev.includes(u._id)
                            ? prev.filter((x) => x !== u._id)
                            : [...prev, u._id]
                        )
                      }
                    />
                    <Avatar initial={u.avatarInitial} tone={u.avatarTone} src={u.avatarUrl} size="sm" />
                    <span style={{ fontWeight: 600, fontSize: '13px' }}>{u.name}</span>
                    <span style={{ marginLeft: 'auto', fontSize: '11.5px', color: 'var(--tolii-muted)' }}>
                      {u.displayRole || u.role}
                    </span>
                  </label>
                );
              })}
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '8px' }}>
                <Button variant="secondary" onClick={() => setAssignModalOpen(false)}>
                  Cancel
                </Button>
                <Button variant="primary" onClick={handleSaveAssignees}>
                  Save Assignees
                </Button>
              </div>
            </div>
          </Modal>

          {/* Edit Ticket Modal */}
          <Modal
            open={editModalOpen}
            onClose={() => setEditModalOpen(false)}
            title={`Edit ${ticket.ticketId}`}
            width={620}
          >
            <form onSubmit={handleSaveEdit} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <Input
                label="Ticket title"
                required
                value={editForm.title}
                onChange={(e) => setEditForm((f) => ({ ...f, title: e.target.value }))}
              />
              <RichTextEditor
                label="Description"
                required
                minHeight={130}
                value={editForm.description}
                onChange={(val) => setEditForm((f) => ({ ...f, description: val }))}
              />
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr 1fr', gap: '10px' }}>
                <Select
                  label="Type"
                  value={editForm.type}
                  onChange={(e) => {
                    const next = e.target.value;
                    setEditForm((f) => ({
                      ...f,
                      type: next,
                      parentId: next === 'Epic' ? '' : f.parentId,
                    }));
                  }}
                  options={TICKET_TYPES}
                />
                <Select
                  label="Priority"
                  value={editForm.priority}
                  onChange={(e) => setEditForm((f) => ({ ...f, priority: e.target.value }))}
                  options={['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']}
                />
                <Select
                  label="Module"
                  value={editForm.module}
                  onChange={(e) => setEditForm((f) => ({ ...f, module: e.target.value }))}
                  options={
                    editForm.module && !projectModules.includes(editForm.module)
                      ? [editForm.module, ...projectModules]
                      : projectModules
                  }
                />
                <Input
                  label="Deadline"
                  type="date"
                  value={editForm.deadline}
                  onChange={(e) => setEditForm((f) => ({ ...f, deadline: e.target.value }))}
                />
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                <Textarea
                  label="Expected behaviour"
                  rows={2}
                  value={editForm.expectedBehaviour}
                  onChange={(e) => setEditForm((f) => ({ ...f, expectedBehaviour: e.target.value }))}
                />
                <Textarea
                  label="Actual behaviour"
                  rows={2}
                  value={editForm.actualBehaviour}
                  onChange={(e) => setEditForm((f) => ({ ...f, actualBehaviour: e.target.value }))}
                />
              </div>
              <Textarea
                label="Steps to reproduce"
                rows={2}
                value={editForm.stepsToReproduce}
                onChange={(e) => setEditForm((f) => ({ ...f, stepsToReproduce: e.target.value }))}
              />
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '10px' }}>
                <Input
                  label="Device"
                  value={editForm.device}
                  onChange={(e) => setEditForm((f) => ({ ...f, device: e.target.value }))}
                />
                <Input
                  label="Operating system"
                  value={editForm.operatingSystem}
                  onChange={(e) => setEditForm((f) => ({ ...f, operatingSystem: e.target.value }))}
                />
                <Input
                  label="App version"
                  value={editForm.appVersion}
                  onChange={(e) => setEditForm((f) => ({ ...f, appVersion: e.target.value }))}
                />
              </div>
              {editForm.type !== 'Epic' && (
                <Select
                  label="Parent ticket (optional)"
                  placeholder="None (standalone ticket)"
                  value={editForm.parentId}
                  onChange={(e) => setEditForm((f) => ({ ...f, parentId: e.target.value }))}
                  options={allTickets
                    .filter((t) => String(t._id) !== String(ticket._id) && t.type !== 'Subtask')
                    .map((t) => ({
                      value: t._id,
                      label: `${t.ticketId} · ${t.type} · ${t.title}`,
                    }))}
                />
              )}
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '6px' }}>
                <Button variant="secondary" onClick={() => setEditModalOpen(false)}>
                  Cancel
                </Button>
                <Button variant="primary" type="submit">
                  Save Changes
                </Button>
              </div>
            </form>
          </Modal>

          {/* Delete Ticket Confirm Modal */}
          <QuickCreateModal
            open={childCreateOpen}
            onClose={() => setChildCreateOpen(false)}
            defaultParentTicket={ticket}
            onCreated={() => loadTicket()}
          />
          <Modal
            open={deleteConfirmOpen}
            onClose={() => !deleting && setDeleteConfirmOpen(false)}
            title="Delete Ticket"
            subtitle={ticket.ticketId}
            width={420}
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <p style={{ fontSize: '13.5px', lineHeight: 1.55, color: 'var(--tolii-ink)' }}>
                Are you sure you want to permanently delete <strong>{ticket.ticketId}</strong> ({ticket.title})?
              </p>
              <p style={{ fontSize: '12.5px', lineHeight: 1.5, color: 'var(--tolii-muted)' }}>
                This removes all comments, activity history, and attached files for this ticket.
              </p>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '4px' }}>
                <Button
                  variant="secondary"
                  disabled={deleting}
                  onClick={() => setDeleteConfirmOpen(false)}
                >
                  Cancel
                </Button>
                <Button
                  variant="primary"
                  danger
                  loading={deleting}
                  onClick={handleDeleteTicket}
                >
                  Delete Ticket
                </Button>
              </div>
            </div>
          </Modal>
        </>
      )}
    </AppShell>
  );
}
