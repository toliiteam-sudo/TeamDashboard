import React, { useState, useEffect } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { Avatar } from '../ui/Avatar';
import { BellIcon, MenuIcon, SearchIcon } from '../ui/Icons';
import { api } from '../../services/api';
import './Topbar.css';

export function Topbar({ breadcrumb = 'Dashboard', onOpenMobileNav }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchValue, setSearchValue] = useState('');
  const [unreadCount, setUnreadCount] = useState(0);

  useEffect(() => {
    if (!user) return undefined;
    let active = true;
    const fetchUnread = () => {
      api
        .getNotifications()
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
  }, [user, location.pathname]);

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    const q = searchValue.trim();
    if (!q) return;
    navigate(`/tickets?search=${encodeURIComponent(q)}`);
  };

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
        <div className="tolii-breadcrumb">
          <span className="tolii-breadcrumb__root">Workspace</span>
          <span className="tolii-breadcrumb__sep">/</span>
          <span className="tolii-breadcrumb__current">{breadcrumb}</span>
        </div>
      </div>

      <div className="tolii-topbar__right">
        <form className="tolii-topbar-search" onSubmit={handleSearchSubmit}>
          <span className="tolii-topbar-search__icon">
            <SearchIcon size={14} />
          </span>
          <input
            type="text"
            className="tolii-topbar-search__input"
            placeholder="Search workspace"
            value={searchValue}
            onChange={(e) => setSearchValue(e.target.value)}
            aria-label="Search workspace"
          />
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

        <Avatar
          initial={user?.avatarInitial || 'K'}
          tone={user?.avatarTone || 'green'}
          size="md"
        />
      </div>
    </header>
  );
}
