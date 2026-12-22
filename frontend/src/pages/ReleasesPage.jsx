import React, { useEffect, useState, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { AppShell } from '../components/layout/AppShell';
import { Card } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Avatar } from '../components/ui/Avatar';
import { ReleaseStatusBadge } from '../components/ui/Badge';
import { Input, Textarea } from '../components/ui/Input';
import { Modal } from '../components/ui/Modal';
import { useProject } from '../context/ProjectContext';
import { api } from '../services/api';
import './ReleasesPage.css';

function formatReleaseDate(dateVal) {
  if (!dateVal) return '—';
  return new Date(dateVal).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export function ReleasesPage() {
  const navigate = useNavigate();
  const { activeProjectId, activeProject, capabilities } = useProject();
  const abortRef = useRef(null);
  const [releases, setReleases] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selectedRelease, setSelectedRelease] = useState(null);
  const [addOpen, setAddOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [availableTickets, setAvailableTickets] = useState([]);
  const [selectedTicketIds, setSelectedTicketIds] = useState([]);

  const [form, setForm] = useState({
    name: '',
    version: '',
    buildNumber: '',
    apkUrl: '',
    releaseNotes: '',
  });

  const loadReleases = useCallback(async () => {
    if (!activeProjectId) {
      setReleases([]);
      setAvailableTickets([]);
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
      const [res, ticketsRes] = await Promise.all([
        api.getReleases({ signal: controller.signal }),
        api.getTickets({ limit: 50, sort: 'newest' }, { signal: controller.signal }),
      ]);
      if (controller.signal.aborted) return;
      setReleases(res.releases || []);
      setAvailableTickets(ticketsRes.tickets || []);
    } catch (err) {
      if (err.name === 'AbortError' || controller.signal.aborted) return;
      setError(err.message || 'Unable to load releases.');
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
      }
    }
  }, [activeProjectId]);

  useEffect(() => {
    setReleases([]);
    setAvailableTickets([]);
    setSelectedRelease(null);
    setAddOpen(false);
    setSelectedTicketIds([]);
    loadReleases();
    return () => {
      if (abortRef.current) {
        abortRef.current.abort();
      }
    };
  }, [loadReleases]);

  const currentRelease =
    releases.find((r) => r.status === 'Current' || r.isCurrent) || releases[0];

  const handleArchive = async (releaseId) => {
    try {
      await api.archiveRelease(releaseId);
      await loadReleases();
    } catch (err) {
      setError(err.message || 'Unable to archive release.');
    }
  };

  const handleCreate = async (e) => {
    e.preventDefault();
    if (!form.version.trim() || !form.buildNumber) return;
    setSaving(true);
    setError('');
    try {
      await api.createRelease({
        name: form.name.trim() || `${activeProject?.projectKey || 'Project'} v${form.version.trim()}`,
        version: form.version.trim(),
        buildNumber: Number(form.buildNumber),
        apkUrl: form.apkUrl.trim() || '#',
        releaseNotes: form.releaseNotes.trim(),
        markAsCurrent: true,
        linkedTickets: selectedTicketIds,
      });
      setForm({ name: '', version: '', buildNumber: '', apkUrl: '', releaseNotes: '' });
      setSelectedTicketIds([]);
      setAddOpen(false);
      await loadReleases();
    } catch (err) {
      setError(err.message || 'Could not create release.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <AppShell breadcrumb="Release Management">
      <div className="tolii-page-header">
        <div>
          <h1 className="tolii-page-title">Release Management</h1>
          <p className="tolii-page-subtitle">
            Manage Flutter builds and share APK releases with the team.
          </p>
        </div>
        {capabilities.canWriteWork && (
          <div className="tolii-page-actions">
            <Button variant="primary" size="md" onClick={() => setAddOpen(true)}>
              + Add New Release
            </Button>
          </div>
        )}
      </div>

      {error && <div className="tolii-error-banner">{error}</div>}

      {loading && releases.length === 0 ? (
        <Card>
          <div className="tolii-state-message">Loading Flutter releases...</div>
        </Card>
      ) : (
        <div className="tolii-releases-stack">
          {currentRelease && (
            <Card tint className="tolii-featured-release">
              <div className="tolii-featured-release__top">
                <span className="tolii-featured-release__kicker">
                  {(currentRelease.platform || 'ANDROID').toUpperCase()} BUILD /{' '}
                  {(currentRelease.framework || 'FLUTTER').toUpperCase()}
                </span>
                <ReleaseStatusBadge status={currentRelease.status || 'Current'} />
              </div>

              <h2 className="tolii-featured-release__title">
                {currentRelease.name || `${activeProject?.projectKey || 'Project'} v${currentRelease.version}`}
              </h2>

              <div className="tolii-featured-release__meta">
                Version {currentRelease.version} · Build {currentRelease.buildNumber} · Released{' '}
                {formatReleaseDate(currentRelease.releaseDate)} ·{' '}
                {currentRelease.createdBy?.name || 'Kuldip'}
              </div>

              <p className="tolii-featured-release__desc">
                {currentRelease.releaseNotes ||
                  'This release improves booking confirmation and payment reliability and includes fixes for Android profile uploads.'}
              </p>

              <div className="tolii-featured-release__source">
                APK source: {currentRelease.apkSource || 'Google Drive · restricted team link'}
              </div>

              <div className="tolii-featured-release__actions">
                <Button
                  variant="primary"
                  size="md"
                  onClick={() => {
                    if (currentRelease.apkUrl && currentRelease.apkUrl !== '#') {
                      window.open(currentRelease.apkUrl, '_blank', 'noopener,noreferrer');
                    } else {
                      setSelectedRelease(currentRelease);
                    }
                  }}
                >
                  Open APK ↗
                </Button>
                <Button
                  variant="secondary"
                  size="md"
                  onClick={() => navigate(`/releases/${currentRelease._id}`)}
                >
                  View Details
                </Button>
              </div>
            </Card>
          )}

          <Card padding="none" className="tolii-tickets-table-card">
            <div className="tolii-releases-history-head">
              <h2 className="tolii-card-title">Release history</h2>
              <p className="tolii-card-subtitle">
                Version and build records. APKs are shared via Google Drive.
              </p>
            </div>

            <div className="tolii-table-scroll">
              <table className="tolii-tickets-table">
                <thead>
                  <tr>
                    <th>Release name</th>
                    <th>Version</th>
                    <th>Build</th>
                    <th>Release date</th>
                    <th>Status</th>
                    <th>Created by</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {releases.map((rel) => (
                    <tr key={rel._id}>
                      <td>
                        <span
                          className="tolii-ticket-id"
                          style={{ cursor: 'pointer' }}
                          onClick={() => navigate(`/releases/${rel._id}`)}
                        >
                          {rel.name || `${activeProject?.projectKey || 'Project'} v${rel.version}`}
                        </span>
                      </td>
                      <td className="tolii-tickets-table__title">{rel.version}</td>
                      <td className="tolii-tickets-table__muted">{rel.buildNumber}</td>
                      <td className="tolii-tickets-table__muted">
                        {formatReleaseDate(rel.releaseDate)}
                      </td>
                      <td>
                        <ReleaseStatusBadge status={rel.status || 'Archived'} />
                      </td>
                      <td>
                        <div className="tolii-table-user">
                          <Avatar
                            initial={rel.createdBy?.avatarInitial || 'K'}
                            tone={rel.createdBy?.avatarTone || 'green'}
                            src={rel.createdBy?.avatarUrl}
                            size="sm"
                          />
                          <span>{rel.createdBy?.name || 'Kuldip'}</span>
                        </div>
                      </td>
                      <td>
                        <div className="tolii-release-row-actions">
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => navigate(`/releases/${rel._id}`)}
                          >
                            Details
                          </Button>
                          {rel.status === 'Current' && capabilities.canWriteWork && (
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => handleArchive(rel._id)}
                            >
                              Archive
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {/* Release Details Modal */}
      <Modal
        open={Boolean(selectedRelease)}
        onClose={() => setSelectedRelease(null)}
        title={selectedRelease?.name || 'Release Details'}
        subtitle={
          selectedRelease
            ? `Version ${selectedRelease.version} · Build ${selectedRelease.buildNumber} · ${formatReleaseDate(
                selectedRelease.releaseDate
              )}`
            : ''
        }
      >
        {selectedRelease && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <ReleaseStatusBadge status={selectedRelease.status} />
            <p style={{ fontSize: '13px', color: 'var(--tolii-ink)', lineHeight: 1.55 }}>
              {selectedRelease.releaseNotes || 'No release notes recorded.'}
            </p>
            <div style={{ fontSize: '12px', color: 'var(--tolii-muted)' }}>
              APK Link: {selectedRelease.apkUrl}
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <Button variant="secondary" onClick={() => setSelectedRelease(null)}>
                Close
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Add New Release Modal */}
      <Modal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title="Add New Release"
        subtitle="Publish a new Flutter Android APK build to the team."
      >
        <form onSubmit={handleCreate} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
            <Input
              label="Version"
              required
              placeholder="e.g. 1.2.1"
              value={form.version}
              onChange={(e) => setForm((f) => ({ ...f, version: e.target.value }))}
            />
            <Input
              label="Build number"
              type="number"
              required
              placeholder="e.g. 26"
              value={form.buildNumber}
              onChange={(e) => setForm((f) => ({ ...f, buildNumber: e.target.value }))}
            />
          </div>
          <Input
            label="Release name"
            placeholder={`e.g. ${activeProject?.projectKey || 'PROJ'} v1.2.1 (optional)`}
            value={form.name}
            onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
          />
          <Input
            label="Google Drive APK link"
            placeholder="https://drive.google.com/..."
            value={form.apkUrl}
            onChange={(e) => setForm((f) => ({ ...f, apkUrl: e.target.value }))}
          />
          <Textarea
            label="Release notes"
            rows={3}
            placeholder="Summary of bug fixes, QA verifications, and build changes."
            value={form.releaseNotes}
            onChange={(e) => setForm((f) => ({ ...f, releaseNotes: e.target.value }))}
          />
          {availableTickets.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <label className="tolii-field__label">Link tickets included in this build (optional)</label>
              <div
                style={{
                  maxHeight: '130px',
                  overflowY: 'auto',
                  border: '1px solid var(--tolii-line)',
                  borderRadius: '8px',
                  padding: '6px 8px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '4px',
                }}
              >
                {availableTickets.map((t) => {
                  const checked = selectedTicketIds.includes(t.ticketId);
                  return (
                    <label
                      key={t._id}
                      style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', cursor: 'pointer' }}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setSelectedTicketIds((prev) =>
                            prev.includes(t.ticketId)
                              ? prev.filter((id) => id !== t.ticketId)
                              : [...prev, t.ticketId]
                          )
                        }
                      />
                      <span className="tolii-ticket-id">{t.ticketId}</span>
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {t.title}
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '6px' }}>
            <Button variant="secondary" onClick={() => setAddOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" type="submit" loading={saving}>
              Publish Release
            </Button>
          </div>
        </form>
      </Modal>
    </AppShell>
  );
}
