import React, { useState, useEffect, useCallback, useRef } from 'react';
import { ModalOverlay } from './ModalOverlay';
import { useNavigate } from 'react-router-dom';
import { Trans, useTranslation } from 'react-i18next';
import { compareText, formatDate as formatDateLocale } from '../i18n/format';
import { t as translate } from '../i18n';
import {
  DndContext,
  closestCenter,
  PointerSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import type { DragEndEvent } from '@dnd-kit/core';
import {
  SortableContext,
  useSortable,
  rectSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { FaCloud, FaDesktop, FaArrowLeft, FaFolder, FaUserFriends, FaFileArchive, FaPlus } from 'react-icons/fa';
import { api, ApiError } from '../services/api';
import { cloudApi } from '../services/cloudApi';
import { offlineCloud } from '../services/offlineCloud';
import { forgetLastSessionFor } from '../services/lastSession';
import { activeCloudCounterparts } from '../services/deviceProjectSync';
import { isWeb, isDesktopTauri } from '../services/platform';
import { getApiBase } from '../config';
import { useProjectStore } from '../stores/projectStore';
import { useSettingsStore } from '../stores/settingsStore';
import type { ProjectInfo } from '../services/api';
import { cloudZipImportClient, importProjectFromZip } from '../utils/zipImport';
import { showToast } from './Toast';
import type { MenuItem } from './MenuBar';
import { useGoBack } from '../hooks/useGoBack';
import {
  LINKED_FILE_FORMATS, LINKED_FORMAT_LABELS, normalizeLinkedFormat, projectFolderName,
} from '../utils/linkedFileFormat';
import Select from './Select';
import ProjectScreen from './ProjectScreen';
import { useMenuInView } from '../hooks/useMenuInView';
import PageMenuButton from './PageMenuButton';
import { ColorSwatchRow, DragGrip, PinnedMark } from './ItemMenuParts';
import { forgetDeviceSyncStatus } from '../services/deviceProjectSync';

/** The folder a project is kept in on disk (issue #135), or null. */
function folderOf(project: ProjectInfo): string | null {
  const f = project.properties?.folder_path;
  return typeof f === 'string' && f.trim() ? f : null;
}

function joinFolder(dir: string, name: string): string {
  const sep = dir.includes('\\') && !dir.includes('/') ? '\\' : '/';
  return `${dir.replace(/[/\\]+$/, '')}${sep}${name}`;
}

type ProjectSource = 'local' | 'cloud';

/** Web is always cloud; the toggle would be misleading. */
const WEB_ONLY_CLOUD = isWeb();

type SortKey = 'custom' | 'name' | 'created' | 'updated' | 'color';

interface ProjectWithCount extends ProjectInfo {
  script_count: number;
}

// ── Sortable card wrapper ────────────────────────────────────────────────

interface SortableCardProps {
  project: ProjectWithCount;
  sortKey: SortKey;
  source: ProjectSource;
  onNavigate: (id: string) => void;
  onPin: (id: string, pinned: boolean) => void;
  onColor: (id: string, color: string) => void;
  onDelete: (id: string) => void;
  onRename: (id: string, name: string) => void;
  formatDate: (iso: string) => string;
}

const SortableCard: React.FC<SortableCardProps> = ({
  project,
  sortKey,
  source,
  onNavigate,
  onPin,
  onColor,
  onDelete,
  onRename,
  formatDate,
}) => {
  const { t } = useTranslation(['projects', 'common']);
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: project.id, disabled: sortKey !== 'custom' || !!project.shared });
  // A project someone shared with you: its name, colour, pin and order are
  // the owner's, so only opening it is offered here.
  const shared = project.shared;

  const [showActions, setShowActions] = useState(false);
  const menuRef = useMenuInView<HTMLDivElement>(showActions);
  const [editing, setEditing] = useState(false);
  const [editName, setEditName] = useState(project.name);
  const cardRef = useRef<HTMLDivElement | null>(null);

  // Close the actions dropdown when clicking outside the card. Without this,
  // the menu stays open as the user moves around the page.
  React.useEffect(() => {
    if (!showActions) return;
    const handler = (e: MouseEvent) => {
      if (cardRef.current && !cardRef.current.contains(e.target as Node)) {
        setShowActions(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [showActions]);

  const handleRenameSubmit = () => {
    const trimmed = editName.trim();
    if (trimmed && trimmed !== project.name) {
      onRename(project.id, trimmed);
    } else {
      setEditName(project.name);
    }
    setEditing(false);
  };

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
    zIndex: isDragging ? 100 : undefined,
  };

  // One line of details. Created, and whether the project is on this device
  // or in the cloud (the switch above already says), are in its tooltip.
  const detailsTitle = [
    t('list.created', { date: formatDate(project.created_at) }),
    t('list.modified', { date: formatDate(project.updated_at) }),
    source === 'cloud' ? t('list.storedCloud') : t('list.storedLocal'),
  ].join('\n');

  return (
    <div
      ref={(node) => { setNodeRef(node); cardRef.current = node; }}
      style={style}
      className={`project-card${project.pinned ? ' pinned' : ''}${showActions ? ' menu-open' : ''}`}
    >
      {/* Color stripe */}
      {project.color && (
        <div
          className="project-card-color-stripe"
          style={{ backgroundColor: project.color }}
        />
      )}

      <div className="project-card-row">
        {/* Drag handle: only where dragging does something */}
        {sortKey === 'custom' && !shared && (
          <DragGrip dragProps={{ ...attributes, ...listeners }} />
        )}

        {/* Card body — clicking navigates, double-click name to rename */}
        <div className="project-card-body" onClick={() => !editing && onNavigate(project.id)}>
          {editing ? (
            <input
              className="inline-rename-input"
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleRenameSubmit();
                if (e.key === 'Escape') { setEditName(project.name); setEditing(false); }
              }}
              onBlur={handleRenameSubmit}
              onClick={(e) => e.stopPropagation()}
              autoFocus
            />
          ) : (
            <div
              className="project-card-name"
              onDoubleClick={(e) => { if (shared) return; e.stopPropagation(); setEditing(true); setEditName(project.name); }}
              title={shared ? undefined : t('list.doubleClickRename')}
            >
              <span className="project-card-name-text">{project.name}</span>
              {project.pinned && <PinnedMark />}
            </div>
          )}
          <div className="project-card-meta" title={detailsTitle}>
            <span>{t('view.scripts', { count: project.script_count })}</span>
            <span className="project-card-dot">&middot;</span>
            <span>{t('list.modified', { date: formatDate(project.updated_at) })}</span>
            {shared ? (
              <>
                <span className="project-card-dot">&middot;</span>
                <span
                  className="source-badge source-badge--shared"
                  title={t('list.sharedTitle', { name: shared.owner_name, role: t(`list.sharedRole.${shared.role}`) })}
                >
                  <FaUserFriends /> <bdi>{t('list.sharedBadge', { name: shared.owner_name })}</bdi>
                  <span className="project-card-dot">&middot;</span>
                  {t(`list.sharedRole.${shared.role}`)}
                </span>
              </>
            ) : source === 'local' && folderOf(project) ? (
              <>
                <span className="project-card-dot">&middot;</span>
                <span className="source-badge source-badge--local" title={t('list.savedTo', { folder: folderOf(project) })}>
                  <FaFolder /> {t('list.folderBadge')}
                </span>
              </>
            ) : null}
          </div>
        </div>

        {/* Everything else is in the ⋮ menu */}
        {!shared && (
          <button
            type="button"
            className={`card-action-btn more-btn${showActions ? ' active' : ''}`}
            onClick={(e) => { e.stopPropagation(); setShowActions((v) => !v); }}
            title={t('list.moreActions')}
            aria-label={t('list.moreActions')}
            aria-haspopup="menu"
            aria-expanded={showActions}
          >
            &#x22EE;
          </button>
        )}
      </div>

      {/* Actions dropdown — Rename and Delete are reachable regardless of
          whether the project has scripts. Confirmation for non-empty
          projects is handled by the parent's pendingDelete dialog. */}
      {showActions && !shared && (
        <div ref={menuRef} className="script-actions-dropdown project-card-menu" onClick={(e) => e.stopPropagation()} role="menu">
          <button type="button" className="dropdown-item" role="menuitem"
            onClick={() => { setShowActions(false); onNavigate(project.id); }}>
            {t('list.open')}
          </button>
          <button type="button" className="dropdown-item" role="menuitem"
            onClick={() => { setShowActions(false); setEditing(true); setEditName(project.name); }}>
            {t('common:rename')}
          </button>
          <button type="button" className="dropdown-item" role="menuitem"
            onClick={() => { setShowActions(false); onPin(project.id, !project.pinned); }}>
            {project.pinned ? t('list.unpin') : t('list.pin')}
          </button>
          <ColorSwatchRow value={project.color} onPick={(c) => { onColor(project.id, c); setShowActions(false); }} />
          <div className="dropdown-separator" />
          <button type="button" className="dropdown-item dropdown-item-danger" role="menuitem"
            onClick={() => { setShowActions(false); onDelete(project.id); }}>
            {t('common:delete')}
          </button>
        </div>
      )}
    </div>
  );
};

// ── Main component ───────────────────────────────────────────────────────

const ProjectList: React.FC = () => {
  const { t } = useTranslation(['projects', 'common', 'toolbar']);
  const navigate = useNavigate();
  const goBack = useGoBack();
  const [projects, setProjects] = useState<ProjectWithCount[]>([]);
  const [loading, setLoading] = useState(true);
  const [showNewDialog, setShowNewDialog] = useState(false);
  const [newProjectName, setNewProjectName] = useState('');
  const [creating, setCreating] = useState(false);
  // Where a new local project is kept (desktop, issue #135): the library, or a
  // folder on disk. `newFolderPicked` is a folder the writer chose outright —
  // an existing "MyFilm/scripts", say — rather than one named after the project.
  const defaultProjectFolder = useSettingsStore((s) => s.defaultProjectFolder);
  const defaultFileFormat = useSettingsStore((s) => s.defaultFileFormat);
  const canUseFolders = isDesktopTauri();
  const [newLocation, setNewLocation] = useState<'library' | 'folder'>('library');
  const [newFolderPicked, setNewFolderPicked] = useState<string | null>(null);
  const [newFileFormat, setNewFileFormat] = useState<string>('odraft');
  const [source, setSource] = useState<ProjectSource>(() => {
    if (WEB_ONLY_CLOUD) return 'cloud';
    return ((localStorage.getItem('opendraft:projectSource') as ProjectSource) || 'local');
  });
  const [sortKey, setSortKey] = useState<SortKey>(() => {
    return (localStorage.getItem('opendraft:projectSort') as SortKey) || 'custom';
  });
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string>('');

  const accessToken = useSettingsStore((s) => s.collabAuth.accessToken);
  const cloudUserId = useSettingsStore((s) => s.collabAuth.user?.id);
  const authVerified = useSettingsStore((s) => s.authVerified);
  const signedIn = Boolean(accessToken && authVerified);
  const canBrowseCloud = signedIn || (!WEB_ONLY_CLOUD && !!accessToken && !!cloudUserId);
  const syncCloudProjects = useProjectStore((s) => s.syncCloudProjects);
  const markCloudProject = useProjectStore((s) => s.markCloudProject);
  const unmarkCloudProject = useProjectStore((s) => s.unmarkCloudProject);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
  );

  // Persist the chosen tab so reopening the app remembers what the user was
  // browsing last. Web stays locked to 'cloud' so we don't clobber that.
  useEffect(() => {
    if (!WEB_ONLY_CLOUD) {
      try { localStorage.setItem('opendraft:projectSource', source); } catch { /* ignore */ }
    }
  }, [source]);

  const fetchProjects = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      // A native saved session can still browse its cached library before
      // the server has verified the token at startup.
      if (source === 'cloud' && !canBrowseCloud) {
        setProjects([]);
        setLoading(false);
        return;
      }
      const client = source === 'cloud' ? offlineCloud : api;
      let projectList = await client.listProjects();
      // Keep the cloud-project marker set in sync with what the server
      // currently returns. ProjectView reads this to dispatch reads/writes
      // to cloudApi.
      if (source === 'cloud') {
        if (useSettingsStore.getState().collabAuth.user?.id !== cloudUserId) return;
        syncCloudProjects(projectList.map((p) => p.id));
        const counterparts = await activeCloudCounterparts().catch(() => new Set<string>());
        projectList = projectList.filter(p => !counterparts.has(p.id));
      }
      const withCounts: ProjectWithCount[] = await Promise.all(
        projectList.map(async (p) => {
          try {
            const scripts = await client.listScripts(p.id);
            return { ...p, script_count: scripts.length };
          } catch {
            return { ...p, script_count: 0 };
          }
        }),
      );
      if (source !== 'cloud' || useSettingsStore.getState().collabAuth.user?.id === cloudUserId) setProjects(withCounts);
    } catch (err) {
      if (source === 'cloud' && useSettingsStore.getState().collabAuth.user?.id !== cloudUserId) return;
      setProjects([]);
      setErrorMsg(err instanceof Error ? err.message : t('list.loadFailed'));
    }
    setLoading(false);
  }, [source, canBrowseCloud, cloudUserId, syncCloudProjects]);

  useEffect(() => {
    fetchProjects();
  }, [fetchProjects]);

  useEffect(() => {
    localStorage.setItem('opendraft:projectSort', sortKey);
  }, [sortKey]);

  // ── Sorting ──

  const { pinnedProjects, unpinnedProjects } = React.useMemo(() => {
    const list = [...projects];

    const compareFn = (a: ProjectWithCount, b: ProjectWithCount): number => {
      switch (sortKey) {
        case 'name':
          return compareText(a.name, b.name);
        case 'created':
          return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
        case 'updated':
          return new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime();
        case 'color':
          return (a.color || 'zzz').localeCompare(b.color || 'zzz');
        case 'custom':
        default:
          return a.sort_order - b.sort_order;
      }
    };

    // Pinned items sorted by sort_order only, unpinned by user-selected sort
    const pinned = list.filter((p) => p.pinned).sort((a, b) => a.sort_order - b.sort_order);
    const unpinned = list.filter((p) => !p.pinned).sort(compareFn);
    return { pinnedProjects: pinned, unpinnedProjects: unpinned };
  }, [projects, sortKey]);

  const allSortedProjects = React.useMemo(
    () => [...pinnedProjects, ...unpinnedProjects],
    [pinnedProjects, unpinnedProjects],
  );

  // ── Handlers ──

  /** All mutations route through whichever backend currently owns this view.
   *  Cloud view → cloudApi. Local view → api (local SQLite on Tauri). */
  const client = source === 'cloud' ? cloudApi : api;

  /** The folder a new project would be created in, or null for none chosen yet. */
  const newProjectFolderPath = (): string | null => {
    if (newFolderPicked) return newFolderPicked;
    if (!defaultProjectFolder || !newProjectName.trim()) return null;
    return joinFolder(defaultProjectFolder, projectFolderName(newProjectName.trim()));
  };

  const chooseNewProjectFolder = async () => {
    try {
      const lf = await import('../services/linkedFiles');
      const picked = await lf.pickFolder(t('list.folderForProject'), newFolderPicked || defaultProjectFolder || undefined);
      if (picked) {
        setNewFolderPicked(picked);
        setNewLocation('folder');
      }
    } catch (err) {
      showToast(t('list.pickerFailed', { error: err instanceof Error ? err.message : String(err) }), 'error');
    }
  };

  const handleCreateProject = async () => {
    if (!newProjectName.trim()) return;
    if (source === 'cloud' && !signedIn) {
      window.dispatchEvent(new CustomEvent('opendraft:auth-required'));
      return;
    }
    setCreating(true);
    try {
      const folder = newProjectFolderPath();
      if (source === 'local' && newLocation === 'folder') {
        if (!folder) {
          showToast(t('list.chooseFolderFirst'), 'error');
          setCreating(false);
          return;
        }
        const lf = await import('../services/linkedFiles');
        const { project, scan } = await lf.createProjectInFolder(
          newProjectName.trim(), folder, normalizeLinkedFormat(newFileFormat),
        );
        setShowNewDialog(false);
        setNewProjectName('');
        if (scan.added > 0) {
          showToast(t('list.createdWithScripts', { name: project.name, count: scan.added }), 'success');
        }
        await fetchProjects();
        setCreating(false);
        return;
      }
      const created = await client.createProject(newProjectName.trim());
      if (source === 'cloud') markCloudProject(created.id);
      setShowNewDialog(false);
      setNewProjectName('');
      await fetchProjects();
    } catch (err) {
      showToast(err instanceof Error ? err.message : t('list.createFailed'), 'error');
    }
    setCreating(false);
  };

  const handleRename = useCallback(
    async (id: string, name: string) => {
      const prev = projects.find((p) => p.id === id);
      setProjects((list) =>
        list.map((p) => (p.id === id ? { ...p, name } : p)),
      );
      try {
        await client.updateProject(id, { name });
      } catch {
        if (prev) {
          setProjects((list) =>
            list.map((p) => (p.id === id ? { ...p, name: prev.name } : p)),
          );
        }
      }
    },
    [projects, client],
  );

  const handlePin = useCallback(
    async (id: string, pinned: boolean) => {
      setProjects((prev) =>
        prev.map((p) => (p.id === id ? { ...p, pinned } : p)),
      );
      try {
        await client.updateProject(id, { pinned });
      } catch {
        // revert on failure
        setProjects((prev) =>
          prev.map((p) => (p.id === id ? { ...p, pinned: !pinned } : p)),
        );
      }
    },
    [client],
  );

  const handleColor = useCallback(
    async (id: string, color: string) => {
      setProjects((prev) =>
        prev.map((p) => (p.id === id ? { ...p, color } : p)),
      );
      try {
        await client.updateProject(id, { color });
      } catch {
        // silently fail — color already updated visually
      }
    },
    [client],
  );

  const handleDelete = useCallback((id: string) => {
    setPendingDeleteId(id);
  }, []);

  const confirmDelete = useCallback(async () => {
    if (!pendingDeleteId) return;
    try {
      await (source === 'cloud' ? offlineCloud : api).deleteProject(pendingDeleteId);
      if (source === 'cloud') unmarkCloudProject(pendingDeleteId);
      // Or the start screen keeps trying to reopen a script that went with it.
      forgetLastSessionFor(pendingDeleteId);
      forgetDeviceSyncStatus(pendingDeleteId);
      showToast(t('list.deleted'), 'success');
      await fetchProjects();
    } catch (err) {
      showToast(
        t('list.deleteFailed', { error: err instanceof Error ? err.message : String(err) }),
        'error',
      );
    }
    setPendingDeleteId(null);
  }, [pendingDeleteId, fetchProjects, source, unmarkCloudProject]);

  const handleDragEnd = useCallback(
    (event: DragEndEvent) => {
      const { active, over } = event;
      if (!over || active.id === over.id) return;

      const oldIndex = allSortedProjects.findIndex((p) => p.id === active.id);
      const newIndex = allSortedProjects.findIndex((p) => p.id === over.id);
      if (oldIndex < 0 || newIndex < 0) return;

      const reordered = [...allSortedProjects];
      const [moved] = reordered.splice(oldIndex, 1);
      reordered.splice(newIndex, 0, moved);

      // Assign new sort_order values
      const updated = reordered.map((p, i) => ({ ...p, sort_order: i }));
      setProjects(updated);

      // Persist
      client.reorderProjects(updated.map((p) => ({ id: p.id, sort_order: p.sort_order }))).catch(() => {});
    },
    [allSortedProjects, client],
  );

  /** Open a project, recording that it was reached from this screen so its
      "← Projects" control can pop back here instead of pushing a second copy
      of this screen on top of it (issue #66). */
  const openProject = useCallback(
    (id: string) => navigate(`/project/${id}`, { state: { from: '/projects' } }),
    [navigate],
  );

  /** Open a project zip as a new project, in whichever place this view shows:
   *  this device, or the signed-in cloud account. The button and File both
   *  run this. */
  const handleImportProject = async () => {
    const toCloud = source === 'cloud';
    if (toCloud && !signedIn) {
      window.dispatchEvent(new CustomEvent('opendraft:auth-required'));
      return;
    }
    try {
      const { openBinaryFile } = await import('../utils/fileOps');
      const result = await openBinaryFile([
        { name: t('list.zipArchive'), extensions: ['zip'] },
      ]);
      if (!result) return;
      const res = await importProjectFromZip(
        result.content,
        result.name,
        toCloud ? cloudZipImportClient() : undefined,
      );
      // ProjectView reads this marker to send the project's reads and writes
      // to the cloud; set it before opening, not after the list reloads.
      if (toCloud) markCloudProject(res.projectId);
      await fetchProjects();
      const problems: string[] = [];
      if (res.failed.length > 0) {
        problems.push(t('list.import.scriptsFailed', { count: res.failed.length, names: res.failed.join(', ') }));
      }
      if (res.assetsOmitted) problems.push(t('list.import.imagesOmitted'));
      if (res.assetsFailed > 0) problems.push(t('list.import.imagesFailed', { count: res.assetsFailed }));
      if (!res.propertiesRestored) problems.push(t('list.import.propertiesFailed'));
      if (problems.length > 0) {
        showToast(t('list.import.withProblems', { problems: problems.join('; ') }), 'info');
      } else {
        showToast(t('list.import.done'), 'success');
      }
      openProject(res.projectId);
    } catch (err) {
      console.error('[ProjectList] project import failed', err);
      // Sign-in, quota and verify-email refusals already opened their own
      // dialog; a toast on top would only repeat it as raw text.
      if (err instanceof ApiError && err.handled) return;
      showToast(
        t('list.import.failed', { error: err instanceof Error ? err.message : String(err) }),
        'error',
      );
    }
  };

  // File › Import ▸ Project from ZIP… — the same command as + New Project ▾.
  const projectListImportItems: MenuItem[] = [
    {
      icon: <FaFileArchive />,
      label: translate('menu:file.projectFromZip'),
      action: () => { void handleImportProject(); },
    },
  ];

  const openNewProjectDialog = () => {
    setNewLocation(canUseFolders && source === 'local' && defaultProjectFolder ? 'folder' : 'library');
    setNewFolderPicked(null);
    setNewFileFormat(normalizeLinkedFormat(defaultFileFormat));
    setShowNewDialog(true);
  };

  const formatDate = (iso: string): string => {
    try {
      return formatDateLocale(iso, {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      }) || iso;
    } catch {
      return iso;
    }
  };

  return (
    <ProjectScreen importItems={projectListImportItems}>
    <div className="project-list-page">
      <div className="project-list-header">
        {/*
          The projects screen is a route of its own, so leaving it needs a
          control of its own. Without one the only ways out were the browser
          chrome, which a Tauri window does not have, and the Android hardware
          Back button — leaving iPad users stuck here (issue #65).
        */}
        <div className="project-list-title-area">
          <button
            type="button"
            className="screen-back-btn"
            onClick={goBack}
            title={t('list.backToScreenplay')}
            aria-label={t('list.backToScreenplay')}
          >
            <FaArrowLeft />
          </button>
          <h1 className="project-list-title">{t('list.title')}</h1>
          {WEB_ONLY_CLOUD ? (
            <span className="project-list-subtitle">
              {'OpenDraft Cloud' /* i18n-ignore: product name */}
              {getApiBase() && (
                <>
                  {' · '}
                  <span title={t('list.serverTitle')}>{getApiBase()}</span>
                </>
              )}
            </span>
          ) : (
            // Where the projects below are kept. It replaces the tab bar that
            // sat above the header and the subtitle that repeated it.
            <div className="project-switch" role="tablist" aria-label={t('list.whereKept')}>
              <button
                type="button"
                role="tab"
                aria-selected={source === 'local'}
                className={`project-switch-btn${source === 'local' ? ' active' : ''}`}
                onClick={() => setSource('local')}
              >
                <FaDesktop aria-hidden="true" /> {t('list.thisDevice')}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={source === 'cloud'}
                className={`project-switch-btn${source === 'cloud' ? ' active' : ''}`}
                onClick={() => setSource('cloud')}
                title={getApiBase() ? `${t('list.serverTitle')}: ${getApiBase()}` : undefined}
              >
                <FaCloud aria-hidden="true" /> {/* i18n-ignore: product name */}OpenDraft Cloud
              </button>
            </div>
          )}
        </div>
        <div className="project-list-controls">
          <Select
            aria-label={t('open.sortLabel')}
            className="sort-select"
            value={sortKey}
            onChange={(e) => setSortKey(e.target.value as SortKey)}
          >
            <option value="custom">{t('list.sort.custom')}</option>
            <option value="name">{t('common:name')}</option>
            <option value="created">{t('list.sort.created')}</option>
            <option value="updated">{t('list.sort.updated')}</option>
            <option value="color">{t('list.sort.color')}</option>
          </Select>
          <div className="split-btn">
            <button className="project-new-btn split-btn-main" onClick={openNewProjectDialog}>
              {t('list.newProject')}
            </button>
            <PageMenuButton
              className="project-new-btn split-btn-more"
              label={null}
              ariaLabel={t('list.moreNew')}
              title={t('list.moreNew')}
              align="right"
              items={[
                { icon: <FaPlus />, label: t('list.newProjectItem'), action: openNewProjectDialog },
                { icon: <FaFileArchive />, label: translate('menu:file.importProjectZip'), action: () => { void handleImportProject(); } },
              ]}
            />
          </div>
        </div>
      </div>

      {loading ? (
        <div className="project-list-loading">{t('list.loading')}</div>
      ) : source === 'cloud' && !canBrowseCloud ? (
        <div className="project-list-empty">
          <div className="project-list-empty-icon">&#9729;</div>
          <div>{t('list.signInPrompt')}</div>
        </div>
      ) : errorMsg ? (
        <div className="project-list-empty">
          <div className="project-list-empty-icon">&#9888;</div>
          <div>{errorMsg}</div>
        </div>
      ) : projects.length === 0 ? (
        <div className="project-list-empty">
          <div className="project-list-empty-icon">&#128209;</div>
          <div>
            {source === 'cloud'
              ? (WEB_ONLY_CLOUD
                  ? t('list.empty')
                  : t('list.emptyCloud'))
              : t('list.empty')}
          </div>
        </div>
      ) : (
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={handleDragEnd}
        >
          {pinnedProjects.length > 0 && (
            <>
              <div className="pinned-section-header">{t('list.pinned')}</div>
              <SortableContext
                items={pinnedProjects.map((p) => p.id)}
                strategy={rectSortingStrategy}
              >
                <div className="project-list-grid">
                  {pinnedProjects.map((project) => (
                    <SortableCard
                      key={project.id}
                      project={project}
                      sortKey={sortKey}
                      source={source}
                      onNavigate={openProject}
                      onPin={handlePin}
                      onColor={handleColor}
                      onDelete={handleDelete}
                      onRename={handleRename}
                      formatDate={formatDate}
                    />
                  ))}
                </div>
              </SortableContext>
            </>
          )}
          {unpinnedProjects.length > 0 && (
            <>
              <div className="section-header">{t('list.allProjects')}</div>
              <SortableContext
                items={unpinnedProjects.map((p) => p.id)}
                strategy={rectSortingStrategy}
              >
                <div className="project-list-grid">
                  {unpinnedProjects.map((project) => (
                    <SortableCard
                      key={project.id}
                      project={project}
                      sortKey={sortKey}
                      source={source}
                      onNavigate={openProject}
                      onPin={handlePin}
                      onColor={handleColor}
                      onDelete={handleDelete}
                      onRename={handleRename}
                      formatDate={formatDate}
                    />
                  ))}
                </div>
              </SortableContext>
            </>
          )}
        </DndContext>
      )}

      {/* New Project Dialog */}
      {showNewDialog && (
        <ModalOverlay className="dialog-overlay" onClick={() => setShowNewDialog(false)}>
          <div className="dialog-box" onClick={(e) => e.stopPropagation()}>
            <div className="dialog-header">{t('list.newDialog.title')}</div>
            <div className="dialog-body">
              <div className="dialog-row">
                <label htmlFor="new-project-name">{t('list.newDialog.name')}</label>
                <input
                  id="new-project-name"
                  type="text"
                  placeholder={t('list.newDialog.namePlaceholder')}
                  value={newProjectName}
                  onChange={(e) => setNewProjectName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleCreateProject();
                    if (e.key === 'Escape') setShowNewDialog(false);
                  }}
                  autoFocus
                />
              </div>
              {canUseFolders && source === 'local' && (
                <>
                  <div className="dialog-row" style={{ marginTop: 14 }}>
                    <label>{t('list.newDialog.saveIn')}</label>
                    <Select
                      className="dialog-input"
                      value={newLocation}
                      onChange={(e) => {
                        const next = e.target.value as 'library' | 'folder';
                        setNewLocation(next);
                        if (next === 'folder' && !defaultProjectFolder && !newFolderPicked) void chooseNewProjectFolder();
                      }}
                    >
                      <option value="library">{t('list.newDialog.library')}</option>
                      <option value="folder">{t('list.newDialog.folder')}</option>
                    </Select>
                  </div>
                  {newLocation === 'folder' && (
                    <>
                      <div className="dialog-row" style={{ marginTop: 14 }}>
                        <label>{t('list.newDialog.folderLabel')}</label>
                        <div style={{ display: 'flex', gap: 6, flex: 1, minWidth: 0 }}>
                          <input
                            type="text"
                            readOnly
                            // Show the end of a long path: the project's own
                            // folder is the part worth seeing.
                            ref={(el) => { if (el) el.scrollLeft = el.scrollWidth; }}
                            value={newProjectFolderPath() ?? ''}
                            placeholder={defaultProjectFolder ? t('list.newDialog.typeName') : t('list.newDialog.chooseFolder')}
                            title={newProjectFolderPath() ?? ''}
                            style={{ flex: 1, minWidth: 0 }}
                          />
                          <button type="button" onClick={() => void chooseNewProjectFolder()}>{t('list.newDialog.change')}</button>
                        </div>
                      </div>
                      <div className="dialog-row" style={{ marginTop: 14 }}>
                        <label>{t('list.newDialog.saveScriptsAs')}</label>
                        <Select
                          className="dialog-input"
                          value={newFileFormat}
                          onChange={(e) => setNewFileFormat(e.target.value)}
                        >
                          {LINKED_FILE_FORMATS.map((f) => (
                            <option key={f} value={f}>{f === 'odraft' ? t('list.newDialog.formatOdraft') : LINKED_FORMAT_LABELS[f]}</option>
                          ))}
                        </Select>
                      </div>
                      <p style={{ margin: '4px 0 0', fontSize: 12, color: 'var(--fd-text-muted)' }}>
                        {t('list.newDialog.folderHint')}
                      </p>
                    </>
                  )}
                </>
              )}
            </div>
            <div className="dialog-actions">
              <button onClick={() => setShowNewDialog(false)}>{t('common:cancel')}</button>
              <button
                className="dialog-primary"
                onClick={handleCreateProject}
                disabled={creating || !newProjectName.trim() || (source === 'local' && newLocation === 'folder' && !newProjectFolderPath())}
              >
                {creating ? t('list.newDialog.creating') : t('common:create')}
              </button>
            </div>
          </div>
        </ModalOverlay>
      )}

      {/* Delete Confirmation Dialog */}
      {pendingDeleteId && (
        <ModalOverlay className="dialog-overlay" onClick={() => setPendingDeleteId(null)}>
          <div className="dialog-box" onClick={(e) => e.stopPropagation()}>
            <div className="dialog-header">{t('list.deleteDialog.title')}</div>
            <div className="dialog-body">
              <p>
                {t('list.deleteDialog.confirm')}
              </p>
              {source === 'cloud' && <p>{t('toolbar:status.save.cloudDeleteCopies')}</p>}
              {(() => {
                const p = projects.find((x) => x.id === pendingDeleteId);
                const folder = p ? folderOf(p) : null;
                return folder ? (
                  <p style={{ fontSize: 13 }}>
                    <Trans
                      ns="projects"
                      i18nKey="list.deleteDialog.filesStay"
                      values={{ folder }}
                      components={{ strong: <strong style={{ wordBreak: 'break-all' }} /> }}
                    />
                  </p>
                ) : null;
              })()}
            </div>
            <div className="dialog-actions">
              <button onClick={() => setPendingDeleteId(null)}>{t('common:cancel')}</button>
              <button
                className="dialog-primary"
                style={{ background: '#c0392b' }}
                onClick={confirmDelete}
              >
                {t('common:delete')}
              </button>
            </div>
          </div>
        </ModalOverlay>
      )}
    </div>
    </ProjectScreen>
  );
};

export default ProjectList;
