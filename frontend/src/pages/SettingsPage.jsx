import React, { useEffect, useState, useCallback, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AppShell } from '../components/layout/AppShell';
import { Card } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { Select } from '../components/ui/Select';
import { Avatar } from '../components/ui/Avatar';
import { Modal } from '../components/ui/Modal';
import { useAuth } from '../context/AuthContext';
import { useProject } from '../context/ProjectContext';
import { hasRole } from '../utils/permissions';
import {
  buildAntigravityConfigJson,
  buildMcpSetupMarkdown,
  buildOpencodeConfigJson,
  slugifyFilenamePart,
  triggerTextDownload,
} from '../utils/mcpSetupGenerator';
import { api } from '../services/api';
import './SettingsPage.css';

const SECTIONS = [
  { key: 'profile', label: 'Profile Settings' },
  { key: 'workspace', label: 'Workspace Settings' },
  { key: 'permissions', label: 'Team and Permissions' },
  { key: 'notifications', label: 'Notification Preferences' },
  { key: 'whatsapp', label: 'WhatsApp Automation', whatsappOnly: true },
  { key: 'mcp', label: 'MCP Connect', adminOnly: true },
  { key: 'system', label: 'System Information' },
];

const WA_EVENT_TOGGLES = [
  { key: 'created', label: 'New tickets & published drafts (Epic, Story, Task, Subtask, Bug)' },
  { key: 'status', label: 'Status transitions (TODO, IN PROGRESS, DONE, VERIFIED & QA returns)' },
  { key: 'assigned', label: 'Assignments & reassignments (single or multiple developers)' },
  { key: 'updated', label: 'Important field updates (priority, deadline, title, description, module)' },
  { key: 'comments', label: 'Comments & @mentions' },
  { key: 'attachments', label: 'Standalone file attachments added' },
  { key: 'links', label: 'Ticket relationships added or removed' },
  { key: 'deleted', label: 'Non-draft ticket deletions' },
  { key: 'releases', label: 'APK release published' },
  { key: 'releaseArchived', label: 'APK release archived' },
  { key: 'teamChanges', label: 'Team invites & role permission updates' },
];

const TONES = ['green', 'blue', 'purple'];

function ToggleSwitch({
  checked,
  onChange,
  disabled = false,
  label,
  onText = 'ON',
  offText = 'OFF',
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={Boolean(checked)}
      aria-label={label}
      disabled={disabled}
      onClick={onChange}
      className={`tolii-switch ${checked ? 'tolii-switch--on' : 'tolii-switch--off'}`}
    >
      <span className="tolii-switch__track">
        <span className="tolii-switch__thumb" />
      </span>
      <span className="tolii-switch__text">{checked ? onText : offText}</span>
    </button>
  );
}

