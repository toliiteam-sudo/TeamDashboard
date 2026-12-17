import React, { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { AppShell } from '../components/layout/AppShell';
import { Card } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Tabs } from '../components/ui/Tabs';
import { ClockIcon } from '../components/ui/Icons';
import { useAuth } from '../context/AuthContext';
import { useProject } from '../context/ProjectContext';
import { formatShortDateTime } from '../utils/formatters';
import { api } from '../services/api';
import './NotificationsPage.css';

function CategoryIcon({ category }) {
  switch (category) {
    case 'Assignment':
      return (
        <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 3v6h8" />
          <polyline points="9.5 6.5 12 9 9.5 11.5" />
        </svg>
      );
    case 'Comment':
      return (
        <svg width="15" height="15" viewBox="0 0 16 16" fill="currentColor">
          <path d="M8 2.2l1.4 3.9 3.9 1.4-3.9 1.4L8 12.8 6.6 8.9 2.7 7.5l3.9-1.4L8 2.2z" />
        </svg>
      );
    case 'Status change':
      return (
        <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M3.5 6h9l-2.2-2.2" />
          <path d="M12.5 10h-9l2.2 2.2" />
        </svg>
      );
    case 'Deadline approaching':
      return <ClockIcon size={15} />;
    case 'Overdue':
      return (
        <span style={{ fontWeight: 800, fontSize: '14px', lineHeight: 1 }}>!</span>
      );
    case 'APK release':
      return (
        <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M8 2.8v8" />
          <polyline points="5 8 8 11 11 8" />
          <line x1="3.5" y1="13.2" x2="12.5" y2="13.2" />
        </svg>
      );
    case 'QA verification failed':
      return (
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
          <line x1="4.5" y1="4.5" x2="11.5" y2="11.5" />
          <line x1="11.5" y1="4.5" x2="4.5" y2="11.5" />
        </svg>
      );
    case 'Ticket created':
      return (
        <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
          <line x1="8" y1="3.5" x2="8" y2="12.5" />
          <line x1="3.5" y1="8" x2="12.5" y2="8" />
        </svg>
      );
    case 'Mention':
      return (
        <span style={{ fontWeight: 700, fontSize: '13px', lineHeight: 1 }}>@</span>
      );
    case 'Due date':
      return <ClockIcon size={15} />;
    case 'Ticket deleted':
      return (
        <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M3.5 4.5h9" />
          <path d="M6 4.5V3h4v1.5" />
          <path d="M5 4.5l.6 8.2h4.8l.6-8.2" />
        </svg>
      );
    default:
      return <ClockIcon size={15} />;
  }
}

