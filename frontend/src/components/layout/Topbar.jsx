import React, { useState, useEffect, useRef } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useProject } from '../../context/ProjectContext';
import { Avatar } from '../ui/Avatar';
import { BellIcon, MenuIcon, MoonIcon, SearchIcon, SunIcon } from '../ui/Icons';
import { getBreadcrumbs } from '../../utils/breadcrumbs';
import { api } from '../../services/api';
import { applyTheme, getStoredTheme, THEME_STORAGE_KEY, toggleThemeValue } from '../../utils/theme';
import './Topbar.css';

export function Topbar({ breadcrumb = 'Dashboard', onOpenMobileNav }) {
  const { user } = useAuth();
  const { activeProject, activeProjectId, isArchived } = useProject();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchValue, setSearchValue] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const searchWrapRef = useRef(null);
  const [unreadCount, setUnreadCount] = useState(0);
  const [theme, setTheme] = useState(() => getStoredTheme());

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  useEffect(() => {
    const handleStorage = (e) => {
      if (e.key === THEME_STORAGE_KEY) {
        setTheme(e.newValue === 'dark' ? 'dark' : 'light');
      }
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, []);

  useEffect(() => {
    if (!user) return undefined;
    let active = true;
    const fetchUnread = () => {
      api
        .getNotifications(activeProjectId ? { projectId: activeProjectId } : {})
        .then((res) => {
          if (active) setUnreadCount(res.unreadCount || 0);
        })
        .catch(() => {});
    };

    fetchUnread();

    const handleNotifUpdated = (e) => {
      if (typeof e?.detail?.unreadCount === 'number') {
        setUnreadCount(e.detail.unreadCount);
      } else {
        fetchUnread();
      }
    };

    window.addEventListener('tolii:notifications-updated', handleNotifUpdated);
    return () => {
      active = false;
      window.removeEventListener('tolii:notifications-updated', handleNotifUpdated);
    };
  }, [user, location.pathname, activeProjectId]);

  useEffect(() => {
    const handleOutside = (e) => {
      if (searchWrapRef.current && !searchWrapRef.current.contains(e.target)) {
        setSearchOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  useEffect(() => {
    setSearchResults([]);
    setSearchOpen(false);
  }, [activeProjectId]);

  useEffect(() => {
    const q = searchValue.trim();
    if (q.length < 2 || !activeProjectId) {
      setSearchResults([]);
      setSearchLoading(false);
      return undefined;
    }
    const controller = new AbortController();
    let active = true;
    setSearchLoading(true);
    const timer = setTimeout(() => {
      api
        .getTickets({ search: q, limit: 6 }, { signal: controller.signal })
        .then((res) => {
          if (active) setSearchResults(res.tickets || []);
        })
        .catch((err) => {
          if (active && err?.name !== 'AbortError') setSearchResults([]);
        })
        .finally(() => {
          if (active) setSearchLoading(false);
        });
    }, 200);
    return () => {
      active = false;
      clearTimeout(timer);
      controller.abort();
    };
  }, [searchValue, activeProjectId]);

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    const q = searchValue.trim();
    if (!q) return;
    setSearchOpen(false);
    navigate(`/tickets?search=${encodeURIComponent(q)}`);
  };

  const breadcrumbs = getBreadcrumbs({
    pathname: location.pathname,
    search: location.search,
    state: location.state,
    breadcrumb,
    rootLabel: activeProject ? `${activeProject.name} (${activeProject.projectKey})` : 'Workspace',
  });

  return (
    <header className="tolii-topbar">
      <div className="tolii-topbar__left">
        <button
          type="button"
          className="tolii-topbar__menu-btn"
          onClick={onOpenMobileNav}
          aria-label="Open navigation menu"
        >
          <MenuIcon size={18} />
        </button>
        <Link to="/" className="tolii-topbar__brand" aria-label="Go to Team Dashboard home">
          <img src="/tolii-logo.png?v=2" alt="TOLII" className="tolii-topbar__logo tolii-logo--light" />
          <img src="/tolii-logo-dark.png?v=2" alt="TOLII" className="tolii-topbar__logo tolii-logo--dark" />
        </Link>
        {activeProject && (
          <span
            className={`tolii-topbar-project-pill ${
              isArchived ? 'tolii-topbar-project-pill--archived' : ''
            }`}
            title={`${activeProject.name} (${activeProject.projectKey})`}
          >
            {activeProject.projectKey}
            {isArchived ? ' · Archived' : ''}
          </span>
        )}
        <nav className="tolii-breadcrumb" aria-label="Breadcrumb">
          {breadcrumbs.map((crumb, idx) => {
            const isLast = idx === breadcrumbs.length - 1;
            return (
              <React.Fragment key={`${crumb.label}-${idx}`}>
                {idx > 0 && <span className="tolii-breadcrumb__sep">/</span>}
                <Link
                  to={crumb.to}
                  className={isLast ? 'tolii-breadcrumb__current' : 'tolii-breadcrumb__root'}
                >
                  {crumb.label}
                </Link>
              </React.Fragment>
            );
          })}
        </nav>
      </div>

      <div className="tolii-topbar__right">
        <form className="tolii-topbar-search" ref={searchWrapRef} onSubmit={handleSearchSubmit}>
          <span className="tolii-topbar-search__icon">
            <SearchIcon size={14} />
          </span>
          <input
            type="text"
            className="tolii-topbar-search__input"
            placeholder="Search tickets..."
            value={searchValue}
            onFocus={() => {
              if (searchValue.trim().length >= 2) setSearchOpen(true);
            }}
            onChange={(e) => {
              const val = e.target.value;
              setSearchValue(val);
              setSearchOpen(val.trim().length >= 2);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setSearchOpen(false);
            }}
            aria-label="Search workspace"
          />
          {searchOpen && searchValue.trim().length >= 2 && (
            <div className="tolii-topbar-search__dropdown" role="listbox" aria-label="Ticket search results">
              {searchLoading ? (
                <div className="tolii-topbar-search__empty">Searching...</div>
              ) : searchResults.length === 0 ? (
                <div className="tolii-topbar-search__empty">No matching tickets found.</div>
              ) : (
                <>
                  {searchResults.map((t) => (
                    <button
                      key={t._id}
                      type="button"
                      className="tolii-topbar-search__item"
                      onClick={() => {
                        setSearchOpen(false);
                        navigate(`/tickets/${t.ticketId}`, {
                          state: {
                            from: 'tickets',
                            fromPath: `/tickets?search=${encodeURIComponent(searchValue.trim())}`,
                          },
                        });
                      }}
                    >
                      <span className="tolii-topbar-search__id">{t.ticketId}</span>
                      <span className="tolii-topbar-search__title">{t.title}</span>
                      <span className="tolii-topbar-search__meta">{t.type} · {t.status}</span>
                    </button>
                  ))}
                  <button
                    type="submit"
                    className="tolii-topbar-search__all"
                  >
                    View all results for &ldquo;{searchValue.trim()}&rdquo;
                  </button>
                </>
              )}
            </div>
          )}
        </form>

        <button
          type="button"
          className="tolii-topbar-bell"
          onClick={() => navigate('/notifications')}
          aria-label={unreadCount > 0 ? `${unreadCount} unread notifications` : 'Notifications'}
          title={unreadCount > 0 ? `${unreadCount} unread notifications` : 'Notifications'}
        >
          <BellIcon size={15} />
          {unreadCount > 0 && <span className="tolii-topbar-bell__dot" />}
        </button>

        <button
          type="button"
          className="tolii-topbar-bell"
          onClick={() => navigate('/help')}
          aria-label="Help & Workspace Guide"
          title="Help & Workspace Guide"
        >
          <span className="tolii-topbar-help-mark">?</span>
        </button>

        <button
          type="button"
          className="tolii-topbar-bell tolii-topbar-theme-btn"
          onClick={() => setTheme((prev) => toggleThemeValue(prev))}
          aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
          aria-pressed={theme === 'dark'}
          title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
        >
          {theme === 'dark' ? <SunIcon size={15} /> : <MoonIcon size={15} />}
        </button>

        <button
          type="button"
          className="tolii-topbar-profile-btn"
          onClick={() => navigate('/settings')}
          aria-label="Open Settings"
          title="Settings"
        >
          <Avatar
            initial={user?.avatarInitial || 'K'}
            tone={user?.avatarTone || 'green'}
            src={user?.avatarUrl}
            size="md"
          />
        </button>
      </div>
    </header>
  );
}
