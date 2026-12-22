import React, { useState, useMemo, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { AppShell } from '../components/layout/AppShell';
import { Card } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Input, Textarea } from '../components/ui/Input';
import { Select } from '../components/ui/Select';
import { Modal } from '../components/ui/Modal';
import { Avatar } from '../components/ui/Avatar';
import { SearchIcon } from '../components/ui/Icons';
import { useAuth } from '../context/AuthContext';
import { useProject } from '../context/ProjectContext';
import { hasRole } from '../utils/permissions';
import { DEFAULT_PROJECT_MODULES } from '../utils/projectSelection';
import {
  PROJECT_ROLES,
  PROJECT_PRIORITIES,
  normalizeProjectKey,
  validateProjectForm,
  filterProjectsList,
  getAvailableUsersForProject,
  isLastProjectAdmin,
  canManageProjectMembers,
} from '../utils/projectManagement';
import { api } from '../services/api';
import './ProjectsPage.css';

export function ProjectsPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const {
    projects,
    activeProjectId,
    projectsLoading,
    projectsError,
    selectProject,
    refreshProjects,
  } = useProject();

  const isGlobalAdmin = hasRole(user, 'Administrator');

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [pageError, setPageError] = useState('');
  const [pageNotice, setPageNotice] = useState('');

  // Create / Edit Project Modal state
  const [formOpen, setFormOpen] = useState(false);
  const [editingProject, setEditingProject] = useState(null);
  const [formState, setFormState] = useState({
    name: '',
    projectKey: '',
    description: '',
    defaultPriority: 'MEDIUM',
    modulesText: DEFAULT_PROJECT_MODULES.join(', '),
  });
  const [formErrors, setFormErrors] = useState({});
  const [formSubmitError, setFormSubmitError] = useState('');
  const [formBusy, setFormBusy] = useState(false);

  // Archive / Restore confirmation modal state
  const [lifecycleTarget, setLifecycleTarget] = useState(null);
  const [lifecycleBusy, setLifecycleBusy] = useState(false);

  // Members Modal state
  const [membersProject, setMembersProject] = useState(null);
  const [members, setMembers] = useState([]);
  const [allUsers, setAllUsers] = useState([]);
  const [membersLoading, setMembersLoading] = useState(false);
  const [membersError, setMembersError] = useState('');
  const [membersNotice, setMembersNotice] = useState('');
  const [selectedAddUserIds, setSelectedAddUserIds] = useState([]);
  const [addRole, setAddRole] = useState('Developer');
  const [membersBusy, setMembersBusy] = useState(false);
  const [pendingAdminAction, setPendingAdminAction] = useState(null);
  const [replacementAdminId, setReplacementAdminId] = useState('');

  const filteredProjects = useMemo(
    () => filterProjectsList(projects, { search, status: statusFilter }),
    [projects, search, statusFilter]
  );

  const counts = useMemo(() => {
    const active = projects.filter((p) => p.status === 'Active').length;
    const archived = projects.filter((p) => p.status === 'Archived').length;
    return { total: projects.length, active, archived };
  }, [projects]);

  const openCreateModal = () => {
    setEditingProject(null);
    setFormState({
      name: '',
      projectKey: '',
      description: '',
      defaultPriority: 'MEDIUM',
      modulesText: DEFAULT_PROJECT_MODULES.join(', '),
    });
    setFormErrors({});
    setFormSubmitError('');
    setFormOpen(true);
  };

  const openEditModal = (proj) => {
    setEditingProject(proj);
    setFormState({
      name: proj.name || '',
      projectKey: proj.projectKey || '',
      description: proj.description || '',
      defaultPriority: proj.defaultPriority || 'MEDIUM',
      modulesText: Array.isArray(proj.modules)
        ? proj.modules.join(', ')
        : DEFAULT_PROJECT_MODULES.join(', '),
    });
    setFormErrors({});
    setFormSubmitError('');
    setFormOpen(true);
  };

  const handleSaveProject = async (e) => {
    e.preventDefault();
    const isEdit = Boolean(editingProject);
    const { valid, errors, payload } = validateProjectForm({
      name: formState.name,
      projectKey: formState.projectKey,
      description: formState.description,
      defaultPriority: formState.defaultPriority,
      modules: formState.modulesText,
      isEdit,
    });
    setFormErrors(errors);
    setFormSubmitError('');
    if (!valid) return;

    setFormBusy(true);
    try {
      if (isEdit) {
        await api.updateProject(editingProject.id, payload);
        await refreshProjects();
        setPageNotice(`Updated project ${editingProject.projectKey}.`);
      } else {
        const res = await api.createProject(payload);
        await refreshProjects({ selectProjectId: res.project?.id });
        setPageNotice(`Created project ${res.project?.projectKey || payload.projectKey} and switched context.`);
      }
      setFormOpen(false);
    } catch (err) {
      setFormSubmitError(err.message || 'Could not save project.');
    } finally {
      setFormBusy(false);
    }
  };

  const handleConfirmLifecycle = async () => {
    if (!lifecycleTarget) return;
    setLifecycleBusy(true);
    setPageError('');
    setPageNotice('');
    try {
      if (lifecycleTarget.status === 'Archived') {
        await api.restoreProject(lifecycleTarget.id);
        setPageNotice(`Restored project ${lifecycleTarget.projectKey} to Active.`);
      } else {
        await api.archiveProject(lifecycleTarget.id);
        setPageNotice(`Archived project ${lifecycleTarget.projectKey}. It is now read-only.`);
      }
      await refreshProjects();
      setLifecycleTarget(null);
    } catch (err) {
      setPageError(err.message || 'Could not update project status.');
    } finally {
      setLifecycleBusy(false);
    }
  };

  const loadMembersModalData = useCallback(async (proj) => {
    setMembersLoading(true);
    setMembersError('');
    try {
      const [mRes, uRes] = await Promise.all([
        api.getProjectMembers(proj.id),
        api.getUsers().catch(() => ({ users: [] })),
      ]);
      setMembers(mRes.members || []);
      setAllUsers(uRes.users || []);
    } catch (err) {
      setMembersError(err.message || 'Unable to load project members.');
    } finally {
      setMembersLoading(false);
    }
  }, []);

  const openMembersModal = (proj) => {
    setMembersProject(proj);
    setMembers([]);
    setSelectedAddUserIds([]);
    setAddRole('Developer');
    setMembersError('');
    setMembersNotice('');
    setPendingAdminAction(null);
    setReplacementAdminId('');
    loadMembersModalData(proj);
  };

  const availableUsers = useMemo(
    () => getAvailableUsersForProject(allUsers, members),
    [allUsers, members]
  );

  const toggleAddUser = (uid) => {
    const idStr = String(uid);
    setSelectedAddUserIds((prev) =>
      prev.includes(idStr) ? prev.filter((x) => x !== idStr) : [...prev, idStr]
    );
  };

  const handleAddSelectedMembers = async () => {
    if (!membersProject || selectedAddUserIds.length === 0) return;
    setMembersBusy(true);
    setMembersError('');
    setMembersNotice('');
    let addedCount = 0;
    try {
      for (const uid of selectedAddUserIds) {
        await api.addProjectMember(membersProject.id, {
          userId: Number(uid),
          projectRole: addRole,
        });
        addedCount += 1;
      }
      setSelectedAddUserIds([]);
      setMembersNotice(`Added ${addedCount} member${addedCount === 1 ? '' : 's'} as ${addRole}.`);
      await Promise.all([loadMembersModalData(membersProject), refreshProjects()]);
    } catch (err) {
      setMembersError(
        addedCount > 0
          ? `Added ${addedCount} member(s), then failed: ${err.message}`
          : err.message || 'Could not add project member.'
      );
      await loadMembersModalData(membersProject);
    } finally {
      setMembersBusy(false);
    }
  };

  const executeRoleChange = async (userId, nextRole, replacementId = null) => {
    if (!membersProject) return;
    setMembersBusy(true);
    setMembersError('');
    setMembersNotice('');
    try {
      await api.updateProjectMemberRole(membersProject.id, userId, {
        projectRole: nextRole,
        ...(replacementId ? { replacementAdminUserId: Number(replacementId) } : {}),
      });
      setPendingAdminAction(null);
      setReplacementAdminId('');
      setMembersNotice('Updated project member role.');
      await Promise.all([loadMembersModalData(membersProject), refreshProjects()]);
    } catch (err) {
      setMembersError(err.message || 'Could not update member role.');
    } finally {
      setMembersBusy(false);
    }
  };

  const handleRoleChange = (member, nextRole) => {
    const uid = member.userId;
    if (member.projectRole === nextRole) return;
    if (
      member.projectRole === 'Project Admin' &&
      nextRole !== 'Project Admin' &&
      isLastProjectAdmin(members, uid)
    ) {
      const candidates = members.filter((m) => String(m.userId) !== String(uid));
      if (candidates.length === 0) {
        setMembersError('Cannot demote the last Project Admin when no other member exists.');
        return;
      }
      setPendingAdminAction({ type: 'demote', member, nextRole, candidates });
      setReplacementAdminId(String(candidates[0].userId));
      return;
    }
    executeRoleChange(uid, nextRole);
  };

  const executeRemoveMember = async (userId, replacementId = null) => {
    if (!membersProject) return;
    setMembersBusy(true);
    setMembersError('');
    setMembersNotice('');
    try {
      await api.removeProjectMember(
        membersProject.id,
        userId,
        replacementId ? { replacementAdminUserId: Number(replacementId) } : {}
      );
      setPendingAdminAction(null);
      setReplacementAdminId('');
      setMembersNotice('Removed member from project.');
      await Promise.all([loadMembersModalData(membersProject), refreshProjects()]);
    } catch (err) {
      setMembersError(err.message || 'Could not remove member.');
    } finally {
      setMembersBusy(false);
    }
  };

  const handleRemoveMember = (member) => {
    const uid = member.userId;
    if (member.projectRole === 'Project Admin' && isLastProjectAdmin(members, uid)) {
      const candidates = members.filter((m) => String(m.userId) !== String(uid));
      if (candidates.length === 0) {
        setMembersError('Cannot remove the last Project Admin when no other member exists.');
        return;
      }
      setPendingAdminAction({ type: 'remove', member, candidates });
      setReplacementAdminId(String(candidates[0].userId));
      return;
    }
    executeRemoveMember(uid);
  };

  const canManageMembersFor = (proj) => canManageProjectMembers(user, proj);

  return (
    <AppShell breadcrumb="Projects">
      <div className="tolii-page-header">
        <div>
          <h1 className="tolii-page-title">Projects</h1>
          <p className="tolii-page-subtitle">
            Browse accessible projects, switch active workspace context, and manage project memberships.
          </p>
        </div>
        {isGlobalAdmin && (
          <div className="tolii-page-actions">
            <Button variant="primary" size="md" onClick={openCreateModal}>
              + Create Project
            </Button>
          </div>
        )}
      </div>

      {(pageError || projectsError) && (
        <div className="tolii-error-banner">{pageError || projectsError}</div>
      )}
      {pageNotice && <div className="tolii-success-banner">{pageNotice}</div>}

      <Card padding="sm" className="tolii-projects-filters">
        <div className="tolii-projects-filters__row">
          <div className="tolii-projects-filters__search">
            <span className="tolii-projects-filters__search-icon">
              <SearchIcon size={14} />
            </span>
            <Input
              placeholder="Search by project name, key, or description..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <Select
            compact
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            options={[
              { value: 'ALL', label: 'All statuses' },
              { value: 'Active', label: 'Active' },
              { value: 'Archived', label: 'Archived' },
            ]}
          />
          <span className="tolii-projects-filters__summary">
            {counts.total} total · {counts.active} active · {counts.archived} archived
          </span>
        </div>
      </Card>

      {projectsLoading && projects.length === 0 ? (
        <Card>
          <div className="tolii-state-message">Loading projects...</div>
        </Card>
      ) : filteredProjects.length === 0 ? (
        <Card>
          <div className="tolii-state-message">
            {projects.length === 0
              ? 'No projects are currently assigned to your account.'
              : 'No projects match your current search or filter.'}
          </div>
        </Card>
      ) : (
        <div className="tolii-projects-grid">
          {filteredProjects.map((proj) => {
            const isCurrent = String(proj.id) === String(activeProjectId);
            const isArchivedProj = proj.status === 'Archived';
            return (
              <Card
                key={proj.id}
                className={`tolii-project-card ${isCurrent ? 'tolii-project-card--active-ctx' : ''}`}
              >
                <div>
                  <div className="tolii-project-card__top">
                    <div className="tolii-project-card__key-row">
                      <span className="tolii-project-key-pill">{proj.projectKey}</span>
                      <span
                        className={`tolii-project-status-pill ${
                          isArchivedProj
                            ? 'tolii-project-status-pill--archived'
                            : 'tolii-project-status-pill--active'
                        }`}
                      >
                        {proj.status}
                      </span>
                    </div>
                    {isCurrent && <span className="tolii-project-current-tag">Active Context</span>}
                  </div>

                  <h2 className="tolii-project-card__title">{proj.name}</h2>
                  <p className="tolii-project-card__desc">
                    {proj.description || 'No project description provided.'}
                  </p>
                </div>

                <div className="tolii-project-card__meta">
                  <span>
                    Default priority: <strong>{proj.defaultPriority || 'MEDIUM'}</strong>
                  </span>
                  <span>
                    Your role:{' '}
                    <strong>
                      {proj.myProjectRole || (isGlobalAdmin ? 'Global Administrator' : 'Member')}
                    </strong>
                  </span>
                </div>

                <div className="tolii-project-card__modules">
                  {(proj.modules || []).slice(0, 6).map((mod) => (
                    <span key={mod} className="tolii-project-module-chip">
                      {mod}
                    </span>
                  ))}
                  {(proj.modules || []).length > 6 && (
                    <span className="tolii-project-module-chip">
                      +{proj.modules.length - 6} more
                    </span>
                  )}
                </div>

                <div className="tolii-project-card__actions">
                  <Button
                    variant={isCurrent ? 'secondary' : 'primary'}
                    size="sm"
                    onClick={() => {
                      selectProject(proj.id);
                      navigate('/');
                    }}
                  >
                    {isCurrent ? 'Open Dashboard' : 'Switch & Open'}
                  </Button>

                  {canManageMembersFor(proj) && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => openMembersModal(proj)}
                    >
                      Members
                    </Button>
                  )}

                  {isGlobalAdmin && !isArchivedProj && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => openEditModal(proj)}
                    >
                      Edit
                    </Button>
                  )}

                  {isGlobalAdmin && (
                    <Button
                      variant="secondary"
                      size="sm"
                      danger={!isArchivedProj}
                      onClick={() => setLifecycleTarget(proj)}
                    >
                      {isArchivedProj ? 'Restore' : 'Archive'}
                    </Button>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Create / Edit Project Modal (Global Administrator only) */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editingProject ? `Edit Project · ${editingProject.projectKey}` : 'Create New Project'}
        subtitle={
          editingProject
            ? 'Update project name, description, default priority, and modules.'
            : 'Create an isolated project workspace with independent ticket and release numbering.'
        }
        width={560}
      >
        <form className="tolii-pm-form" onSubmit={handleSaveProject}>
          {formSubmitError && <div className="tolii-error-banner">{formSubmitError}</div>}

          <div className="tolii-pm-cols">
            <div>
              <Input
                label="Project name"
                required
                placeholder="e.g. CRM Portal"
                value={formState.name}
                onChange={(e) => setFormState((s) => ({ ...s, name: e.target.value }))}
              />
              {formErrors.name && <div className="tolii-pm-field-err">{formErrors.name}</div>}
            </div>

            <div>
              <Input
                label="Project key"
                required
                readOnly={Boolean(editingProject)}
                placeholder="e.g. CRM"
                value={formState.projectKey}
                onChange={(e) =>
                  setFormState((s) => ({
                    ...s,
                    projectKey: normalizeProjectKey(e.target.value),
                  }))
                }
              />
              {formErrors.projectKey && (
                <div className="tolii-pm-field-err">{formErrors.projectKey}</div>
              )}
            </div>
          </div>

          <Textarea
            label="Description"
            rows={3}
            placeholder="Brief scope of this project..."
            value={formState.description}
            onChange={(e) => setFormState((s) => ({ ...s, description: e.target.value }))}
          />

          <Select
            label="Default ticket priority"
            value={formState.defaultPriority}
            onChange={(e) => setFormState((s) => ({ ...s, defaultPriority: e.target.value }))}
            options={PROJECT_PRIORITIES.map((p) => ({ value: p, label: p }))}
          />

          <div>
            <Textarea
              label="Modules (comma-separated)"
              rows={2}
              value={formState.modulesText}
              onChange={(e) => setFormState((s) => ({ ...s, modulesText: e.target.value }))}
            />
            {formErrors.modules && <div className="tolii-pm-field-err">{formErrors.modules}</div>}
          </div>

          <div className="tolii-pm-actions">
            <Button variant="secondary" type="button" onClick={() => setFormOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" type="submit" loading={formBusy}>
              {editingProject ? 'Save Changes' : 'Create Project'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Archive / Restore Confirmation Modal */}
      <Modal
        open={Boolean(lifecycleTarget)}
        onClose={() => setLifecycleTarget(null)}
        title={
          lifecycleTarget?.status === 'Archived'
            ? `Restore Project · ${lifecycleTarget?.projectKey}`
            : `Archive Project · ${lifecycleTarget?.projectKey}`
        }
        width={460}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <p style={{ margin: 0, fontSize: '13.5px', lineHeight: 1.5, color: 'var(--tolii-ink)' }}>
            {lifecycleTarget?.status === 'Archived'
              ? `Restoring ${lifecycleTarget?.name} will re-enable ticket, release, membership, and WhatsApp updates.`
              : `Archiving ${lifecycleTarget?.name} makes the project read-only. Existing tickets, releases, and history remain readable, but new work and membership changes are blocked.`}
          </p>
          <div className="tolii-pm-actions">
            <Button variant="secondary" onClick={() => setLifecycleTarget(null)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              danger={lifecycleTarget?.status !== 'Archived'}
              loading={lifecycleBusy}
              onClick={handleConfirmLifecycle}
            >
              {lifecycleTarget?.status === 'Archived' ? 'Restore Project' : 'Archive Project'}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Project Members Modal */}
      <Modal
        open={Boolean(membersProject)}
        onClose={() => setMembersProject(null)}
        title={`Project Members · ${membersProject?.projectKey || ''}`}
        subtitle={membersProject?.name || ''}
        width={640}
      >
        <div className="tolii-members-modal">
          {membersProject?.status === 'Archived' && (
            <div className="tolii-error-banner" style={{ marginBottom: 0 }}>
              This project is archived and read-only. Memberships cannot be modified.
            </div>
          )}
          {membersError && (
            <div className="tolii-error-banner" style={{ marginBottom: 0 }}>
              {membersError}
            </div>
          )}
          {membersNotice && (
            <div className="tolii-success-banner" style={{ marginBottom: 0 }}>
              {membersNotice}
            </div>
          )}

          {membersProject?.status !== 'Archived' && (
            <div className="tolii-members-add-box">
              <strong style={{ fontSize: '13px' }}>Add Team Members</strong>
              {availableUsers.length === 0 ? (
                <span style={{ fontSize: '12.5px', color: 'var(--tolii-muted)' }}>
                  All active users are already members of this project.
                </span>
              ) : (
                <>
                  <div className="tolii-members-pick-list">
                    {availableUsers.map((u) => {
                      const uid = String(u.id ?? u._id);
                      return (
                        <label key={uid} className="tolii-members-pick-item">
                          <input
                            type="checkbox"
                            checked={selectedAddUserIds.includes(uid)}
                            onChange={() => toggleAddUser(uid)}
                          />
                          <span>
                            {u.name} ({u.role})
                          </span>
                        </label>
                      );
                    })}
                  </div>
                  <div className="tolii-members-add-controls">
                    <Select
                      label="Project role"
                      compact
                      value={addRole}
                      onChange={(e) => setAddRole(e.target.value)}
                      options={PROJECT_ROLES}
                    />
                    <Button
                      variant="primary"
                      size="sm"
                      loading={membersBusy}
                      disabled={selectedAddUserIds.length === 0}
                      onClick={handleAddSelectedMembers}
                    >
                      Add Selected ({selectedAddUserIds.length})
                    </Button>
                  </div>
                </>
              )}
            </div>
          )}

          {pendingAdminAction && (
            <div className="tolii-replacement-box">
              <strong>Last Project Admin Protection</strong>
              <span>
                {pendingAdminAction.member.user?.name || 'This user'} is the last Project Admin.
                Select a replacement member to promote to Project Admin before{' '}
                {pendingAdminAction.type === 'remove' ? 'removing' : 'demoting'} them:
              </span>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}>
                <Select
                  compact
                  value={replacementAdminId}
                  onChange={(e) => setReplacementAdminId(e.target.value)}
                  options={pendingAdminAction.candidates.map((c) => ({
                    value: String(c.userId),
                    label: `${c.user?.name || `User #${c.userId}`} (${c.projectRole})`,
                  }))}
                />
                <Button
                  variant="primary"
                  size="sm"
                  loading={membersBusy}
                  disabled={!replacementAdminId}
                  onClick={() => {
                    if (pendingAdminAction.type === 'remove') {
                      executeRemoveMember(pendingAdminAction.member.userId, replacementAdminId);
                    } else {
                      executeRoleChange(
                        pendingAdminAction.member.userId,
                        pendingAdminAction.nextRole,
                        replacementAdminId
                      );
                    }
                  }}
                >
                  Confirm & Promote Replacement
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setPendingAdminAction(null)}
                >
                  Cancel
                </Button>
              </div>
            </div>
          )}

          {membersLoading ? (
            <div className="tolii-state-message">Loading project members...</div>
          ) : (
            <div className="tolii-members-list">
              {members.map((m) => (
                <div key={m.id || m.userId} className="tolii-member-row">
                  <div className="tolii-member-row__info">
                    <Avatar
                      initial={m.user?.avatarInitial || m.user?.name?.charAt(0) || 'U'}
                      tone={m.user?.avatarTone || 'blue'}
                      src={m.user?.avatarUrl}
                      size="sm"
                    />
                    <div>
                      <div className="tolii-member-row__name">
                        {m.user?.name || `User #${m.userId}`}
                      </div>
                      <div className="tolii-member-row__sub">
                        {m.user?.email || ''} · Global: {m.user?.role || 'Member'}
                        {m.user?.additionalRole ? ` + ${m.user.additionalRole}` : ''}
                      </div>
                    </div>
                  </div>
                  <div className="tolii-member-row__controls">
                    <Select
                      compact
                      disabled={membersProject?.status === 'Archived' || membersBusy}
                      value={m.projectRole}
                      onChange={(e) => handleRoleChange(m, e.target.value)}
                      options={PROJECT_ROLES}
                    />
                    <Button
                      variant="secondary"
                      size="sm"
                      danger
                      disabled={membersProject?.status === 'Archived' || membersBusy}
                      onClick={() => handleRemoveMember(m)}
                    >
                      Remove
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </Modal>
    </AppShell>
  );
}