export function NotificationsPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { activeProjectId } = useProject();
  const abortRef = useRef(null);
  const [notifications, setNotifications] = useState([]);
  const [activeTab, setActiveTab] = useState('all');
  const [loading, setLoading] = useState(true);
  const [markingAll, setMarkingAll] = useState(false);
  const [error, setError] = useState('');

  const loadNotifications = useCallback(async () => {
    if (!activeProjectId) {
      setNotifications([]);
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
      const res = await api.getNotifications(
        { projectId: activeProjectId },
        { signal: controller.signal }
      );
      if (controller.signal.aborted) return;
      setNotifications(res.notifications || []);
    } catch (err) {
      if (err.name === 'AbortError' || controller.signal.aborted) return;
      setError(err.message || 'Unable to load notifications.');
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
      }
    }
  }, [activeProjectId]);

  useEffect(() => {
    setNotifications([]);
    loadNotifications();
    return () => {
      if (abortRef.current) {
        abortRef.current.abort();
      }
    };
  }, [loadNotifications]);

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  const tabs = useMemo(
    () => [
      { key: 'all', label: 'All' },
      { key: 'unread', label: `Unread · ${unreadCount}` },
      { key: 'read', label: 'Read' },
      { key: 'mentions', label: 'Mentions' },
      { key: 'my_activity', label: 'My Activity' },
    ],
    [unreadCount]
  );

  const visibleNotifications = useMemo(() => {
    if (activeTab === 'unread') return notifications.filter((n) => !n.read);
    if (activeTab === 'read') return notifications.filter((n) => n.read);
    if (activeTab === 'mentions') {
      return notifications.filter((n) => n.category === 'Mention');
    }
    if (activeTab === 'my_activity') {
      const uid = String(user?._id || user?.id || '');
      return notifications.filter((n) => n.actorId && String(n.actorId) === uid);
    }
    return notifications;
  }, [notifications, activeTab, user]);

  const handleMarkRead = async (id) => {
    try {
      await api.markNotificationRead(id);
      setNotifications((prev) => {
        const next = prev.map((n) => (n._id === id ? { ...n, read: true } : n));
        const nextUnread = next.filter((n) => !n.read).length;
        window.dispatchEvent(
          new CustomEvent('tolii:notifications-updated', {
            detail: { unreadCount: nextUnread },
          })
        );
        return next;
      });
    } catch (err) {
      setError(err.message);
    }
  };

  const handleMarkAllRead = async () => {
    if (unreadCount === 0) return;
    setMarkingAll(true);
    setError('');
    try {
      await api.markAllNotificationsRead({ projectId: activeProjectId });
      setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
      window.dispatchEvent(
        new CustomEvent('tolii:notifications-updated', {
          detail: { unreadCount: 0 },
        })
      );
    } catch (err) {
      setError(err.message);
    } finally {
      setMarkingAll(false);
    }
  };

  const handleOpen = (n) => {
    if (n.actionUrl) {
      navigate(n.actionUrl);
    } else if (n.ticketId) {
      navigate(`/tickets/${n.ticketId}`);
    } else {
      navigate('/releases');
    }
  };

  return (
    <AppShell breadcrumb="Notifications">
      <div className="tolii-page-header">
        <div>
          <h1 className="tolii-page-title">Notifications</h1>
          <p className="tolii-page-subtitle">
            Stay current with assignments, QA handoffs, and builds.
          </p>
        </div>
        <div className="tolii-page-actions">
          <Button
            variant="primary"
            size="md"
            loading={markingAll}
            disabled={unreadCount === 0}
            onClick={handleMarkAllRead}
          >
            Mark all as read
          </Button>
        </div>
      </div>

      <div className="tolii-notif-tabs">
        <Tabs tabs={tabs} activeKey={activeTab} onChange={setActiveTab} />
      </div>

      {error && <div className="tolii-error-banner">{error}</div>}

      <Card padding="none" className="tolii-notif-card">
        {loading && notifications.length === 0 ? (
          <div className="tolii-state-message">Loading notifications...</div>
        ) : visibleNotifications.length === 0 ? (
          <div className="tolii-notif-empty">
            <div className="tolii-notif-empty__title">
              {activeTab === 'unread'
                ? "You're all caught up!"
                : activeTab === 'read'
                ? 'No read notifications yet'
                : activeTab === 'mentions'
                ? 'No mentions yet'
                : activeTab === 'my_activity'
                ? 'No activity notifications yet'
                : 'No notifications yet'}
            </div>
            <div className="tolii-notif-empty__sub">
              {activeTab === 'unread'
                ? 'No new notifications.'
                : activeTab === 'read'
                ? 'Notifications you mark as read will appear here.'
                : 'Updates on assignments, QA handoffs, and builds will appear here.'}
            </div>
          </div>
        ) : (
          <div className="tolii-notif-list">
            {visibleNotifications.map((n) => {
              const isOverdue = n.category === 'Overdue';
              return (
                <div
                  key={n._id}
                  className={`tolii-notif-row ${!n.read ? 'tolii-notif-row--unread' : ''}`}
                >
                  <div
                    className={`tolii-notif-icon ${
                      isOverdue ? 'tolii-notif-icon--danger' : ''
                    }`}
                  >
                    <CategoryIcon category={n.category} />
                  </div>

                  <div className="tolii-notif-body" onClick={() => handleOpen(n)}>
                    <div className="tolii-notif-category">{n.category}</div>
                    <div className="tolii-notif-title">{n.title}</div>
                    <div className="tolii-notif-sub">{n.subLabel}</div>
                  </div>

                  <div className="tolii-notif-right">
                    <span className="tolii-notif-time">
                      {n.createdAt ? formatShortDateTime(n.createdAt) : n.displayTime}
                    </span>
                    {!n.read ? (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => handleMarkRead(n._id)}
                      >
                        Mark read
                      </Button>
                    ) : (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => handleOpen(n)}
                      >
                        Open
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>
    </AppShell>
  );
}
