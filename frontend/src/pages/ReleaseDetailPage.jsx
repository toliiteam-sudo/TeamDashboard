import React, { useEffect, useState, useCallback, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { AppShell } from '../components/layout/AppShell';
import { Card } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { ReleaseStatusBadge, StatusBadge } from '../components/ui/Badge';
import { useProject } from '../context/ProjectContext';
import { api } from '../services/api';
import './ReleaseDetailPage.css';

function formatReleaseDate(dateVal) {
  if (!dateVal) return '—';
  return new Date(dateVal).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export function ReleaseDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { activeProjectId, activeProject, capabilities } = useProject();
  const abortRef = useRef(null);

  const [release, setRelease] = useState(null);
  const [linkedTickets, setLinkedTickets] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadRelease = useCallback(async () => {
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
      const res = await api.getRelease(id, { signal: controller.signal });
      if (controller.signal.aborted) return;
      if (res.release?.projectId && String(res.release.projectId) !== String(activeProjectId)) {
        navigate('/releases', { replace: true });
        return;
      }
      setRelease(res.release);
      setLinkedTickets(res.linkedTickets || []);
    } catch (err) {
      if (err.name === 'AbortError' || controller.signal.aborted) return;
      if (err.status === 403 || err.status === 404) {
        navigate('/releases', { replace: true });
        return;
      }
      setError(err.message || 'Unable to load release details.');
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
      }
    }
  }, [id, activeProjectId, navigate]);

  useEffect(() => {
    loadRelease();
    return () => {
      if (abortRef.current) {
        abortRef.current.abort();
      }
    };
  }, [loadRelease]);

  const handleArchive = async () => {
    if (!release) return;
    try {
      const res = await api.archiveRelease(release._id);
      setRelease(res.release);
    } catch (err) {
      setError(err.message || 'Unable to archive release.');
    }
  };

  return (
    <AppShell breadcrumb="Release Details">
      <div className="tolii-page-header">
        <div>
          <h1 className="tolii-page-title">Release Details</h1>
          <p className="tolii-page-subtitle">
            Release Management / {release?.name || 'Release'}
          </p>
        </div>
        <div className="tolii-page-actions">
          <Button variant="primary" size="md" onClick={() => navigate('/releases')}>
            Back to Releases
          </Button>
        </div>
      </div>

      {error && <div className="tolii-error-banner">{error}</div>}

      {loading && !release ? (
        <Card>
          <div className="tolii-state-message">Loading release details...</div>
        </Card>
      ) : !release ? (
        <Card>
          <div className="tolii-state-message">Release not found.</div>
        </Card>
      ) : (
        <div className="tolii-rel-detail-stack">
          <Card tint className="tolii-featured-release">
            <div className="tolii-featured-release__top">
              <span className="tolii-featured-release__kicker">
                {(release.platform || 'ANDROID').toUpperCase()} BUILD /{' '}
                {(release.framework || 'FLUTTER').toUpperCase()}
              </span>
              <ReleaseStatusBadge status={release.status || 'Current'} />
            </div>

            <h2 className="tolii-featured-release__title">
              {release.name || `${activeProject?.projectKey || 'Project'} v${release.version}`}
            </h2>

            <div className="tolii-featured-release__meta">
              Version {release.version} · Build {release.buildNumber} · Released{' '}
              {formatReleaseDate(release.releaseDate)} ·{' '}
              {release.createdBy?.name || 'Kuldip'}
            </div>

            <p className="tolii-featured-release__desc">{release.releaseNotes}</p>

            <div className="tolii-featured-release__source">
              APK source: {release.apkSource || 'Google Drive · restricted team link'}
            </div>

            <div className="tolii-featured-release__actions">
              <Button
                variant="primary"
                size="md"
                disabled={!release.apkUrl || release.apkUrl === '#'}
                onClick={() => {
                  if (release.apkUrl && release.apkUrl !== '#') {
                    window.open(release.apkUrl, '_blank', 'noopener,noreferrer');
                  }
                }}
              >
                {release.apkUrl && release.apkUrl !== '#' ? 'Open APK ↗' : 'No APK Link Provided'}
              </Button>
              {release.status === 'Current' && capabilities.canWriteWork && (
                <Button variant="secondary" size="md" onClick={handleArchive}>
                  Archive Release
                </Button>
              )}
            </div>
          </Card>

          <Card padding="none" className="tolii-rel-notes-card">
            <div className="tolii-rel-notes-card__head">
              <h2 className="tolii-card-title">Release notes</h2>
              <p className="tolii-card-subtitle">
                Build {release.buildNumber} · {release.platform || 'Android'} QA handoff
              </p>
            </div>

            <div className="tolii-rel-notes-list">
              {linkedTickets.map((t) => (
                <div
                  key={t._id}
                  className="tolii-rel-notes-row"
                  onClick={() => navigate(`/tickets/${t.ticketId}`)}
                >
                  <div className="tolii-rel-notes-row__left">
                    <span className="tolii-ticket-id">{t.ticketId}</span>
                    <span className="tolii-rel-notes-row__title">{t.title}</span>
                  </div>
                  <StatusBadge status={t.status} />
                </div>
              ))}
            </div>
          </Card>

          <Card>
            <h2 className="tolii-card-title">Tester checklist</h2>
            <p className="tolii-rel-checklist-body">
              {release.checklistNote ||
                `Install build ${release.buildNumber} from the team Drive link. Confirm the app version before reproducing a ticket. Updates to ticket verification belong in the individual QA handoff.`}
            </p>
          </Card>
        </div>
      )}
    </AppShell>
  );
}
