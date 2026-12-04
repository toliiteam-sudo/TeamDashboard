import React from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { Avatar } from '../ui/Avatar';
import {
  DashboardIcon,
  KanbanIcon,
  ListIcon,
  CheckIcon,
  TeamIcon,
  CubeIcon,
  BellIcon,
  SettingsIcon,
  LogoutIcon,
} from '../ui/Icons';
import './Sidebar.css';

const WORKSPACE_LINKS = [
  { to: '/', label: 'Dashboard', icon: DashboardIcon, end: true },
  { to: '/kanban', label: 'Kanban Board', icon: KanbanIcon },
  { to: '/tickets', label: 'All Tickets', icon: ListIcon },
  { to: '/my-tasks', label: 'My Tasks', icon: CheckIcon },
  { to: '/team', label: 'Team', icon: TeamIcon },
];

const MANAGEMENT_LINKS = [
  { to: '/releases', label: 'Releases', icon: CubeIcon },
  { to: '/notifications', label: 'Notifications', icon: BellIcon },
  { to: '/settings', label: 'Settings', icon: SettingsIcon },
];

export function Sidebar({ mobileOpen, onCloseMobile }) {
  const { user, signOut } = useAuth();
  const navigate = useNavigate();

  const handleLogout = () => {
    signOut();
    navigate('/login');
  };

  return (
    <>
      {mobileOpen && (
        <div className="tolii-sidebar-backdrop" onClick={onCloseMobile} aria-hidden="true" />
      )}
      <aside className={`tolii-sidebar ${mobileOpen ? 'tolii-sidebar--open' : ''}`}>
        <div className="tolii-sidebar__brand">
          <div className="tolii-brand-mark">T</div>
          <div className="tolii-brand-text">
            <span className="tolii-brand-title">TOLII</span>
            <span className="tolii-brand-sub">Team Workspace</span>
          </div>
        </div>

        <nav className="tolii-sidebar__nav" aria-label="Workspace navigation">
          <div className="tolii-nav-section">
            <div className="tolii-nav-section__label">WORKSPACE</div>
            {WORKSPACE_LINKS.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  onClick={onCloseMobile}
                  className={({ isActive }) =>
                    `tolii-nav-item ${isActive ? 'tolii-nav-item--active' : ''}`
                  }
                >
                  <Icon size={15} />
                  <span>{item.label}</span>
                </NavLink>
              );
            })}
          </div>

          <div className="tolii-nav-section">
            <div className="tolii-nav-section__label">MANAGEMENT</div>
            {MANAGEMENT_LINKS.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  onClick={onCloseMobile}
                  className={({ isActive }) =>
                    `tolii-nav-item ${isActive ? 'tolii-nav-item--active' : ''}`
                  }
                >
                  <Icon size={15} />
                  <span>{item.label}</span>
                </NavLink>
              );
            })}
          </div>
        </nav>

        <div className="tolii-sidebar__footer">
          <div className="tolii-sidebar-user">
            <Avatar
              initial={user?.avatarInitial || 'K'}
              tone={user?.avatarTone || 'green'}
              size="md"
            />
            <div className="tolii-sidebar-user__meta">
              <div className="tolii-sidebar-user__name">{user?.name || 'Kuldip'}</div>
              <div className="tolii-sidebar-user__role">{user?.role || 'Administrator'}</div>
            </div>
          </div>
          <button type="button" className="tolii-logout-btn" onClick={handleLogout}>
            <LogoutIcon size={14} />
            <span>Log out</span>
          </button>
        </div>
      </aside>
    </>
  );
}
