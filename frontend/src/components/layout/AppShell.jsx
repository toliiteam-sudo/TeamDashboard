import React, { useState } from 'react';
import { Sidebar } from './Sidebar';
import { Topbar } from './Topbar';
import { useProject } from '../../context/ProjectContext';
import './AppShell.css';

export function AppShell({ breadcrumb, children }) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const {
    projects,
    activeProject,
    projectsLoading,
    projectsError,
    isArchived,
    refreshProjects,
  } = useProject();

  return (
    <div className="tolii-shell">
      <Sidebar mobileOpen={mobileOpen} onCloseMobile={() => setMobileOpen(false)} />
      <div className="tolii-shell__main">
        <Topbar breadcrumb={breadcrumb} onOpenMobileNav={() => setMobileOpen(true)} />
        {isArchived && activeProject && (
          <div className="tolii-archived-banner" role="status">
            <strong>{activeProject.name} ({activeProject.projectKey})</strong> is archived
            (read-only). Creating or modifying tickets, releases, comments, and memberships is
            disabled.
          </div>
        )}
        <main className="tolii-shell__content">
          {projectsLoading && !activeProject ? (
            <div className="tolii-project-state-card">Loading accessible projects...</div>
          ) : projectsError && !activeProject ? (
            <div className="tolii-project-state-card tolii-project-state-card--error">
              <p>{projectsError}</p>
              <button
                type="button"
                className="tolii-project-retry-btn"
                onClick={refreshProjects}
              >
                Retry
              </button>
            </div>
          ) : !projectsLoading && projects.length === 0 ? (
            <div className="tolii-project-state-card">
              You do not have access to any projects yet. Contact a Global Administrator to be
              assigned to a project.
            </div>
          ) : (
            children
          )}
        </main>
      </div>
    </div>
  );
}