export function SettingsPage() {
  const [searchParams] = useSearchParams();
  const { user, updateCurrentUser } = useAuth();
  const { activeProjectId, activeProject, capabilities, isArchived } = useProject();

  const isAdmin = hasRole(user, 'Administrator');
  const canSeeWhatsapp = isAdmin || capabilities.isProjectAdmin;
  const waAbortRef = useRef(null);
  const [activeSection, setActiveSection] = useState('profile');
  const sectionRefs = {
    profile: useRef(null),
    workspace: useRef(null),
    permissions: useRef(null),
    notifications: useRef(null),
    whatsapp: useRef(null),
    mcp: useRef(null),
    system: useRef(null),
  };

  const [name, setName] = useState(user?.name || '');
  const [email, setEmail] = useState(user?.email || '');
  const [avatarTone, setAvatarTone] = useState(user?.avatarTone || 'green');
  const [whatsappPhone, setWhatsappPhone] = useState(user?.whatsappPhone || '');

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
  const [permWhatsappPhone, setPermWhatsappPhone] = useState('');

  const [mcpState, setMcpState] = useState({
    loading: false,
    submitting: false,
    busyId: null,
    mcpEndpointUrl: 'https://dashboard-api.tolii.in/mcp',
    dashboardUrl: 'https://dashboard.tolii.in',
    credentials: [],
    projects: [],
    members: [],
    recentAuditLogs: [],
  });
  const [mcpModalOpen, setMcpModalOpen] = useState(false);
  const [mcpForm, setMcpForm] = useState({
    userId: '',
    name: '',
    clientType: 'antigravity',
    scopes: ['read', 'write'],
    projectIdentifiers: [],
    expiresDays: '90',
  });
  const [generatedKit, setGeneratedKit] = useState(null);
  const [copiedFlag, setCopiedFlag] = useState('');

  const [waState, setWaState] = useState({
    loading: false,
    connecting: false,
    fetchingGroups: false,
    testing: false,
    savingConfig: false,
    runtime: null,
    settings: null,
    outbox: null,
    groups: [],
    draftGroupJid: '',
    draftGroupName: '',
    draftEvents: {
      created: true,
      status: true,
      assigned: true,
      updated: true,
      comments: true,
      attachments: true,
      links: true,
      deleted: true,
      releases: true,
      releaseArchived: false,
      teamChanges: false,
    },
  });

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

  const loadWhatsappStatus = useCallback(async ({ silent = false } = {}) => {
    if (!canSeeWhatsapp || !activeProjectId) return;
    if (!silent && waAbortRef.current) {
      waAbortRef.current.abort();
    }
    const controller = new AbortController();
    if (!silent) {
      waAbortRef.current = controller;
      setWaState((prev) => ({ ...prev, loading: true }));
    }
    try {
      const data = await api.getWhatsappStatus({ signal: controller.signal });
      if (controller.signal.aborted) return;
      setWaState((prev) => {
        const savedJid = data.settings?.selectedGroupJid || '';
        const savedName = data.settings?.selectedGroupName || '';
        const keepDraftSelection =
          prev.draftGroupJid && prev.groups.some((g) => g.jid === prev.draftGroupJid);
        return {
          ...prev,
          loading: false,
          runtime: data.runtime || null,
          settings: data.settings || null,
          outbox: data.outbox || null,
          draftGroupJid: keepDraftSelection ? prev.draftGroupJid : savedJid,
          draftGroupName: keepDraftSelection ? prev.draftGroupName : savedName,
          draftEvents: data.settings?.eventPreferences || prev.draftEvents,
        };
      });
    } catch (err) {
      if (err.name === 'AbortError' || controller.signal.aborted) return;
      if (!silent) {
        setWaState((prev) => ({ ...prev, loading: false }));
        setError(err.message || 'Could not load WhatsApp automation status.');
      }
    }
  }, [canSeeWhatsapp, activeProjectId]);

  useEffect(() => {
    loadSettingsData();
  }, [loadSettingsData]);

  const loadMcpData = useCallback(async () => {
    if (!isAdmin) return;
    setMcpState((prev) => ({ ...prev, loading: true }));
    try {
      const res = await api.getMcpCredentials();
      setMcpState((prev) => ({
        ...prev,
        loading: false,
        mcpEndpointUrl: res.mcpEndpointUrl || prev.mcpEndpointUrl,
        dashboardUrl: res.dashboardUrl || prev.dashboardUrl,
        credentials: res.credentials || [],
        projects: res.projects || [],
        members: res.members || [],
        recentAuditLogs: res.recentAuditLogs || [],
      }));
    } catch (err) {
      setMcpState((prev) => ({ ...prev, loading: false }));
      setError(err.message || 'Could not load MCP Connect credentials.');
    }
  }, [isAdmin]);

  useEffect(() => {
    loadMcpData();
  }, [loadMcpData]);

  useEffect(() => {
    const requestedSection = searchParams.get('section');
    if (requestedSection === 'mcp' && isAdmin) {
      setActiveSection('mcp');
      setTimeout(() => {
        sectionRefs.mcp?.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 150);
    }
  }, [searchParams, isAdmin]);

  useEffect(() => {
    setWaState((prev) => ({
      ...prev,
      settings: null,
      outbox: null,
      draftGroupJid: '',
      draftGroupName: '',
    }));
    loadWhatsappStatus();
    return () => {
      if (waAbortRef.current) {
        waAbortRef.current.abort();
      }
    };
  }, [loadWhatsappStatus]);

  useEffect(() => {
    if (!canSeeWhatsapp || !activeProjectId) return undefined;
    const status = waState.runtime?.connectionStatus;
    if (status !== 'connecting' && status !== 'qr_ready' && status !== 'reconnecting') {
      return undefined;
    }
    const timer = setInterval(() => {
      loadWhatsappStatus({ silent: true });
    }, 3000);
    return () => clearInterval(timer);
  }, [isAdmin, waState.runtime?.connectionStatus, loadWhatsappStatus]);

  useEffect(() => {
    if (!user) return;
    setName(user.name || '');
    setEmail(user.email || '');
    setAvatarTone(user.avatarTone || 'green');
    setWhatsappPhone(user.whatsappPhone || '');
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
      const profileRes = await api.updateProfile({ name, email, avatarTone, whatsappPhone });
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
        permAdditionalRole || null,
        permWhatsappPhone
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

  const handleConnectWhatsapp = async () => {
    setError('');
    setNotice('');
    setWaState((prev) => ({ ...prev, connecting: true }));
    try {
      const data = await api.connectWhatsapp();
      setWaState((prev) => ({
        ...prev,
        connecting: false,
        runtime: data.runtime || null,
        settings: data.settings || prev.settings,
      }));
      await loadWhatsappStatus({ silent: true });
    } catch (err) {
      setWaState((prev) => ({ ...prev, connecting: false }));
      setError(err.message || 'Could not start WhatsApp connection.');
    }
  };

  const handleDisconnectWhatsapp = async () => {
    setError('');
    setNotice('');
    setWaState((prev) => ({ ...prev, connecting: true }));
    try {
      const data = await api.disconnectWhatsapp();
      setWaState((prev) => ({
        ...prev,
        connecting: false,
        runtime: data.runtime || null,
        settings: data.settings || prev.settings,
        groups: [],
      }));
      setNotice('WhatsApp disconnected and session cleared.');
    } catch (err) {
      setWaState((prev) => ({ ...prev, connecting: false }));
      setError(err.message || 'Could not disconnect WhatsApp.');
    }
  };

  const handleFetchWhatsappGroups = async () => {
    setError('');
    setNotice('');
    setWaState((prev) => ({ ...prev, fetchingGroups: true }));
    try {
      const data = await api.getWhatsappGroups();
      const fetchedGroups = data.groups || [];
      setWaState((prev) => {
        const matchedSaved = fetchedGroups.find((g) => g.jid === prev.draftGroupJid);
        const exactDefault = fetchedGroups.find(
          (g) => g.subject === 'Tolii dashboard updates 🖥️'
        );
        const nextJid = matchedSaved?.jid || prev.draftGroupJid || exactDefault?.jid || '';
        const nextName =
          matchedSaved?.subject ||
          prev.draftGroupName ||
          exactDefault?.subject ||
          '';
        return {
          ...prev,
          fetchingGroups: false,
          groups: fetchedGroups,
          draftGroupJid: nextJid,
          draftGroupName: nextName,
        };
      });
      setNotice(`Loaded ${fetchedGroups.length} WhatsApp group(s). Select your target group and save.`);
    } catch (err) {
      setWaState((prev) => ({ ...prev, fetchingGroups: false }));
      setError(err.message || 'Could not load WhatsApp groups.');
    }
  };

  const handleSelectWhatsappGroup = (jid) => {
    const matched = waState.groups.find((g) => g.jid === jid);
    setWaState((prev) => ({
      ...prev,
      draftGroupJid: jid,
      draftGroupName: matched ? matched.subject : prev.draftGroupName,
    }));
  };

  const handleSaveWhatsappConfig = async (overrides = {}) => {
    setError('');
    setNotice('');
    setWaState((prev) => ({ ...prev, savingConfig: true }));
    try {
      const payload = {
        selectedGroupJid:
          overrides.selectedGroupJid !== undefined
            ? overrides.selectedGroupJid
            : waState.draftGroupJid,
        selectedGroupName:
          overrides.selectedGroupName !== undefined
            ? overrides.selectedGroupName
            : waState.draftGroupName,
        eventPreferences:
          overrides.eventPreferences !== undefined
            ? overrides.eventPreferences
            : waState.draftEvents,
        ...(overrides.isEnabled !== undefined ? { isEnabled: overrides.isEnabled } : {}),
      };
      const data = await api.updateWhatsappConfig(payload);
      setWaState((prev) => ({
        ...prev,
        savingConfig: false,
        settings: data.settings || prev.settings,
        runtime: data.runtime || prev.runtime,
        draftGroupJid: data.settings?.selectedGroupJid || '',
        draftGroupName: data.settings?.selectedGroupName || '',
        draftEvents: data.settings?.eventPreferences || prev.draftEvents,
      }));
      setNotice('WhatsApp configuration saved.');
    } catch (err) {
      setWaState((prev) => ({ ...prev, savingConfig: false }));
      setError(err.message || 'Failed to update WhatsApp configuration.');
    }
  };

  const handleSendWhatsappTest = async () => {
    setError('');
    setNotice('');
    setWaState((prev) => ({ ...prev, testing: true }));
    try {
      const data = await api.sendWhatsappTest({
        groupJid: waState.draftGroupJid,
        groupName: waState.draftGroupName,
      });
      setWaState((prev) => ({
        ...prev,
        testing: false,
        settings: data.settings || prev.settings,
      }));
      setNotice(data.message || 'Test message sent! You can now enable automatic notifications.');
    } catch (err) {
      setWaState((prev) => ({ ...prev, testing: false }));
      setError(err.message || 'Could not send test message.');
    }
  };

  const handleToggleWhatsappEnabled = async () => {
    const currentlyEnabled = Boolean(waState.settings?.isEnabled);
    await handleSaveWhatsappConfig({ isEnabled: !currentlyEnabled });
  };

  const handleRetryOutbox = async (id) => {
    setError('');
    try {
      await api.retryWhatsappOutbox(id);
      setNotice('Notification queued for retry.');
      await loadWhatsappStatus({ silent: true });
    } catch (err) {
      setError(err.message || 'Could not retry notification.');
    }
  };

  const openMakeMcpModal = (targetMember = null) => {
    const chosenUser = targetMember || mcpState.members[0] || members[0] || user;
    const chosenId = chosenUser?._id || chosenUser?.id || '';
    const firstName = String(chosenUser?.name || 'Member').trim().split(/\s+/)[0];
    setMcpForm({
      userId: chosenId ? String(chosenId) : '',
      name: `${firstName} Antigravity`,
      clientType: 'antigravity',
      scopes: ['read', 'write'],
      projectIdentifiers: [],
      expiresDays: '90',
    });
    setMcpModalOpen(true);
  };

  const handleToggleMcpScope = (scopeKey) => {
    if (scopeKey === 'read') return;
    setMcpForm((prev) => {
      const exists = prev.scopes.includes(scopeKey);
      const next = exists
        ? prev.scopes.filter((s) => s !== scopeKey)
        : [...prev.scopes, scopeKey];
      return { ...prev, scopes: next };
    });
  };

  const handleToggleMcpProject = (projKey) => {
    setMcpForm((prev) => {
      const exists = prev.projectIdentifiers.includes(projKey);
      return {
        ...prev,
        projectIdentifiers: exists
          ? prev.projectIdentifiers.filter((k) => k !== projKey)
          : [...prev.projectIdentifiers, projKey],
      };
    });
  };

  const handleCreateMcpCredential = async (e) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setMcpState((prev) => ({ ...prev, submitting: true }));
    try {
      const res = await api.createMcpCredential({
        userId: Number(mcpForm.userId),
        name: mcpForm.name,
        clientType: mcpForm.clientType,
        scopes: mcpForm.scopes,
        projectIdentifiers: mcpForm.projectIdentifiers,
        expiresDays: mcpForm.expiresDays === 'never' ? null : Number(mcpForm.expiresDays),
      });
      setMcpState((prev) => ({ ...prev, submitting: false }));
      setMcpModalOpen(false);
      setGeneratedKit(res);
      setCopiedFlag('');
      await loadMcpData();
    } catch (err) {
      setMcpState((prev) => ({ ...prev, submitting: false }));
      setError(err.message || 'Could not generate MCP token.');
    }
  };

  const handleRotateMcpCredential = async (cred) => {
    if (
      typeof window !== 'undefined' &&
      !window.confirm(
        `Rotate token for "${cred.name}" (${cred.user?.name})? The current token will stop working immediately.`
      )
    ) {
      return;
    }
    setError('');
    setNotice('');
    setMcpState((prev) => ({ ...prev, busyId: cred.id }));
    try {
      const res = await api.rotateMcpCredential(cred.id);
      setMcpState((prev) => ({ ...prev, busyId: null }));
      setGeneratedKit(res);
      setCopiedFlag('');
      await loadMcpData();
    } catch (err) {
      setMcpState((prev) => ({ ...prev, busyId: null }));
      setError(err.message || 'Could not rotate MCP token.');
    }
  };

  const handleRevokeMcpCredential = async (cred) => {
    if (
      typeof window !== 'undefined' &&
      !window.confirm(
        `Revoke MCP access for "${cred.name}" (${cred.user?.name})? Any AI client using this token will lose access immediately.`
      )
    ) {
      return;
    }
    setError('');
    setNotice('');
    setMcpState((prev) => ({ ...prev, busyId: cred.id }));
    try {
      await api.revokeMcpCredential(cred.id);
      setMcpState((prev) => ({ ...prev, busyId: null }));
      setNotice(`MCP credential "${cred.name}" has been revoked.`);
      await loadMcpData();
    } catch (err) {
      setMcpState((prev) => ({ ...prev, busyId: null }));
      setError(err.message || 'Could not revoke MCP credential.');
    }
  };

  const handleCopyKitValue = async (label, value) => {
    if (typeof navigator === 'undefined' || !navigator.clipboard) return;
    await navigator.clipboard.writeText(value);
    setCopiedFlag(label);
    setTimeout(() => setCopiedFlag(''), 2500);
  };

  const handleDownloadSetupFile = () => {
    if (!generatedKit) return;
    const memberSlug = slugifyFilenamePart(generatedKit.credential?.user?.name, 'member');
    const clientSlug = slugifyFilenamePart(generatedKit.credential?.clientType, 'mcp');
    const content = buildMcpSetupMarkdown({
      credential: generatedKit.credential,
      rawToken: generatedKit.rawToken,
      mcpUrl: generatedKit.mcpEndpointUrl,
      dashboardUrl: generatedKit.dashboardUrl,
    });
    triggerTextDownload(
      `TOLII_MCP_CONNECT_${memberSlug}-${clientSlug}.md`,
      content,
      'text/markdown;charset=utf-8'
    );
  };

  const handleDownloadJsonSnippet = (kind) => {
    if (!generatedKit) return;
    if (kind === 'antigravity') {
      triggerTextDownload(
        'mcp_config.json',
        buildAntigravityConfigJson({
          rawToken: generatedKit.rawToken,
          mcpUrl: generatedKit.mcpEndpointUrl,
        }),
        'application/json;charset=utf-8'
      );
      return;
    }
    triggerTextDownload(
      'opencode.json',
      buildOpencodeConfigJson({
        rawToken: generatedKit.rawToken,
        mcpUrl: generatedKit.mcpEndpointUrl,
      }),
      'application/json;charset=utf-8'
    );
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
          {SECTIONS.filter((sec) => {
            if (sec.whatsappOnly && !canSeeWhatsapp) return false;
            if (sec.adminOnly && !isAdmin) return false;
            return true;
          }).map((sec) => (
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
                  src={user?.avatarUrl}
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

            <Input
              label="WhatsApp Number (for @mentions in group updates)"
              placeholder="Include country code, e.g. 919876543210"
              value={whatsappPhone}
              onChange={(e) => setWhatsappPhone(e.target.value)}
            />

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
                      src={m.avatarUrl}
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
                      {m.whatsappPhone ? ` · WA: +${m.whatsappPhone}` : ''}
                    </span>
                  </div>
                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                    {isAdmin && (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => openMakeMcpModal(m)}
                      >
                        Make MCP
                      </Button>
                    )}
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={!hasRole(user, 'Administrator')}
                      onClick={() => {
                        setPermModalUser(m);
                        setPermRole(m.role);
                        setPermAdditionalRole(m.additionalRole || '');
                        setPermWhatsappPhone(m.whatsappPhone || '');
                      }}
                    >
                      Edit permissions
                    </Button>
                  </div>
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

          {/* 5. Project-Scoped WhatsApp Group Automation */}
          {canSeeWhatsapp && (
            <Card className="tolii-settings-card" ref={sectionRefs.whatsapp}>
              <div className="tolii-wa-header">
                <div>
                  <h2 className="tolii-settings-card__title">
                    WhatsApp Group Automation {activeProject ? `(${activeProject.projectKey})` : ''}
                  </h2>
                  <p className="tolii-settings-card__sub">
                    {isAdmin
                      ? 'Link the shared WhatsApp device via QR (Global Admin) and configure project-specific group alerts.'
                      : `Project Admin · Configure WhatsApp group alerts for ${activeProject?.name || 'this project'}.`}
                  </p>
                </div>
                <span
                  className={`tolii-wa-badge ${
                    waState.runtime?.isConnected
                      ? 'tolii-wa-badge--connected'
                      : waState.runtime?.connectionStatus === 'qr_ready'
                      ? 'tolii-wa-badge--qr'
                      : 'tolii-wa-badge--offline'
                  }`}
                >
                  {waState.runtime?.isConnected
                    ? `Connected${waState.runtime?.connectedPhone ? ` · +${waState.runtime.connectedPhone}` : ''}`
                    : waState.runtime?.connectionStatus || 'disconnected'}
                </span>
              </div>

              {waState.runtime?.lastError && (
                <div className="tolii-wa-alert">{waState.runtime.lastError}</div>
              )}

              {isArchived && (
                <div className="tolii-wa-alert">
                  This project is archived. WhatsApp configuration changes and test messages are disabled.
                </div>
              )}

              {/* Step 1: Device Link / QR (Global Administrator only) */}
              {isAdmin && (
                <div className="tolii-wa-block">
                <div className="tolii-wa-step-title">Step 1 · Link Dedicated WhatsApp Number</div>
                <div className="tolii-wa-actions">
                  <Button
                    variant="primary"
                    size="sm"
                    loading={waState.connecting}
                    onClick={handleConnectWhatsapp}
                  >
                    {waState.runtime?.isConnected ? 'Reconnect / Refresh' : 'Connect & Generate QR'}
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    loading={waState.loading}
                    onClick={() => loadWhatsappStatus()}
                  >
                    Refresh Status
                  </Button>
                  {(waState.runtime?.isConnected ||
                    waState.runtime?.connectionStatus === 'qr_ready' ||
                    waState.runtime?.connectionStatus === 'reconnecting') && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={handleDisconnectWhatsapp}
                    >
                      Disconnect & Clear Session
                    </Button>
                  )}
                </div>

                {waState.runtime?.qrDataUrl && !waState.runtime?.isConnected && (
                  <div className="tolii-wa-qr-box">
                    <img
                      src={waState.runtime.qrDataUrl}
                      alt="WhatsApp Linked Devices QR Code"
                      className="tolii-wa-qr-img"
                    />
                    <div className="tolii-wa-qr-hint">
                      Open WhatsApp on your dedicated phone → <strong>Linked Devices</strong> →{' '}
                      <strong>Link a Device</strong> → scan this QR code. Status refreshes automatically.
                    </div>
                  </div>
                )}
                </div>
              )}

              {/* Step 2 & 3: Fetch Groups, Select, Save & Send Test Message */}
              <div className="tolii-wa-block">
                <div className="tolii-wa-step-title">
                  Step 2 & 3 · Select Existing Group & Verify Test Message
                </div>
                <div className="tolii-wa-actions">
                  <Button
                    variant="secondary"
                    size="sm"
                    loading={waState.fetchingGroups}
                    disabled={!capabilities.canManageWhatsapp || !waState.runtime?.isConnected}
                    onClick={handleFetchWhatsappGroups}
                  >
                    Fetch WhatsApp Groups
                  </Button>
                </div>

                <div className="tolii-wa-group-row">
                  <Select
                    label="Target WhatsApp group"
                    value={waState.draftGroupJid}
                    onChange={(e) => handleSelectWhatsappGroup(e.target.value)}
                    options={[
                      { value: '', label: '-- Select a WhatsApp group --' },
                      ...(!waState.groups.some((g) => g.jid === waState.draftGroupJid) &&
                      waState.draftGroupJid
                        ? [
                            {
                              value: waState.draftGroupJid,
                              label: `${waState.draftGroupName || waState.draftGroupJid} (Saved)`,
                            },
                          ]
                        : []),
                      ...waState.groups.map((g) => ({
                        value: g.jid,
                        label: `${g.subject} (${g.participantCount} members)`,
                      })),
                    ]}
                  />
                </div>

                <div className="tolii-wa-actions">
                  <Button
                    variant="secondary"
                    size="sm"
                    loading={waState.savingConfig}
                    disabled={!capabilities.canManageWhatsapp || !waState.draftGroupJid}
                    onClick={() => handleSaveWhatsappConfig()}
                  >
                    Save Group Selection
                  </Button>
                  <Button
                    variant="primary"
                    size="sm"
                    loading={waState.testing}
                    disabled={
                      !capabilities.canManageWhatsapp ||
                      !waState.runtime?.isConnected ||
                      !waState.draftGroupJid
                    }
                    onClick={handleSendWhatsappTest}
                  >
                    Send Test Message
                  </Button>
                </div>

                <div className="tolii-wa-meta">
                  <span>
                    Saved destination:{' '}
                    <strong>
                      {waState.settings?.selectedGroupName
                        ? `${waState.settings.selectedGroupName} (${waState.settings.selectedGroupJid})`
                        : waState.settings?.selectedGroupJid || 'None selected'}
                    </strong>
                  </span>
                  <span>
                    Test verification:{' '}
                    <strong>
                      {waState.settings?.testVerifiedAt
                        ? `Verified (${new Date(waState.settings.testVerifiedAt).toLocaleString()})`
                        : 'Pending — click Send Test Message after selecting group'}
                    </strong>
                  </span>
                </div>
              </div>

              {/* Step 4: Enable Automatic Notifications + Event Toggles */}
              <div className="tolii-wa-block">
                <div className="tolii-wa-step-title">
                  Step 4 · Automatic Notifications & Event Filters
                </div>
                <div
                  className={`tolii-wa-master-toggle ${
                    waState.settings?.isEnabled
                      ? 'tolii-wa-master-toggle--on'
                      : 'tolii-wa-master-toggle--off'
                  }`}
                >
                  <div className="tolii-wa-master-info">
                    <div className="tolii-wa-master-heading">
                      <strong>Automatic group notifications</strong>
                      <span
                        className={`tolii-wa-state-pill ${
                          waState.settings?.isEnabled
                            ? 'tolii-wa-state-pill--on'
                            : 'tolii-wa-state-pill--off'
                        }`}
                      >
                        {waState.settings?.isEnabled ? 'Currently ON' : 'Currently OFF (Paused)'}
                      </span>
                    </div>
                    <span className="tolii-perm-row__desc">
                      {waState.settings?.isEnabled
                        ? `Live updates are actively sending to ${
                            waState.settings?.selectedGroupName || 'selected group'
                          }.`
                        : !waState.settings?.selectedGroupJid || !waState.settings?.testVerifiedAt
                        ? 'Locked OFF until you save a group and verify Send Test Message above.'
                        : 'Notifications are paused. Flip the switch to turn automatic group alerts ON.'}
                    </span>
                  </div>
                  <ToggleSwitch
                    checked={Boolean(waState.settings?.isEnabled)}
                    disabled={
                      !capabilities.canManageWhatsapp ||
                      waState.savingConfig ||
                      !waState.settings?.selectedGroupJid ||
                      !waState.settings?.testVerifiedAt
                    }
                    label="Toggle automatic WhatsApp group notifications"
                    onChange={handleToggleWhatsappEnabled}
                  />
                </div>

                <div className="tolii-pref-list">
                  {WA_EVENT_TOGGLES.map((ev) => (
                    <div key={ev.key} className="tolii-pref-row">
                      <span>{ev.label}</span>
                      <ToggleSwitch
                        checked={Boolean(waState.draftEvents[ev.key])}
                        disabled={!capabilities.canManageWhatsapp}
                        label={ev.label}
                        onChange={() =>
                          setWaState((prev) => ({
                            ...prev,
                            draftEvents: {
                              ...prev.draftEvents,
                              [ev.key]: !prev.draftEvents[ev.key],
                            },
                          }))
                        }
                      />
                    </div>
                  ))}
                </div>

                <div className="tolii-wa-actions">
                  <Button
                    variant="secondary"
                    size="sm"
                    loading={waState.savingConfig}
                    disabled={!capabilities.canManageWhatsapp}
                    onClick={() => handleSaveWhatsappConfig()}
                  >
                    Save Event Filters
                  </Button>
                </div>
              </div>

              {/* Delivery Queue Summary */}
              {waState.outbox && (
                <div className="tolii-wa-block">
                  <div className="tolii-wa-step-title">
                    Delivery Queue · Sent: {waState.outbox.stats?.sent || 0} | Pending:{' '}
                    {waState.outbox.stats?.pending || 0} | Failed:{' '}
                    {waState.outbox.stats?.failed || 0}
                  </div>
                  {Array.isArray(waState.outbox.recent) && waState.outbox.recent.length > 0 ? (
                    <div className="tolii-wa-outbox-list">
                      {waState.outbox.recent.slice(0, 8).map((item) => (
                        <div key={item.id} className="tolii-wa-outbox-row">
                          <div className="tolii-wa-outbox-info">
                            <span className="tolii-wa-outbox-type">
                              {item.eventType} {item.ticketCode ? `· ${item.ticketCode}` : ''}
                            </span>
                            <span className="tolii-wa-outbox-err">
                              Status: {item.status} ({item.attempts}/{item.maxAttempts})
                              {item.lastError ? ` · ${item.lastError}` : ''}
                            </span>
                          </div>
                          {item.status === 'failed' && (
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => handleRetryOutbox(item.id)}
                            >
                              Retry
                            </Button>
                          )}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="tolii-wa-qr-hint">No WhatsApp messages queued yet.</div>
                  )}
                </div>
              )}
            </Card>
          )}

          {/* 6. MCP Connect (Global Administrator Only) */}
          {isAdmin && (
            <Card className="tolii-settings-card" ref={sectionRefs.mcp}>
              <div className="tolii-wa-header">
                <div>
                  <h2 className="tolii-settings-card__title">MCP Connect · AI Agent Tokens</h2>
                  <p className="tolii-settings-card__sub">
                    Administrator only · Issue member-specific MCP tokens and download ready-to-use setup kits for Antigravity or OpenCode.
                  </p>
                </div>
                <Button variant="primary" size="sm" onClick={() => openMakeMcpModal()}>
                  + Make MCP for Member
                </Button>
              </div>

              <div className="tolii-mcp-warn">
                <strong>Endpoint:</strong> <code>{mcpState.mcpEndpointUrl}</code> · Tokens carry the exact role permissions &amp; project access of the selected member. Plaintext tokens are shown <strong>once</strong> at creation or rotation and never stored in the database.
              </div>

              <div className="tolii-wa-block">
                <div className="tolii-wa-step-title">
                  Issued Credentials ({mcpState.credentials.length})
                </div>
                {mcpState.loading ? (
                  <div className="tolii-wa-qr-hint">Loading MCP credentials...</div>
                ) : mcpState.credentials.length === 0 ? (
                  <div className="tolii-wa-qr-hint">
                    No MCP credentials generated yet. Click &ldquo;+ Make MCP for Member&rdquo; to issue one.
                  </div>
                ) : (
                  <div className="tolii-mcp-list">
                    {mcpState.credentials.map((cred) => {
                      const statusClass =
                        cred.status === 'ACTIVE'
                          ? 'tolii-mcp-chip--active'
                          : cred.status === 'REVOKED'
                          ? 'tolii-mcp-chip--revoked'
                          : 'tolii-mcp-chip--expired';
                      const projectText =
                        Array.isArray(cred.allowedProjects) && cred.allowedProjects.length > 0
                          ? cred.allowedProjects.map((p) => p.projectKey).join(', ')
                          : 'All authorized projects';
                      return (
                        <div key={cred.id} className="tolii-mcp-row">
                          <div className="tolii-mcp-row__main">
                            <div className="tolii-mcp-row__title">
                              <span>{cred.name}</span>
                              <span className={`tolii-mcp-chip ${statusClass}`}>{cred.status}</span>
                              <span className="tolii-mcp-chip">{cred.clientType}</span>
                            </div>
                            <div className="tolii-mcp-row__meta">
                              <strong>{cred.user?.name}</strong> ({cred.user?.email}) · Role:{' '}
                              {cred.user?.role} · Prefix: <code>{cred.tokenPrefix}...</code>
                            </div>
                            <div className="tolii-mcp-row__meta">
                              Scopes: <code>{(cred.scopes || []).join(', ')}</code> · Projects:{' '}
                              {projectText} · Expires:{' '}
                              {cred.expiresAt
                                ? new Date(cred.expiresAt).toLocaleDateString()
                                : 'Never'}
                              {cred.lastUsedAt
                                ? ` · Last used: ${new Date(cred.lastUsedAt).toLocaleString()}`
                                : ' · Never used yet'}
                            </div>
                          </div>
                          {cred.status !== 'REVOKED' && (
                            <div className="tolii-mcp-row__actions">
                              <Button
                                variant="secondary"
                                size="sm"
                                loading={mcpState.busyId === cred.id}
                                onClick={() => handleRotateMcpCredential(cred)}
                              >
                                Rotate
                              </Button>
                              <Button
                                variant="secondary"
                                size="sm"
                                loading={mcpState.busyId === cred.id}
                                onClick={() => handleRevokeMcpCredential(cred)}
                              >
                                Revoke
                              </Button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {mcpState.recentAuditLogs.length > 0 && (
                <div className="tolii-wa-block">
                  <div className="tolii-wa-step-title">Recent MCP Audit Trail</div>
                  <div className="tolii-wa-outbox-list">
                    {mcpState.recentAuditLogs.slice(0, 8).map((log) => (
                      <div key={log.id} className="tolii-wa-outbox-row">
                        <div className="tolii-wa-outbox-info">
                          <span className="tolii-wa-outbox-type">
                            {log.toolName} · {log.status.toUpperCase()}
                            {log.targetRef ? ` · ${log.targetRef}` : ''}
                          </span>
                          <span className="tolii-wa-outbox-err">
                            {log.user?.name || 'Anonymous'}
                            {log.project ? ` · ${log.project.projectKey}` : ''} ·{' '}
                            {new Date(log.createdAt).toLocaleString()}
                            {log.errorMessage ? ` · ${log.errorMessage}` : ''}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </Card>
          )}

          {/* 7. System Information */}
          <Card className="tolii-settings-card" ref={sectionRefs.system}>
            <h2 className="tolii-settings-card__title">System Information</h2>
            <div className="tolii-sys-lines">
              <p>{activeProject?.name || 'TeamDashboard'} workspace for invited team members.</p>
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
          <Input
            label="WhatsApp Number (for @mentions, optional)"
            placeholder="Country code + digits, e.g. 919876543210"
            value={permWhatsappPhone}
            onChange={(e) => setPermWhatsappPhone(e.target.value)}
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
          <Input
            label="WhatsApp Number (for @mentions, optional)"
            placeholder="Country code + digits, e.g. 919876543210"
            value={permWhatsappPhone}
            onChange={(e) => setPermWhatsappPhone(e.target.value)}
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

      {/* Make MCP for Member Modal */}
      <Modal
        open={mcpModalOpen}
        onClose={() => setMcpModalOpen(false)}
        title="Make MCP Token for Team Member"
        width={480}
      >
        <form
          onSubmit={handleCreateMcpCredential}
          style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}
        >
          <Select
            label="Team Member"
            value={mcpForm.userId}
            onChange={(e) => {
              const uid = e.target.value;
              const picked =
                (mcpState.members.length > 0 ? mcpState.members : members).find(
                  (u) => String(u.id || u._id) === String(uid)
                ) || null;
              const firstName = String(picked?.name || 'Member').trim().split(/\s+/)[0];
              setMcpForm((prev) => ({
                ...prev,
                userId: uid,
                name: `${firstName} ${
                  prev.clientType === 'opencode'
                    ? 'OpenCode'
                    : prev.clientType === 'opencode-mobile'
                    ? 'OpenCode Mobile'
                    : 'Antigravity'
                }`,
              }));
            }}
            options={(mcpState.members.length > 0 ? mcpState.members : members).map((u) => ({
              value: String(u.id || u._id),
              label: `${u.name} (${u.role}) · ${u.email}`,
            }))}
          />

          <Select
            label="AI Client Target"
            value={mcpForm.clientType}
            onChange={(e) => {
              const ct = e.target.value;
              const picked =
                (mcpState.members.length > 0 ? mcpState.members : members).find(
                  (u) => String(u.id || u._id) === String(mcpForm.userId)
                ) || null;
              const firstName = String(picked?.name || 'Member').trim().split(/\s+/)[0];
              const suffix =
                ct === 'opencode'
                  ? 'OpenCode'
                  : ct === 'opencode-mobile'
                  ? 'OpenCode Mobile'
                  : ct === 'antigravity'
                  ? 'Antigravity'
                  : 'MCP';
              setMcpForm((prev) => ({
                ...prev,
                clientType: ct,
                name: `${firstName} ${suffix}`,
              }));
            }}
            options={[
              { value: 'antigravity', label: 'Google Antigravity (Laptop)' },
              { value: 'opencode', label: 'OpenCode Desktop / CLI' },
              { value: 'opencode-mobile', label: 'OpenCode Mobile (Phone)' },
              { value: 'other', label: 'Other MCP Client' },
            ]}
          />

          <Input
            label="Credential Label"
            required
            placeholder="e.g. Hetal Antigravity"
            value={mcpForm.name}
            onChange={(e) => setMcpForm((prev) => ({ ...prev, name: e.target.value }))}
          />

          <div>
            <div className="tolii-wa-step-title" style={{ marginBottom: '6px' }}>
              Token Scopes
            </div>
            <div className="tolii-mcp-check-grid">
              <label className="tolii-mcp-check">
                <input type="checkbox" checked readOnly /> read (required)
              </label>
              <label className="tolii-mcp-check">
                <input
                  type="checkbox"
                  checked={mcpForm.scopes.includes('write')}
                  onChange={() => handleToggleMcpScope('write')}
                />{' '}
                write (create/update/comment)
              </label>
              <label className="tolii-mcp-check">
                <input
                  type="checkbox"
                  checked={mcpForm.scopes.includes('delete')}
                  onChange={() => handleToggleMcpScope('delete')}
                />{' '}
                delete (Admin delete/unlink only)
              </label>
            </div>
          </div>

          {mcpState.projects.length > 0 && (
            <div>
              <div className="tolii-wa-step-title" style={{ marginBottom: '6px' }}>
                Restrict Projects (leave unchecked for all authorized projects)
              </div>
              <div className="tolii-mcp-check-grid">
                {mcpState.projects.map((p) => (
                  <label key={p.id} className="tolii-mcp-check">
                    <input
                      type="checkbox"
                      checked={mcpForm.projectIdentifiers.includes(p.projectKey)}
                      onChange={() => handleToggleMcpProject(p.projectKey)}
                    />{' '}
                    {p.projectKey} · {p.name}
                  </label>
                ))}
              </div>
            </div>
          )}

          <Select
            label="Expiration"
            value={mcpForm.expiresDays}
            onChange={(e) => setMcpForm((prev) => ({ ...prev, expiresDays: e.target.value }))}
            options={[
              { value: '30', label: '30 days (High security)' },
              { value: '90', label: '90 days (Recommended)' },
              { value: '180', label: '180 days' },
              { value: '365', label: '1 year' },
              { value: 'never', label: 'Never expires (Admin only recommended)' },
            ]}
          />

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '4px' }}>
            <Button variant="secondary" onClick={() => setMcpModalOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" type="submit" loading={mcpState.submitting}>
              Generate Token &amp; Setup File
            </Button>
          </div>
        </form>
      </Modal>

      {/* One-Time Generated Token & Setup Kit Modal */}
      <Modal
        open={Boolean(generatedKit)}
        onClose={() => setGeneratedKit(null)}
        title={`MCP Setup Kit Ready · ${generatedKit?.credential?.user?.name || ''}`}
        width={540}
      >
        {generatedKit && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div className="tolii-mcp-warn">
              <strong>Shown once only:</strong> Save or download the setup file below now. After closing this dialog, the full Bearer token can never be retrieved again (only rotated).
            </div>

            <div>
              <div className="tolii-wa-step-title" style={{ marginBottom: '4px' }}>
                Bearer Token
              </div>
              <div className="tolii-mcp-token-box">{generatedKit.rawToken}</div>
            </div>

            <div className="tolii-wa-actions">
              <Button variant="primary" size="sm" onClick={handleDownloadSetupFile}>
                Download AI Setup File (.md)
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => handleDownloadJsonSnippet('antigravity')}
              >
                Download mcp_config.json
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => handleDownloadJsonSnippet('opencode')}
              >
                Download opencode.json
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => handleCopyKitValue('token', generatedKit.rawToken)}
              >
                {copiedFlag === 'token' ? 'Token Copied!' : 'Copy Token'}
              </Button>
            </div>

            <div className="tolii-wa-qr-hint">
              Send the downloaded <code>.md</code> file privately to{' '}
              <strong>{generatedKit.credential?.user?.name}</strong>. They can drop it directly into Antigravity or OpenCode and ask:{' '}
              <em>&ldquo;Connect TOLII MCP using this file and delete the setup file after verifying.&rdquo;</em>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <Button variant="primary" size="sm" onClick={() => setGeneratedKit(null)}>
                Done
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </AppShell>
  );
}
