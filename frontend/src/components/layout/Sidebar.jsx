import React from 'react';
import { NavLink, Link, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useProject } from '../../context/ProjectContext';
import { canSeeProjectsNav } from '../../utils/projectManagement';
import { Avatar } from '../ui/Avatar';
import {
  DashboardIcon,
  KanbanIcon,
  ListIcon,
  TeamIcon,
  CubeIcon,
  BellIcon,
  LogoutIcon,
} from '../ui/Icons';
import './Sidebar.css';

const WORKSPACE_LINKS = [
  { to: '/', label: 'Dashboard', icon: DashboardIcon, end: true },
  { to: '/kanban', label: 'Board / Calendar', icon: KanbanIcon },
  { to: '/tickets', label: 'All Tickets', icon: ListIcon },
  { to: '/team', label: 'Team / Workload', icon: TeamIcon },
];

const MANAGEMENT_LINKS = [
  { to: '/releases', label: 'Releases', icon: CubeIcon },
  { to: '/notifications', label: 'Notifications', icon: BellIcon },
];

export function Sidebar({ mobileOpen, onCloseMobile }) {
  const { user, signOut } = useAuth();
  const {
    projects,
    activeProject,
    activeProjectId,
    projectsLoading,
    projectsError,
    isArchived,
    selectProject,
  } = useProject();
  const navigate = useNavigate();
  const location = useLocation();

  const handleLogout = () => {
    signOut();
    navigate('/login');
  };

  const handleProjectChange = (e) => {
    const nextId = e.target.value;
    if (!nextId || nextId === activeProjectId) return;
    const switched = selectProject(nextId);
    if (!switched) return;

    const path = location.pathname;
    if (path.startsWith('/tickets/') && path !== '/tickets/new') {
      navigate('/tickets', { replace: true });
    } else if (path.startsWith('/releases/')) {
      navigate('/releases', { replace: true });
    } else if (path.startsWith('/team/')) {
      navigate('/team', { replace: true });
    }
    onCloseMobile?.();
  };

  return (
    <>
      {mobileOpen && (
        <div className="tolii-sidebar-backdrop" onClick={onCloseMobile} aria-hidden="true" />
      )}
      <aside className={`tolii-sidebar ${mobileOpen ? 'tolii-sidebar--open' : ''}`}>
        <Link
          to="/"
          className="tolii-sidebar__brand"
          onClick={onCloseMobile}
          aria-label="Go to Team Dashboard home"
        >
          <img src="/tolii-logo.png?v=2" alt="TOLII logo" className="tolii-brand-logo tolii-logo--light" />
          <img src="/tolii-logo-dark.png?v=2" alt="TOLII logo" className="tolii-brand-logo tolii-logo--dark" />
          <div className="tolii-brand-text">
            <span className="tolii-brand-title">{activeProject?.name || 'Team Workspace'}</span>
            <span className="tolii-brand-sub">
              {activeProject
                ? `${activeProject.projectKey}${isArchived ? ' · Archived' : ''}`
                : 'Multi-Project Workspace'}
            </span>
          </div>
        </Link>

        <div className="tolii-project-switcher">
          <label htmlFor="tolii-project-select" className="tolii-project-switcher__label">
            ACTIVE PROJECT
          </label>
          {projectsLoading && projects.length === 0 ? (
            <div className="tolii-project-switcher__state">Loading projects...</div>
          ) : projectsError && projects.length === 0 ? (
            <div className="tolii-project-switcher__state tolii-project-switcher__state--error">
              Unable to load projects
            </div>
          ) : projects.length === 0 ? (
            <div className="tolii-project-switcher__state">No accessible projects</div>
          ) : (
            <select
              id="tolii-project-select"
              className="tolii-project-switcher__select"
              value={activeProjectId || ''}
              onChange={handleProjectChange}
              aria-label="Select active project"
            >
              {projects.map((p) => {
                const pid = String(p.id ?? p._id);
                const statusSuffix = p.status === 'Archived' ? ' [Archived]' : '';
                return (
                  <option key={pid} value={pid}>
                    {p.name} ({p.projectKey}){statusSuffix}
                  </option>
                );
              })}
            </select>
          )}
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
            {[
              ...(canSeeProjectsNav(user, projects)
                ? [{ to: '/projects', label: 'Projects', icon: DashboardIcon }]
                : []),
              ...MANAGEMENT_LINKS,
            ].map((item) => {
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
              src={user?.avatarUrl}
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
