import React, { useEffect, useState, useCallback, useRef } from 'react';
import { AppShell } from '../components/layout/AppShell';
import { Card } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { Select } from '../components/ui/Select';
import { Avatar } from '../components/ui/Avatar';
import { Modal } from '../components/ui/Modal';
import { useAuth } from '../context/AuthContext';
import { hasRole } from '../utils/permissions';
import { api } from '../services/api';
import './SettingsPage.css';

const SECTIONS = [
  { key: 'profile', label: 'Profile Settings' },
  { key: 'workspace', label: 'Workspace Settings' },
  { key: 'permissions', label: 'Team and Permissions' },
  { key: 'notifications', label: 'Notification Preferences' },
  { key: 'system', label: 'System Information' },
];

const TONES = ['green', 'blue', 'purple'];

export function SettingsPage() {
  const { user, updateCurrentUser } = useAuth();

  const [activeSection, setActiveSection] = useState('profile');
  const sectionRefs = {
    profile: useRef(null),
    workspace: useRef(null),
    permissions: useRef(null),
    notifications: useRef(null),
    system: useRef(null),
  };

  const [name, setName] = useState(user?.name || '');
  const [email, setEmail] = useState(user?.email || '');
  const [avatarTone, setAvatarTone] = useState(user?.avatarTone || 'green');

  const [workspaceName, setWorkspaceName] = useState('TOLII Team Workspace');
  const [defaultPriority, setDefaultPriority] = useState('Medium');
  const [workspaceInfo, setWorkspaceInfo] = useState('Internal Flutter development and QA');
  const [notifPrefs, setNotifPrefs] = useState({
    assignment: true,
    comment: true,
    deadline: false,
    release: true,
  });

  const [members, setMembers] = useState([]);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const [passwordModalOpen, setPasswordModalOpen] = useState(false);
  const [newPassword, setNewPassword] = useState('');

  const [permModalUser, setPermModalUser] = useState(null);
  const [permRole, setPermRole] = useState('Tester');
  const [permAdditionalRole, setPermAdditionalRole] = useState('');

  const loadSettingsData = useCallback(async () => {
    try {
      const [settingsRes, usersRes] = await Promise.all([
        api.getSettings(),
        api.getUsers(),
      ]);
      const s = settingsRes.settings;
      if (s) {
        setWorkspaceName(s.workspaceName || 'TOLII Team Workspace');
        setDefaultPriority(s.defaultPriority || 'Medium');
        setWorkspaceInfo(s.workspaceInformation || 'Internal Flutter development and QA');
        if (s.notificationPreferences) {
          setNotifPrefs(s.notificationPreferences);
        }
      }
      setMembers(usersRes.users || []);
    } catch (err) {
      setError(err.message || 'Could not load settings.');
    }
  }, []);

  useEffect(() => {
    loadSettingsData();
  }, [loadSettingsData]);

  useEffect(() => {
    if (!user) return;
    setName(user.name || '');
    setEmail(user.email || '');
    setAvatarTone(user.avatarTone || 'green');
  }, [user]);

  const scrollToSection = (key) => {
    setActiveSection(key);
    sectionRefs[key]?.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleCycleAvatar = () => {
    const next = TONES[(TONES.indexOf(avatarTone) + 1) % TONES.length];
    setAvatarTone(next);
  };

  const handleSaveChanges = async () => {
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const profileRes = await api.updateProfile({ name, email, avatarTone });
      updateCurrentUser(profileRes.user);

      if (hasRole(user, 'Administrator')) {
        await api.updateSettings({
          workspaceName,
          defaultPriority,
          workspaceInformation: workspaceInfo,
          notificationPreferences: notifPrefs,
        });
      }
      await loadSettingsData();
      setNotice('Settings saved successfully.');
    } catch (err) {
      setError(err.message || 'Unable to save settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleSavePassword = async (e) => {
    e.preventDefault();
    if (newPassword.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }
    try {
      await api.updateProfile({ password: newPassword });
      setNewPassword('');
      setPasswordModalOpen(false);
      setNotice('Password updated.');
    } catch (err) {
      setError(err.message);
    }
  };

  const handleSaveRole = async (e) => {
    e.preventDefault();
    if (!permModalUser) return;
    try {
      const res = await api.updateMemberRole(
        permModalUser._id,
        permRole,
        permAdditionalRole || null
      );
      if (res?.user && String(permModalUser._id) === String(user?._id)) {
        updateCurrentUser(res.user);
      }
      setPermModalUser(null);
      await loadSettingsData();
      setNotice(`Updated permissions for ${permModalUser.name}.`);
    } catch (err) {
      setError(err.message);
    }
  };

  const togglePref = (key) => {
    setNotifPrefs((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  return (
    <AppShell breadcrumb="Settings">
      <div className="tolii-page-header">
        <div>
          <h1 className="tolii-page-title">Settings</h1>
          <p className="tolii-page-subtitle">
            Manage your profile, workspace defaults, and preferences.
          </p>
        </div>
        <div className="tolii-page-actions">
          <Button
            variant="primary"
            size="md"
            loading={saving}
            onClick={handleSaveChanges}
          >
            Save changes
          </Button>
        </div>
      </div>

      {error && <div className="tolii-error-banner">{error}</div>}
      {notice && <div className="tolii-settings-notice">{notice}</div>}

      <div className="tolii-settings-grid">
        {/* Left Section Nav */}
        <Card padding="none" className="tolii-settings-nav">
          {SECTIONS.map((sec) => (
            <button
              key={sec.key}
              type="button"
              className={`tolii-settings-nav__item ${
                activeSection === sec.key ? 'tolii-settings-nav__item--active' : ''
              }`}
              onClick={() => scrollToSection(sec.key)}
            >
              {sec.label}
            </button>
          ))}
        </Card>

        {/* Right Settings Sections */}
        <div className="tolii-settings-main">
          {/* 1. Profile Settings */}
          <Card className="tolii-settings-card" ref={sectionRefs.profile}>
            <div>
              <h2 className="tolii-settings-card__title">Profile Settings</h2>
              <p className="tolii-settings-card__sub">
                Personal details and account security.
              </p>
            </div>

            <div className="tolii-settings-avatar-row">
              <div className="tolii-settings-avatar-left">
                <Avatar
                  initial={(name || 'K').charAt(0).toUpperCase()}
                  tone={avatarTone}
                  size="md"
                />
                <span>Profile avatar</span>
              </div>
              <Button variant="secondary" size="sm" onClick={handleCycleAvatar}>
                Change avatar
              </Button>
            </div>

            <div className="tolii-form-cols-2">
              <Input
                label="Name"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
              <Input
                label="Email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>

            <div>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setPasswordModalOpen(true)}
              >
                Change password
              </Button>
            </div>
          </Card>

          {/* 2. Workspace Settings */}
          <Card className="tolii-settings-card" ref={sectionRefs.workspace}>
            <div>
              <h2 className="tolii-settings-card__title">Workspace Settings</h2>
              <p className="tolii-settings-card__sub">
                Administrator only · Workspace identity and ticket defaults.
              </p>
            </div>

            <div className="tolii-form-cols-2">
              <Input
                label="Workspace name"
                value={workspaceName}
                onChange={(e) => setWorkspaceName(e.target.value)}
                disabled={!hasRole(user, 'Administrator')}
              />
              <Select
                label="Default priority"
                value={defaultPriority}
                onChange={(e) => setDefaultPriority(e.target.value)}
                disabled={!hasRole(user, 'Administrator')}
                options={['Low', 'Medium', 'High', 'Critical']}
              />
            </div>

            <Input
              label="Workspace information"
              value={workspaceInfo}
              onChange={(e) => setWorkspaceInfo(e.target.value)}
              disabled={!hasRole(user, 'Administrator')}
            />
          </Card>

          {/* 3. Team and Permissions */}
          <Card className="tolii-settings-card" ref={sectionRefs.permissions}>
            <div>
              <h2 className="tolii-settings-card__title">Team and Permissions</h2>
              <p className="tolii-settings-card__sub">
                Administrator only · Roles, tester access, and member access management.
              </p>
            </div>

            <div className="tolii-perm-list">
              {members.map((m) => (
                <div key={m._id} className="tolii-perm-row">
                  <div className="tolii-perm-row__left">
                    <Avatar
                      initial={m.avatarInitial}
                      tone={m.avatarTone}
                      size="sm"
                    />
                    <span className="tolii-perm-row__name">{m.name}</span>
                    <span className="tolii-perm-row__desc">
                      {m.role === 'Administrator'
                        ? 'Administrator · Admin access'
                        : m.role === 'Tester'
                        ? `${m.displayRole || 'Team Member / Tester'} · Authorized tester`
                        : `${m.displayRole || 'Team Member / Developer'} · Development access`}
                      {m.additionalRole ? ` + ${m.additionalRole}` : ''}
                    </span>
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={!hasRole(user, 'Administrator')}
                    onClick={() => {
                      setPermModalUser(m);
                      setPermRole(m.role);
                      setPermAdditionalRole(m.additionalRole || '');
                    }}
                  >
                    Edit permissions
                  </Button>
                </div>
              ))}
            </div>
          </Card>

          {/* 4. Notification Preferences */}
          <Card className="tolii-settings-card" ref={sectionRefs.notifications}>
            <div>
              <h2 className="tolii-settings-card__title">Notification Preferences</h2>
              <p className="tolii-settings-card__sub">
                Choose which updates should appear in your workspace.
              </p>
            </div>

            <div className="tolii-pref-list">
              <div className="tolii-pref-row">
                <span>Assignment notifications</span>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => togglePref('assignment')}
                >
                  {notifPrefs.assignment ? 'On' : 'Off'}
                </Button>
              </div>
              <div className="tolii-pref-row">
                <span>Comment notifications</span>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => togglePref('comment')}
                >
                  {notifPrefs.comment ? 'On' : 'Off'}
                </Button>
              </div>
              <div className="tolii-pref-row">
                <span>Deadline reminders</span>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => togglePref('deadline')}
                >
                  {notifPrefs.deadline ? 'On' : 'Off'}
                </Button>
              </div>
              <div className="tolii-pref-row">
                <span>Release notifications</span>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => togglePref('release')}
                >
                  {notifPrefs.release ? 'On' : 'Off'}
                </Button>
              </div>
            </div>
          </Card>

          {/* 5. System Information */}
          <Card className="tolii-settings-card" ref={sectionRefs.system}>
            <h2 className="tolii-settings-card__title">System Information</h2>
            <div className="tolii-sys-lines">
              <p>TOLII workspace for invited team members.</p>
              <p>Workspace version: 1.0 (Production)</p>
              <p>Database engine: MySQL 8.0 · Sequelize ORM</p>
            </div>
          </Card>
        </div>
      </div>

      {/* Change Password Modal */}
      <Modal
        open={passwordModalOpen}
        onClose={() => setPasswordModalOpen(false)}
        title="Change Password"
        width={400}
      >
        <form onSubmit={handleSavePassword} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <Input
            label="New password"
            type="password"
            required
            placeholder="Minimum 6 characters"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
          />
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
            <Button variant="secondary" onClick={() => setPasswordModalOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" type="submit">
              Update Password
            </Button>
          </div>
        </form>
      </Modal>

      {/* Edit Permissions Modal */}
      <Modal
        open={Boolean(permModalUser)}
        onClose={() => setPermModalUser(null)}
        title={`Edit Permissions · ${permModalUser?.name || ''}`}
        width={400}
      >
        <form onSubmit={handleSaveRole} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <Select
            label="Workspace role"
            value={permRole}
            onChange={(e) => {
              const nextRole = e.target.value;
              setPermRole(nextRole);
              if (permAdditionalRole === nextRole) {
                setPermAdditionalRole('');
              }
            }}
            options={[
              { value: 'Administrator', label: 'Administrator · Admin access' },
              { value: 'Tester', label: 'Team Member / Tester · Authorized tester' },
              { value: 'Developer', label: 'Team Member / Developer' },
            ]}
          />
          <Select
            label="Additional role (optional)"
            value={permAdditionalRole}
            onChange={(e) => setPermAdditionalRole(e.target.value)}
            options={[
              { value: '', label: 'None' },
              ...[
                { value: 'Administrator', label: 'Administrator · Admin access' },
                { value: 'Tester', label: 'Team Member / Tester · Authorized tester' },
                { value: 'Developer', label: 'Team Member / Developer' },
              ].filter((opt) => opt.value !== permRole),
            ]}
          />
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
            <Button variant="secondary" onClick={() => setPermModalUser(null)}>
              Cancel
            </Button>
            <Button variant="primary" type="submit">
              Save Permissions
            </Button>
          </div>
        </form>
      </Modal>
    </AppShell>
  );
}
