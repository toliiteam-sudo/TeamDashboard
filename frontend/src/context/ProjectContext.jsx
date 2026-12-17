import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useRef,
  useMemo,
} from 'react';
import { useAuth } from './AuthContext';
import { api, setActiveProjectId } from '../services/api';
import {
  DEFAULT_PROJECT_MODULES,
  getProjectStorageKey,
  selectInitialProject,
  getProjectCapabilities,
} from '../utils/projectSelection';

const ProjectContext = createContext(null);

export function ProjectProvider({ children }) {
  const { user } = useAuth();
  const [projects, setProjects] = useState([]);
  const [selectedProjectId, setSelectedProjectId] = useState(null);
  const [projectsLoading, setProjectsLoading] = useState(false);
  const [projectsError, setProjectsError] = useState('');
  const requestSeqRef = useRef(0);
  const abortRef = useRef(null);
  const projectsRef = useRef([]);

  const loadProjects = useCallback(async ({ selectProjectId } = {}) => {
    if (!user) {
      if (abortRef.current) abortRef.current.abort();
      projectsRef.current = [];
      setProjects([]);
      setSelectedProjectId(null);
      setActiveProjectId(null);
      setProjectsLoading(false);
      setProjectsError('');
      return;
    }

    if (abortRef.current) {
      abortRef.current.abort();
    }
    const controller = new AbortController();
    abortRef.current = controller;
    const seq = ++requestSeqRef.current;

    setProjectsLoading(true);
    setProjectsError('');

    try {
      const res = await api.getProjects({}, { signal: controller.signal });
      if (seq !== requestSeqRef.current) return;

      const list = Array.isArray(res?.projects) ? res.projects : [];
      projectsRef.current = list;
      setProjects(list);

      const storageKey = getProjectStorageKey(user);
      const savedId =
        selectProjectId !== undefined && selectProjectId !== null
          ? String(selectProjectId)
          : localStorage.getItem(storageKey);
      const chosen = selectInitialProject(list, savedId);
      const nextId = chosen ? String(chosen.id ?? chosen._id) : null;

      setSelectedProjectId(nextId);
      setActiveProjectId(nextId);
      if (nextId) {
        localStorage.setItem(storageKey, nextId);
      } else {
        localStorage.removeItem(storageKey);
      }
    } catch (err) {
      if (err?.name === 'AbortError' || seq !== requestSeqRef.current) return;
      setProjects([]);
      setSelectedProjectId(null);
      setActiveProjectId(null);
      setProjectsError(err?.message || 'Unable to load projects.');
    } finally {
      if (seq === requestSeqRef.current) {
        setProjectsLoading(false);
      }
    }
  }, [user]);

  useEffect(() => {
    loadProjects();
    return () => {
      if (abortRef.current) abortRef.current.abort();
    };
  }, [loadProjects]);

  const activeProject = useMemo(() => {
    if (!selectedProjectId) return null;
    return (
      projects.find((p) => String(p.id ?? p._id) === String(selectedProjectId)) || null
    );
  }, [projects, selectedProjectId]);

  const selectProject = useCallback(
    (nextProjectOrId) => {
      const targetId =
        typeof nextProjectOrId === 'object' && nextProjectOrId !== null
          ? String(nextProjectOrId.id ?? nextProjectOrId._id ?? '')
          : String(nextProjectOrId ?? '');

      const matched = projectsRef.current.find((p) => String(p.id ?? p._id) === targetId);
      if (!matched) return null;

      const resolvedId = String(matched.id ?? matched._id);
      setSelectedProjectId(resolvedId);
      setActiveProjectId(resolvedId);
      if (user) {
        localStorage.setItem(getProjectStorageKey(user), resolvedId);
      }
      return matched;
    },
    [projects, user]
  );

  const capabilities = useMemo(
    () => getProjectCapabilities(user, activeProject),
    [user, activeProject]
  );

  const projectModules = useMemo(() => {
    if (Array.isArray(activeProject?.modules) && activeProject.modules.length > 0) {
      return activeProject.modules;
    }
    return DEFAULT_PROJECT_MODULES;
  }, [activeProject]);

  const value = useMemo(
    () => ({
      projects,
      activeProject,
      activeProjectId: activeProject ? String(activeProject.id ?? activeProject._id) : null,
      projectsLoading,
      projectsError,
      isArchived: activeProject?.status === 'Archived',
      capabilities,
      projectModules,
      selectProject,
      refreshProjects: loadProjects,
    }),
    [
      projects,
      activeProject,
      projectsLoading,
      projectsError,
      capabilities,
      projectModules,
      selectProject,
      loadProjects,
    ]
  );

  return <ProjectContext.Provider value={value}>{children}</ProjectContext.Provider>;
}

export const useProject = () => useContext(ProjectContext);
