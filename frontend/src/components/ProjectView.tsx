import { restoreSceneNumbering } from '../utils/sceneNumbering';
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { normalizePluginData } from '../utils/pluginData';
import { usePluginDataStore } from '../stores/pluginDataStore';
import { ModalOverlay } from './ModalOverlay';
import type { JSONContent } from '@tiptap/react';
import { spellChecker } from '../editor/spellchecker';
import { withoutSuggestionsJSON } from '../editor/suggestions';
import { templateForSavedContent } from '../stores/formattingTemplateStore';
import { INDUSTRY_STANDARD_TEMPLATE } from '../stores/industryStandardTemplate';
import { withPrintedTargets } from '../utils/branches';
import { targetStyleOf } from '../utils/branchTargetStyle';
import { DEFAULT_SCRIPT_PROFILE } from '../utils/scriptProfile';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import { Trans, useTranslation } from 'react-i18next';
import { compareText, formatDate as formatDateLocale, formatNumber } from '../i18n/format';
import { t as translate } from '../i18n';
import { FaFolder, FaExclamationTriangle, FaUserFriends, FaExchangeAlt, FaChartBar, FaFileArchive, FaFileExport, FaInfoCircle, FaLink, FaHdd, FaFileAlt, FaFileImport, FaThList, FaThLarge, FaBook, FaBookOpen, FaSearch } from 'react-icons/fa';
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
  verticalListSortingStrategy,
  rectSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { ApiError, api } from '../services/api';
import { cloudApi } from '../services/cloudApi';
import { offlineCloud } from '../services/offlineCloud';
import { projectApi } from '../services/projectApi';
import { forgetLastSessionFor } from '../services/lastSession';
import { supportsDeviceSync } from '../services/deviceProjectSync';
import { DeviceProjectSyncControl } from './DeviceProjectSyncControl';
import { SyncItemPill } from './SyncIssues';
import { useProjectSyncItems } from '../hooks/useSyncIssues';
import { needsDecision } from '../services/syncAttempts';
import { useGoBackTo } from '../hooks/useGoBack';
import type { ProjectInfo, ScriptMeta, VersionInfo } from '../services/api';
import { projectImportExtensions } from '../utils/importScreenplay';
import { pickImportFiles, type PickedImportFile } from '../utils/fileOps';
import BatchImportDialog from './BatchImportDialog';
import BatchExportDialog from './BatchExportDialog';
import type { ExportPreset } from '../utils/exportPresets';
import { importBatchItem, singleImport } from '../utils/batchImport';
import { isImportCancelled } from '../utils/pdfImportReview';
import { downloadFountain } from '../utils/fountainExporter';
import { exportSavedScript, uniqueFileNames, SAVED_EXPORT_EXTENSIONS, type SavedExportFormat } from '../utils/savedScriptExport';
import { ArchiveExportDialog } from './ProjectArchiveDialog';
import { DEFAULT_TAG_CATEGORIES, useEditorStore } from '../stores/editorStore';
import { useProjectStore } from '../stores/projectStore';
import { useSettingsStore } from '../stores/settingsStore';
import AssetManager from './AssetManager';
import ProjectPropertiesDialog from './ProjectPropertiesDialog';
import IdeaInbox from './IdeaInbox';
import RoomNotes from './RoomNotes';
import SeasonBoard from './SeasonBoard';
import { ensureTemplatesLoaded, useFormattingTemplateStore, usesSeriesFormat } from '../stores/formattingTemplateStore';
import { useSeasonStore } from '../stores/seasonStore';
import { readSeason } from '../utils/seasonBoard';
import SubmissionTracker from './SubmissionTracker';
import { deadlineDue, followUpDue } from '../utils/submissionTracker';
import { useRoomNotesStore } from '../stores/roomNotesStore';
import SeriesReportsDialog from './SeriesReportsDialog';
import WritersGuideDialog from './WritersGuideDialog';
import { episodeScripts } from '../utils/seriesReports';
import ProjectFindDialog from './ProjectFindDialog';
import { useProjectFindStore } from '../stores/projectFindStore';
import SeriesBibleDialog from './SeriesBibleDialog';
import { useSeriesBibleStore } from '../stores/seriesBibleStore';
import { renameBibleCharacter } from '../utils/storyBible';
import ProjectRenameDialog from './ProjectRenameDialog';
import { scriptOpenAnywhere } from '../services/openDocuments';
import ProjectStorageDialog from './ProjectStorageDialog';
import DeleteEmptyProjectDialog from './DeleteEmptyProjectDialog';
import { isDesktopTauri, isWeb } from '../services/platform';
import { useLinkedFileStore, type LinkedFileState } from '../stores/linkedFileStore';
import Select from './Select';
import { useMenuInView } from '../hooks/useMenuInView';
import PageMenuButton, { type PageMenuItem } from './PageMenuButton';
import { ColorSwatchRow, DragGrip, PinnedMark } from './ItemMenuParts';
import { showToast } from './Toast';
import ProjectScreen from './ProjectScreen';
import type { MenuItem, MenuSection } from './MenuBar';
import { errorText, openLiveScript, opensLive } from '../services/liveScripts';
import { readRevisionState } from '../utils/revisionState';

/** Drops separators at either end of a menu and any two in a row. */
function tidySeparators(items: MenuItem[]): MenuItem[] {
  const out: MenuItem[] = [];
  for (const item of items) {
    if (item.separator && (out.length === 0 || out[out.length - 1].separator)) continue;
    out.push(item);
  }
  while (out.length > 0 && out[out.length - 1].separator) out.pop();
  return out;
}

/** What can be done with a script's file on disk from its menu (issue #135). */
type FileAction = 'reveal' | 'link' | 'unlink';

function fileNameOf(path: string): string {
  return path.split(/[/\\]/).pop() || path;
}


/** The file a script is saved to, shown beside its other details. */
const FileBadge: React.FC<{ path: string; state?: LinkedFileState }> = ({ path, state }) => {
  const { t } = useTranslation('projects');
  let problem: string | undefined;
  switch (state) {
    case 'pending': problem = t('view.file.pending'); break;
    case 'missing': problem = t('view.file.missing'); break;
    case 'conflict': problem = t('view.file.conflict'); break;
    default: problem = undefined;
  }
  return (
    <span className="source-badge source-badge--local source-badge--path" title={problem ? `${path}\n${problem}` : t('view.savedTo', { path })}>
      {problem ? <FaExclamationTriangle /> : <FaFolder />}
      {fileNameOf(path)}
    </span>
  );
};

/** The file-related entries of a script's actions menu. */
const FileMenuItems: React.FC<{
  scriptId: string;
  filePath?: string;
  onFileAction: (id: string, action: FileAction) => void;
  close: () => void;
}> = ({ scriptId, filePath, onFileAction, close }) => {
  const { t } = useTranslation('projects');
  return (
  <>
    <div className="dropdown-separator" />
    {filePath ? (
      <>
        <button type="button" className="dropdown-item" role="menuitem" onClick={() => { onFileAction(scriptId, 'reveal'); close(); }}>{t('view.file.show')}</button>
        <button type="button" className="dropdown-item" role="menuitem" onClick={() => { onFileAction(scriptId, 'unlink'); close(); }}>{t('view.file.stopSaving')}</button>
      </>
    ) : (
      <button type="button" className="dropdown-item" role="menuitem" onClick={() => { onFileAction(scriptId, 'link'); close(); }}>{t('view.file.saveToFile')}</button>
    )}
  </>
  );
};

/**
 * A script's ⋮ menu, the same in list and card view. Pin and colour live here
 * rather than as buttons on every row; the four exports open in place under
 * one Export entry.
 */
const ScriptActionsMenu: React.FC<{
  script: ScriptMeta;
  readOnly: boolean;
  className: string;
  filePath?: string;
  onFileAction?: (id: string, action: FileAction) => void;
  onStartRename: () => void;
  onDuplicate: (id: string) => void;
  onPin: (id: string, pinned: boolean) => void;
  onColor?: (id: string, color: string) => void;
  onExport: (id: string, format: string) => void;
  onDelete: (id: string) => void;
  close: () => void;
}> = ({ script, readOnly, className, filePath, onFileAction, onStartRename, onDuplicate, onPin, onColor, onExport, onDelete, close }) => {
  const { t } = useTranslation(['projects', 'common']);
  const [exportOpen, setExportOpen] = useState(false);
  const exportAs = (format: string) => { onExport(script.id, format); close(); };
  const menuRef = useMenuInView<HTMLDivElement>(exportOpen);
  return (
    <div ref={menuRef} className={className} role="menu" onClick={(e) => e.stopPropagation()}>
      {!readOnly && (
        <>
          <button type="button" className="dropdown-item" role="menuitem" onClick={() => { onStartRename(); close(); }}>{t('common:rename')}</button>
          <button type="button" className="dropdown-item" role="menuitem" onClick={() => { onDuplicate(script.id); close(); }}>{t('view.duplicate')}</button>
          <button type="button" className="dropdown-item" role="menuitem" onClick={() => { onPin(script.id, !script.pinned); close(); }}>
            {script.pinned ? t('list.unpin') : t('list.pin')}
          </button>
          {onColor && <ColorSwatchRow value={script.color} onPick={(c) => { onColor(script.id, c); close(); }} />}
          <div className="dropdown-separator" />
        </>
      )}
      <button
        type="button"
        className={`dropdown-item dropdown-item-group${exportOpen ? ' expanded' : ''}`}
        role="menuitem"
        aria-haspopup="menu"
        aria-expanded={exportOpen}
        onClick={() => setExportOpen((v) => !v)}
      >
        <span>{t('view.exportMenu')}</span>
        <span className="page-menu-arrow" aria-hidden="true">{exportOpen ? '\u25BE' : '\u25B8'}</span>
      </button>
      {exportOpen && (
        <div className="dropdown-subgroup" role="group">
          {/* i18n-ignore-start: file format names read the same in every language */}
          <button type="button" className="dropdown-item" role="menuitem" onClick={() => exportAs('fdx')}>FDX</button>
          <button type="button" className="dropdown-item" role="menuitem" onClick={() => exportAs('fountain')}>Fountain</button>
          <button type="button" className="dropdown-item" role="menuitem" onClick={() => exportAs('pdf')}>PDF</button>
          <button type="button" className="dropdown-item" role="menuitem" onClick={() => exportAs('odraft')}>.odraft</button>
          {/* i18n-ignore-end */}
        </div>
      )}
      {onFileAction && (
        <FileMenuItems scriptId={script.id} filePath={filePath} onFileAction={onFileAction} close={close} />
      )}
      {!readOnly && (
        <>
          <div className="dropdown-separator" />
          <button type="button" className="dropdown-item dropdown-item-danger" role="menuitem" onClick={() => { onDelete(script.id); close(); }}>{t('common:delete')}</button>
        </>
      )}
    </div>
  );
};

type TabKey = 'scripts' | 'season' | 'assets' | 'versions' | 'ideas' | 'room' | 'submissions';
type ScriptSortKey = 'custom' | 'title' | 'created' | 'updated' | 'color' | 'size' | 'pages';

// ── Sortable script row ──────────────────────────────────────────────────

interface SortableScriptRowProps {
  script: ScriptMeta;
  projectId: string;
  source: 'local' | 'cloud';
  sortKey: ScriptSortKey;
  onNavigate: (id: string) => void;
  onPin: (id: string, pinned: boolean) => void;
  onColor: (id: string, color: string) => void;
  onDelete: (id: string) => void;
  onRename: (id: string, title: string) => void;
  onDuplicate: (id: string) => void;
  onExport: (id: string, format: string) => void;
  formatDate: (iso: string) => string;
  formatSize: (bytes: number) => string;
  /** The file on disk this script is saved to, if any (issue #135). */
  filePath?: string;
  fileState?: LinkedFileState;
  /** Present where scripts can be saved to files (desktop, local project). */
  onFileAction?: (id: string, action: FileAction) => void;
  /** In a project someone shared with you: only open and export. */
  readOnly?: boolean;
}

const SortableScriptRow: React.FC<SortableScriptRowProps> = ({
  script,
  projectId,
  source,
  sortKey,
  onNavigate,
  onPin,
  onColor,
  onDelete,
  onRename,
  onDuplicate,
  onExport,
  formatDate,
  formatSize,
  filePath,
  fileState,
  onFileAction,
  readOnly = false,
}) => {
  const { t } = useTranslation(['projects', 'common']);
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: script.id, disabled: sortKey !== 'custom' || readOnly });

  const [showActions, setShowActions] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editTitle, setEditTitle] = useState(script.title);
  const rowRef = useRef<HTMLDivElement>(null);

  // Close dropdown on outside click
  useEffect(() => {
    if (!showActions) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (rowRef.current && !rowRef.current.contains(e.target as Node)) {
        setShowActions(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [showActions]);

  const handleRenameSubmit = () => {
    const trimmed = editTitle.trim();
    if (trimmed && trimmed !== script.title) {
      onRename(script.id, trimmed);
    } else {
      setEditTitle(script.title);
    }
    setEditing(false);
  };

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
    zIndex: isDragging ? 100 : undefined,
  };

  // One line of details: pages, when it changed, and anything that needs the
  // writer (a sync problem, the file it is saved to). Created, size and where
  // it is stored are in the line's tooltip.
  const detailsTitle = [
    t('list.created', { date: formatDate(script.created_at) }),
    t('list.modified', { date: formatDate(script.updated_at) }),
    formatSize(script.size_bytes),
    source === 'cloud' ? t('list.storedCloud') : t('list.storedLocal'),
  ].join('\n');

  return (
    <div
      ref={(node) => { setNodeRef(node); (rowRef as React.MutableRefObject<HTMLDivElement | null>).current = node; }}
      style={style}
      className={`project-script-item${script.pinned ? ' pinned' : ''}`}
    >
      {/* Color indicator */}
      {script.color && (
        <div
          className="script-color-indicator"
          style={{ backgroundColor: script.color }}
        />
      )}

      {/* Drag handle: only where dragging does something */}
      {sortKey === 'custom' && !readOnly && (
        <DragGrip dragProps={{ ...attributes, ...listeners }} />
      )}

      <div className="project-script-info" onClick={() => { if (showActions) { setShowActions(false); return; } if (!editing) onNavigate(script.id); }}>
        {editing ? (
          <input
            className="inline-rename-input"
            value={editTitle}
            onChange={(e) => setEditTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleRenameSubmit();
              if (e.key === 'Escape') { setEditTitle(script.title); setEditing(false); }
            }}
            onBlur={handleRenameSubmit}
            onClick={(e) => e.stopPropagation()}
            autoFocus
          />
        ) : (
          <div
            className="project-script-title"
            onDoubleClick={(e) => { if (readOnly) return; e.stopPropagation(); setEditing(true); setEditTitle(script.title); }}
            title={t('list.doubleClickRename')}
          >
            <span className="project-script-title-text">{script.title}</span>
            {script.pinned && <PinnedMark />}
          </div>
        )}
        <div className="project-script-meta" title={detailsTitle}>
          {script.page_count > 0 && (
            <>
              <span>{t('view.pagesShort', { count: script.page_count })}</span>
              <span className="project-card-dot">&middot;</span>
            </>
          )}
          <span>{t('list.modified', { date: formatDate(script.updated_at) })}</span>
          <SyncItemPill projectId={projectId} items={[`script:${script.id}`, `title:${script.id}`]} />
          {filePath && (
            <>
              <span className="project-card-dot">&middot;</span>
              <FileBadge path={filePath} state={fileState} />
            </>
          )}
        </div>
      </div>

      {/* Everything else is in the ⋮ menu */}
      <div className="script-item-actions">
        <button
          type="button"
          className={`card-action-btn more-btn${showActions ? ' active' : ''}`}
          onClick={() => setShowActions(!showActions)}
          title={t('list.moreActions')}
          aria-label={t('list.moreActions')}
          aria-haspopup="menu"
          aria-expanded={showActions}
        >
          &#x22EE;
        </button>
      </div>

      {showActions && (
        <ScriptActionsMenu
          script={script}
          readOnly={readOnly}
          className="script-actions-dropdown"
          filePath={filePath}
          onFileAction={onFileAction}
          onStartRename={() => { setEditing(true); setEditTitle(script.title); }}
          onDuplicate={onDuplicate}
          onPin={onPin}
          onColor={onColor}
          onExport={onExport}
          onDelete={onDelete}
          close={() => setShowActions(false)}
        />
      )}
    </div>
  );
};

// ── Script card (card view) ──────────────────────────────────────────────

interface ScriptCardProps {
  script: ScriptMeta;
  source: 'local' | 'cloud';
  sortKey: ScriptSortKey;
  onNavigate: (id: string) => void;
  onPin: (id: string, pinned: boolean) => void;
  onColor: (id: string, color: string) => void;
  onRename: (id: string, title: string) => void;
  onDuplicate: (id: string) => void;
  onExport: (id: string, format: string) => void;
  onDelete: (id: string) => void;
  formatDate: (iso: string) => string;
  filePath?: string;
  fileState?: LinkedFileState;
  onFileAction?: (id: string, action: FileAction) => void;
  /** In a project someone shared with you: only open and export. */
  readOnly?: boolean;
}

const ScriptCard: React.FC<ScriptCardProps> = ({
  script,
  source,
  sortKey,
  onNavigate,
  onPin,
  onColor,
  onRename,
  onDuplicate,
  onExport,
  onDelete,
  formatDate,
  filePath,
  fileState,
  onFileAction,
  readOnly = false,
}) => {
  const { t } = useTranslation(['projects', 'common']);
  const { projectId: routeProject } = useParams<{ projectId: string }>();
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: script.id, disabled: sortKey !== 'custom' || readOnly });

  const [showActions, setShowActions] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editTitle, setEditTitle] = useState(script.title);
  const cardRef = useRef<HTMLDivElement>(null);

  // Close dropdown on outside click
  useEffect(() => {
    if (!showActions) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (cardRef.current && !cardRef.current.contains(e.target as Node)) {
        setShowActions(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [showActions]);

  const handleRenameSubmit = () => {
    const trimmed = editTitle.trim();
    if (trimmed && trimmed !== script.title) {
      onRename(script.id, trimmed);
    } else {
      setEditTitle(script.title);
    }
    setEditing(false);
  };

  const handleCardClick = () => {
    // Don't navigate if menu is open, editing, or dragging
    if (showActions) { setShowActions(false); return; }
    if (editing) return;
    onNavigate(script.id);
  };

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
    zIndex: isDragging ? 100 : undefined,
  };

  return (
    <div
      ref={(node) => { setNodeRef(node); (cardRef as React.MutableRefObject<HTMLDivElement | null>).current = node; }}
      style={style}
      className={`script-card${script.pinned ? ' pinned' : ''}`}
      onClick={handleCardClick}
    >
      {script.color && (
        <div className="script-card-color-stripe" style={{ backgroundColor: script.color }} />
      )}
      <div className="script-card-header">
        {/* Drag handle — only in custom sort */}
        {sortKey === 'custom' && !readOnly && (
          <DragGrip dragProps={{ ...attributes, ...listeners }} />
        )}
        {editing ? (
          <input
            className="inline-rename-input"
            value={editTitle}
            onChange={(e) => setEditTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleRenameSubmit();
              if (e.key === 'Escape') { setEditTitle(script.title); setEditing(false); }
            }}
            onBlur={handleRenameSubmit}
            onClick={(e) => e.stopPropagation()}
            autoFocus
          />
        ) : (
          <div
            className="script-card-title"
            onDoubleClick={(e) => { if (readOnly) return; e.stopPropagation(); setEditing(true); setEditTitle(script.title); }}
            title={t('list.doubleClickRename')}
          >
            <span className="script-card-title-text">{script.title}</span>
            {script.pinned && <PinnedMark />}
          </div>
        )}
        <div className="script-card-actions">
          <button
            type="button"
            className={`card-action-btn more-btn${showActions ? ' active' : ''}`}
            onClick={(e) => { e.stopPropagation(); setShowActions(!showActions); }}
            title={t('list.moreActions')}
            aria-label={t('list.moreActions')}
            aria-haspopup="menu"
            aria-expanded={showActions}
          >
            &#x22EE;
          </button>
        </div>
      </div>
      <div className="script-card-preview">
        {script.preview || t('view.emptyScreenplay')}
      </div>
      <div
        className="script-card-meta"
        title={[
          t('list.created', { date: formatDate(script.created_at) }),
          t('list.modified', { date: formatDate(script.updated_at) }),
          source === 'cloud' ? t('list.storedCloud') : t('list.storedLocal'),
        ].join('\n')}
      >
        {routeProject && <SyncItemPill projectId={routeProject} items={[`script:${script.id}`, `title:${script.id}`]} />}
        {script.page_count > 0 && <span>{t('view.pagesShort', { count: script.page_count })}</span>}
        <span>{formatDate(script.updated_at)}</span>
        {filePath && <FileBadge path={filePath} state={fileState} />}
      </div>

      {/* Actions dropdown */}
      {showActions && (
        <ScriptActionsMenu
          script={script}
          readOnly={readOnly}
          className="script-actions-dropdown script-card-dropdown"
          filePath={filePath}
          onFileAction={onFileAction}
          onStartRename={() => { setEditing(true); setEditTitle(script.title); }}
          onDuplicate={onDuplicate}
          onPin={onPin}
          onColor={onColor}
          onExport={onExport}
          onDelete={onDelete}
          close={() => setShowActions(false)}
        />
      )}
    </div>
  );
};

// ── Main component ───────────────────────────────────────────────────────

const ProjectView: React.FC = () => {
  const { t } = useTranslation(['projects', 'common']);
  const { projectId } = useParams<{ projectId: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  // Leaving this screen must not push a second copy of the projects list on
  // top of it — that is what trapped the two screens in a loop (issue #66).
  const backToProjects = useGoBackTo('/projects');
  // Project's storage source — drives both the routing dispatchers (already
  // handled by projectApi) and the visual badges on individual scripts.
  const isCloud = useProjectStore((s) => projectId ? Boolean(s.cloudProjects[projectId]) : false);
  // Assets waiting for the writer's decision, counted on the Assets tab.
  const assetDecisions = useProjectSyncItems(projectId)
    .filter((record) => (record.kind === 'upload' || record.kind === 'download') && needsDecision(record)).length;
  // The web app keeps every project on the server, so it is Cloud there even
  // before this browser has a marker for it (opened by link, or restored by
  // support after being deleted). Display only: routing still follows isCloud.
  const projectSource: 'local' | 'cloud' = isCloud || isWeb() ? 'cloud' : 'local';
  // All script-level reads/writes (rename, pin, color, delete, duplicate)
  // need to go to the same backend that owns the project. Without this,
  // renaming or deleting a script inside a cloud project would hit local
  // SQLite, find nothing, and silently no-op (or 404).
  const client = isCloud ? cloudApi : api;
  const [project, setProject] = useState<ProjectInfo | null>(null);
  const [scripts, setScripts] = useState<ScriptMeta[]>([]);
  const [versions, setVersions] = useState<VersionInfo[]>([]);
  const [versionsRefused, setVersionsRefused] = useState(false);
  const [activeTab, setActiveTab] = useState<TabKey>('scripts');
  // Project Properties edits the same submission log; the tab reads it again when it does.
  const [propertiesSaves, setPropertiesSaves] = useState(0);
  const followUpWeeks = useSettingsStore((s) => s.followUpWeeks);
  const followUpsDue = (project?.properties.submissions ?? [])
    .filter((entry) => followUpDue(entry, new Date(), followUpWeeks) !== null).length;
  const deadlinesDue = (project?.properties.submissions ?? []).filter((entry) => deadlineDue(entry, new Date())).length;
  const submissionsDue = [
    ...(deadlinesDue > 0 ? [t('tracker.deadlines.due', { count: deadlinesDue })] : []),
    ...(followUpsDue > 0 ? [t('tracker.followUp.tabDue', { count: followUpsDue })] : []),
  ].join(' · ');
  const [loading, setLoading] = useState(true);

  const [showProperties, setShowProperties] = useState(false);
  const [showStorage, setShowStorage] = useState(false);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [deleteFileToo, setDeleteFileToo] = useState(false);
  // Set once the project's last script is gone: offer to delete the project.
  // `deletedTitle` is that script, for the dialog's first line.
  const [emptyPrompt, setEmptyPrompt] = useState<{ deletedTitle: string | null } | null>(null);
  // File › Delete Script… lands here with the deleted script's title; checked
  // once the list has loaded, in case that was the project's last script.
  const arrivedAfterDeleteRef = useRef<string | null>(
    (location.state as { deletedScript?: string } | null)?.deletedScript ?? null,
  );
  // Scripts saved to files on disk (issue #135): script id → file path.
  // Desktop and local projects only; a cloud project has no files here.
  const canLinkFiles = isDesktopTauri() && !isCloud;
  const [fileLinks, setFileLinks] = useState<Record<string, string>>({});
  const fileStates = useLinkedFileStore((s) => s.byScript);
  // A project someone shared with you: the owner's settings stay theirs, and
  // its scripts open in their live session (services/liveScripts).
  const sharedInfo = project?.shared;
  const sharedProject = !!sharedInfo;
  const canCreateScripts = !sharedInfo || sharedInfo.can_create_scripts;
  const projectFolder = typeof project?.properties?.folder_path === 'string' && project.properties.folder_path.trim()
    ? project.properties.folder_path
    : null;
  const [editingProjectName, setEditingProjectName] = useState(false);
  const [editProjectName, setEditProjectName] = useState('');
  const [scriptSortKey, setScriptSortKey] = useState<ScriptSortKey>(() => {
    return (localStorage.getItem('opendraft:scriptSort') as ScriptSortKey) || 'custom';
  });
  const [viewMode, setViewMode] = useState<'list' | 'card'>(() => {
    return (localStorage.getItem('opendraft:scriptViewMode') as 'list' | 'card') || 'list';
  });

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
  );

  const fetchProject = useCallback(async () => {
    if (!projectId) return;
    try {
      const p = await projectApi.getProject(projectId);
      setProject(p);
    } catch {
      // The project is gone. replace, or Back returns to this route, it fails
      // to load again, and pushes another entry — a loop with no exit.
      navigate('/', { replace: true });
    }
  }, [projectId, navigate]);

  /** Reload the list. Returns it, or null when it could not be read, so a
   *  caller never mistakes a failed read for an empty project. */
  const fetchScripts = useCallback(async (): Promise<ScriptMeta[] | null> => {
    if (!projectId) return null;
    try {
      const s = await projectApi.listScripts(projectId);
      setScripts(s);
      return s;
    } catch (err) {
      console.warn('[project] could not list scripts', err);
      return null;
    }
  }, [projectId]);

  const refreshSyncedScripts = useCallback(() => { void fetchScripts(); }, [fetchScripts]);

  const fetchFileLinks = useCallback(async () => {
    if (!projectId || !canLinkFiles) { setFileLinks({}); return; }
    try {
      const lf = await import('../services/linkedFiles');
      const links = await lf.listProjectLinks(projectId);
      setFileLinks(Object.fromEntries(links.map((l) => [l.scriptId, l.path])));
    } catch (err) {
      console.warn('[project] could not read linked files', err);
    }
  }, [projectId, canLinkFiles]);

  const fetchVersions = useCallback(async () => {
    if (!projectId) return;
    try {
      const v = await api.getVersions(projectId);
      setVersions(Array.isArray(v) ? v : []);
      setVersionsRefused(false);
    } catch (err) {
      // Someone who shares only some of a project's scripts with you keeps
      // its history to themselves; anything else stays quiet as before.
      setVersionsRefused(err instanceof ApiError && err.status === 403);
    }
  }, [projectId]);

  useEffect(() => {
    setLoading(true);
    Promise.all([fetchProject(), fetchScripts(), fetchVersions(), fetchFileLinks()])
      .then(([, list]) => {
        const deleted = arrivedAfterDeleteRef.current;
        if (!deleted) return;
        arrivedAfterDeleteRef.current = null;
        if (list && list.length === 0) setEmptyPrompt({ deletedTitle: deleted });
        else showToast(translate('projects:view.scriptDeleted', { title: deleted }), 'success');
      })
      .finally(() => setLoading(false));
  }, [fetchProject, fetchScripts, fetchVersions, fetchFileLinks]);

  // The deleted script's title rode in on the navigation. Drop it, so Back or
  // a reload never announces the same delete twice.
  useEffect(() => {
    const st = location.state as { deletedScript?: string; from?: string } | null;
    if (!st?.deletedScript) return;
    const { deletedScript: _done, ...rest } = st;
    void _done;
    navigate(location.pathname, { replace: true, state: rest });
  }, [location.state, location.pathname, navigate]);

  // A project kept in a folder picks up files added to the folder since it
  // was last opened — copied in from another machine, exported from another
  // app. Once per visit, in the background; the list fills in when it is done.
  const scannedForRef = useRef<string | null>(null);
  useEffect(() => {
    if (!projectId || !canLinkFiles || !projectFolder || scannedForRef.current === projectId) return;
    scannedForRef.current = projectId;
    void (async () => {
      try {
        const lf = await import('../services/linkedFiles');
        const scan = await lf.scanProjectFolder(projectId);
        if (scan.added > 0) {
          showToast(translate('projects:view.folderFilesAdded', { count: scan.added }), 'info');
          await fetchScripts();
        }
        if (scan.failed.length > 0) {
          showToast(translate('projects:view.folderReadFailed', { files: scan.failed.join(', ') }), 'error');
        }
        await fetchFileLinks();
      } catch (err) {
        console.warn('[project] folder scan failed', err);
        showToast(translate('projects:view.folderScanFailed', { error: err instanceof Error ? err.message : String(err) }), 'error');
      }
    })();
  }, [projectId, canLinkFiles, projectFolder, fetchScripts, fetchFileLinks]);

  /** Show, link or unlink a script's file on disk. */
  const handleFileAction = useCallback(async (scriptId: string, action: FileAction) => {
    if (!projectId) return;
    try {
      const lf = await import('../services/linkedFiles');
      if (action === 'reveal') {
        const path = fileLinks[scriptId];
        if (path) await lf.revealPath(path);
        return;
      }
      if (action === 'unlink') {
        await lf.unlinkScript(scriptId);
        await fetchFileLinks();
        showToast(translate('projects:view.file.unlinked'), 'success');
        return;
      }
      const script = scripts.find((s) => s.id === scriptId);
      const { save } = await import('@tauri-apps/plugin-dialog');
      const { linkedFileName } = await import('../utils/linkedFileFormat');
      const format = lf.projectFileFormat(project);
      let dir = projectFolder;
      if (!dir) {
        const { documentDir } = await import('@tauri-apps/api/path');
        dir = await documentDir();
      }
      const picked = await save({
        title: translate('projects:view.file.dialogTitle'),
        defaultPath: lf.joinPath(dir, linkedFileName(script?.title || 'Untitled' /* i18n-ignore: becomes the file name */, format)),
        filters: [
          { name: 'OpenDraft', extensions: ['odraft'] },
          { name: 'Fountain', extensions: ['fountain'] },
          { name: 'Final Draft', extensions: ['fdx'] },
        ],
      });
      if (!picked) return;
      const taken = await lf.findLinkByPath(picked);
      if (taken && taken.scriptId !== scriptId) {
        showToast(translate('projects:view.file.taken', { file: lf.basenameOf(picked) }), 'error');
        return;
      }
      const outcome = await lf.linkScriptToFile(projectId, scriptId, picked);
      await fetchFileLinks();
      showToast(
        outcome === 'written'
          ? translate('projects:view.file.linked', { file: lf.basenameOf(picked) })
          : translate('projects:view.file.linkedPending', { file: lf.basenameOf(picked) }),
        outcome === 'written' ? 'success' : 'error',
      );
    } catch (err) {
      console.error('[project] file action failed', err);
      showToast(translate('projects:view.file.failed', { error: err instanceof Error ? err.message : String(err) }), 'error');
    }
  }, [projectId, project, projectFolder, scripts, fileLinks, fetchFileLinks]);

  useEffect(() => {
    localStorage.setItem('opendraft:scriptSort', scriptSortKey);
  }, [scriptSortKey]);

  useEffect(() => {
    localStorage.setItem('opendraft:scriptViewMode', viewMode);
    // Re-fetch with previews when switching to card view
    if (viewMode === 'card' && projectId) {
      projectApi.listScripts(projectId, true).then(setScripts).catch(() => {});
    }
  }, [viewMode, projectId]);

  // ── Sorting ──

  const { pinnedScripts, unpinnedScripts } = React.useMemo(() => {
    const list = [...scripts];
    const compareFn = (a: ScriptMeta, b: ScriptMeta): number => {
      switch (scriptSortKey) {
        case 'title':
          return compareText(a.title, b.title);
        case 'created':
          return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
        case 'updated':
          return new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime();
        case 'color':
          return (a.color || 'zzz').localeCompare(b.color || 'zzz');
        case 'size':
          return b.size_bytes - a.size_bytes;
        case 'pages':
          return b.page_count - a.page_count;
        case 'custom':
        default:
          return a.sort_order - b.sort_order;
      }
    };
    // Pinned items sorted by sort_order only, unpinned by user-selected sort
    const pinned = list.filter((s) => s.pinned).sort((a, b) => a.sort_order - b.sort_order);
    const unpinned = list.filter((s) => !s.pinned).sort(compareFn);
    return { pinnedScripts: pinned, unpinnedScripts: unpinned };
  }, [scripts, scriptSortKey]);

  const allSortedScripts = React.useMemo(
    () => [...pinnedScripts, ...unpinnedScripts],
    [pinnedScripts, unpinnedScripts],
  );
  const [seriesReportsOpen, setSeriesReportsOpen] = useState<'reports' | 'season' | null>(null);
  // The Season Board, as it is on its tab once that has been opened.
  const openSeason = useSeasonStore((s) => (s.projectId === projectId && s.status === 'ready' ? s.items : null));
  const seasonItems = openSeason ?? project?.properties?.season_board;
  const hasSeason = React.useMemo(() => !sharedProject && readSeason(seasonItems).episodes.length > 0, [seasonItems, sharedProject]);
  const [seriesBibleOpen, setSeriesBibleOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  // The Writers' Guide is for a series: a script in a series format, or a season planned before any script.
  const templates = useFormattingTemplateStore((s) => s.templates);
  useEffect(() => { void ensureTemplatesLoaded(); }, []);
  const offersGuide = !sharedProject && (scripts.length ? scripts.some((s) => usesSeriesFormat(s, templates)) : hasSeason && !loading);
  const seriesEpisodes = React.useMemo(() => episodeScripts(scripts), [scripts]);
  // Notes from before the first script can be sent round too.
  const roomSessions = useRoomNotesStore((s) => (s.projectId === projectId && s.ready ? s.sessions : null));
  const hasRoomNotes = !sharedProject && (roomSessions ?? project?.properties?.room_notes ?? []).length > 0;
  const readEpisode = React.useCallback((scriptId: string) => client.getScript(projectId!, scriptId), [client, projectId]);
  const [findOpen, setFindOpen] = useState(false);
  // Rename a character or location in every script (ProjectRenameDialog). Treatments have no cues or headings.
  const [renameOpen, setRenameOpen] = useState(false);
  const renameScripts = React.useMemo(() => allSortedScripts.filter((s) => s.format !== 'treatment'), [allSortedScripts]);
  const readForRename = React.useCallback((scriptId: string) => client.getScript(projectId!, scriptId), [client, projectId]);
  const isLiveScript = React.useCallback((script: ScriptMeta) => opensLive(projectId, script), [projectId]);

  // ── Handlers ──

  /** In a shared project a new screenplay is made on the server first, then
   *  opened in its live session: it is never saved from this device directly. */
  const handleCreateSharedScript = async () => {
    if (!projectId) return;
    try {
      const resp = await client.createScript(projectId, {
        title: 'Untitled Screenplay' /* i18n-ignore: stored as the document title */,
        content: { type: 'doc', content: [{ type: 'action', content: [] }] },
      });
      await fetchScripts();
      await openLiveScript(projectId, resp.meta.id, navigate);
    } catch (err) {
      showToast(translate('projects:view.sharedCreateFailed', { error: errorText(err) }), 'error');
    }
  };

  const handleCreateScript = () => {
    if (!projectId || !project) return;
    spellChecker.beginDocument();
    // Set project context but no script — Save will trigger Save As dialog
    const projStore = useProjectStore.getState();
    projStore.setCurrentProject(project);
    projStore.setCurrentScriptId(null);
    projStore.setScripts([]);
    const edStore = useEditorStore.getState();
    edStore.setDocumentTitle('Untitled Screenplay' /* i18n-ignore: stored as the document title */);
    edStore.setBeats([]);
    edStore.setBeatColumns([]);
    edStore.setPlotlines([]);
    edStore.setSavedSceneFilters([]);
    edStore.setShootingSchedule([]);
    edStore.setScheduleBaseline(null);
    edStore.setBudget(null);
    edStore.setShootLog(null);
    edStore.setMusicCueSheet(null);
    edStore.setPromptBook(null);
    edStore.setDistribution(null);
    edStore.setRights(null);
    edStore.setLineNotes(null);
    edStore.setSelfCheck([]);
    edStore.setProductionContacts([]);
    edStore.setHouseStyle(null);
    edStore.setSceneFieldSetup(null);
    edStore.setDismissedTagSuggestions([]);
    edStore.setDraftTree(null);
    edStore.setVisualBoards([]);
    edStore.setBeatArrangeMode('auto');
    edStore.setNotes([]);
    edStore.setGeneralNotes([]);
    edStore.setTags([]);
    edStore.setTagCategories([...DEFAULT_TAG_CATEGORIES]);
    edStore.setCharacterProfiles([]);
    edStore.setCharacterRelationships([]);
    restoreSceneNumbering(null);
    edStore.setScenes([]);
    edStore.resetRevisionState();
    edStore.setScriptProfile(DEFAULT_SCRIPT_PROFILE);
    usePluginDataStore.getState().setAll({});
    // Tell MenuBar (which mounts inside ScreenplayEditor on '/') to prompt
    // for a script format. The flag is consumed by MenuBar's mount effect.
    edStore.setPendingFormatPromptInProject(true);
    navigate('/');
  };

  const [treatmentNamePrompt, setTreatmentNamePrompt] = useState<string | null>(null);

  const handleCreateTreatment = () => {
    if (!projectId || !project) return;
    setTreatmentNamePrompt('');
  };

  const confirmCreateTreatment = async (rawName: string) => {
    if (!projectId || !project) return;
    const name = rawName.trim() || 'Untitled Treatment' /* i18n-ignore: stored as the treatment's title */;
    setTreatmentNamePrompt(null);
    try {
      const resp = await client.createScript(projectId, {
        title: name,
        format: 'treatment',
        content: { type: 'doc', content: [{ type: 'paragraph' }] },
      });
      await fetchScripts();
      navigate(`/project/${projectId}/treatment/${resp.meta.id}`, { state: { from: `/project/${projectId}` } });
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : translate('projects:view.treatmentFailed'),
        'error',
      );
    }
  };

  /** Navigate to the appropriate editor based on the script's format. */
  const navigateToScript = useCallback((scriptId: string) => {
    if (!projectId) return;
    const script = scripts.find((s) => s.id === scriptId);
    if (opensLive(projectId, script)) {
      if (script?.format === 'treatment') {
        showToast(translate('projects:view.sharedTreatment'), 'info');
        return;
      }
      void openLiveScript(projectId, scriptId, navigate).then((joined) => {
        if (!joined) useProjectFindStore.getState().dropLanding(scriptId);
      });
      return;
    }
    if (script?.format === 'treatment') {
      navigate(`/project/${projectId}/treatment/${scriptId}`, { state: { from: `/project/${projectId}` } });
    } else {
      navigate(`/project/${projectId}/edit/${scriptId}`, { state: { from: `/project/${projectId}` } });
    }
  }, [projectId, scripts, navigate]);

  const handleDeleteScript = (scriptId: string) => {
    setDeleteFileToo(false);
    setPendingDeleteId(scriptId);
  };

  const confirmDeleteScript = async () => {
    if (!projectId || !pendingDeleteId) return;
    try {
      // Only when asked: the file is the writer's, and by default it outlives
      // the script.
      if (deleteFileToo && fileLinks[pendingDeleteId]) {
        const lf = await import('../services/linkedFiles');
        await lf.deleteLinkedFile(pendingDeleteId);
      }
      const deletedTitle = scripts.find((s) => s.id === pendingDeleteId)?.title ?? null;
      await (isCloud ? offlineCloud : api).deleteScript(projectId, pendingDeleteId);
      if (isCloud) useProjectStore.getState().unmarkCloudScript(projectId, pendingDeleteId);
      forgetLastSessionFor(projectId, pendingDeleteId);
      const remaining = await fetchScripts();
      await fetchFileLinks();
      if (remaining && remaining.length === 0) setEmptyPrompt({ deletedTitle });
    } catch (err) {
      showToast(
        translate('projects:view.deleteFailed', { error: err instanceof Error ? err.message : String(err) }),
        'error',
      );
    }
    setPendingDeleteId(null);
  };

  /** The project's last script is gone and the writer chose to delete the
   *  project too. Throws to the dialog, which shows the message. */
  const handleDeleteEmptyProject = async () => {
    if (!projectId) return;
    await projectApi.deleteProject(projectId);
    setEmptyPrompt(null);
    // Back on the Projects list, show the tab this project was on.
    try { localStorage.setItem('opendraft:projectSource', projectSource); } catch { /* private mode */ }
    showToast(translate('projects:list.deleted'), 'success');
    backToProjects();
  };

  const handlePinScript = useCallback(
    async (id: string, pinned: boolean) => {
      if (!projectId) return;
      setScripts((prev) =>
        prev.map((s) => (s.id === id ? { ...s, pinned } : s)),
      );
      try {
        await client.saveScript(projectId, id, { pinned });
      } catch {
        setScripts((prev) =>
          prev.map((s) => (s.id === id ? { ...s, pinned: !pinned } : s)),
        );
      }
    },
    [projectId, client],
  );

  const handleColorScript = useCallback(
    async (id: string, color: string) => {
      if (!projectId) return;
      setScripts((prev) =>
        prev.map((s) => (s.id === id ? { ...s, color } : s)),
      );
      try {
        await client.saveScript(projectId, id, { color });
      } catch {
        // silently fail
      }
    },
    [projectId, client],
  );

  const handleRenameScript = useCallback(
    async (id: string, title: string) => {
      if (!projectId) return;
      const prev = scripts.find((s) => s.id === id);
      setScripts((list) =>
        list.map((s) => (s.id === id ? { ...s, title } : s)),
      );
      try {
        await client.saveScript(projectId, id, { title });
        // In a project folder the file follows the new title.
        await fetchFileLinks();
      } catch (err) {
        // Roll back on failure and surface the reason — silently swallowing
        // here is what made "rename doesn't work" so confusing in the cloud
        // case.
        if (prev) {
          setScripts((list) =>
            list.map((s) => (s.id === id ? { ...s, title: prev.title } : s)),
          );
        }
        showToast(
          translate('projects:view.renameFailed', { error: err instanceof Error ? err.message : String(err) }),
          'error',
        );
      }
    },
    [projectId, scripts, client, fetchFileLinks],
  );

  const handleDuplicateScript = useCallback(
    async (id: string) => {
      if (!projectId) return;
      try {
        if (isCloud) {
          await offlineCloud.duplicateScript(projectId, id);
        } else {
          await api.duplicateScript(projectId, id);
        }
        await fetchScripts();
        await fetchFileLinks();
        showToast(translate('projects:view.duplicated'), 'success');
      } catch (err) {
        showToast(
          translate('projects:view.duplicateFailed', { error: err instanceof Error ? err.message : String(err) }),
          'error',
        );
      }
    },
    [projectId, fetchScripts, fetchFileLinks, isCloud],
  );

  const handleExportScript = useCallback(
    async (id: string, format: string) => {
      if (!projectId) return;
      try {
        const resp = await client.getScript(projectId, id);
        const saved = resp.content as Record<string, unknown>;
        if (format === 'fountain') {
          // Pending suggestions stay out of every file but .odraft (editor/suggestions).
          const content = { ...saved, ...(withoutSuggestionsJSON(saved as JSONContent) as Record<string, unknown>) };
          const targets = targetStyleOf(templateForSavedContent(content) ?? INDUSTRY_STANDARD_TEMPLATE, content._sceneNumbersVisible === true);
          await downloadFountain(withPrintedTargets(content as JSONContent, targets), resp.meta.title || 'Untitled', { // i18n-ignore: becomes the exported file's name
            revisionSettings: readRevisionState(content).revisionSettings,
            sceneNumbersVisible: content._sceneNumbersVisible === true,
            pluginData: normalizePluginData(content._pluginData),
          });
        } else {
          const kind = format as SavedExportFormat;
          const { data, warning, notice } = await exportSavedScript(resp.meta, saved, kind);
          const [name] = uniqueFileNames([resp.meta.title], SAVED_EXPORT_EXTENSIONS[kind]);
          const { saveFile } = await import('../utils/fileOps');
          const savedFile = await saveFile(data, name, [{ name: format.toUpperCase(), extensions: [SAVED_EXPORT_EXTENSIONS[kind]] }]);
          if (warning) showToast(warning, 'error');
          if (!savedFile) return;
          if (notice) showToast(notice, 'info');
        }
        showToast(translate('projects:view.exportedAs', { format: format.toUpperCase() }), 'success');
      } catch (err) {
        showToast(
          translate('projects:view.exportFailed', { error: err instanceof Error ? err.message : String(err) }),
          'error',
        );
      }
    },
    [projectId, client],
  );

  const handleScriptDragEnd = useCallback(
    (event: DragEndEvent) => {
      if (!projectId) return;
      const { active, over } = event;
      if (!over || active.id === over.id) return;

      const oldIndex = allSortedScripts.findIndex((s) => s.id === active.id);
      const newIndex = allSortedScripts.findIndex((s) => s.id === over.id);
      if (oldIndex < 0 || newIndex < 0) return;

      const reordered = [...allSortedScripts];
      const [moved] = reordered.splice(oldIndex, 1);
      reordered.splice(newIndex, 0, moved);

      const updated = reordered.map((s, i) => ({ ...s, sort_order: i }));
      setScripts(updated);

      client
        .reorderScripts(
          projectId,
          updated.map((s) => ({ id: s.id, sort_order: s.sort_order })),
        )
        .catch(() => {});
    },
    [projectId, allSortedScripts, client],
  );

  // Several scripts in one ZIP (BatchExportDialog), or straight away with a preset. Treatments are not scripts to print.
  const [batchExport, setBatchExport] = useState<{ preset?: ExportPreset } | null>(null);
  const [showArchiveExport, setShowArchiveExport] = useState(false);
  const exportPresets = useSettingsStore((s) => s.exportPresets);
  const exportableScripts = React.useMemo(
    () => allSortedScripts.filter((s) => s.format !== 'treatment'),
    [allSortedScripts],
  );

  // A project's Import takes several files, or a folder of them (BatchImportDialog).
  const [batchImport, setBatchImport] = useState<{ files: PickedImportFile[]; links?: boolean } | null>(null);
  const handleImportScript = async () => {
    const extensions = projectImportExtensions();
    let picked: PickedImportFile[];
    try {
      picked = await pickImportFiles(extensions, false);
    } catch (err) {
      console.error('Failed to read script files:', err);
      showToast(translate('projects:view.readFileFailed'), 'error');
      return;
    }
    if (!picked.length || !projectId) return;
    const single = singleImport(picked, extensions);
    if (!single) {
      setBatchImport({ files: picked });
      return;
    }
    try {
      const { scriptId } = await importBatchItem(single, projectId, (id, data) => client.createScript(id, data), true);
      await fetchScripts();
      navigate(`/project/${projectId}/edit/${scriptId}`, { state: { from: `/project/${projectId}` } });
    } catch (err) {
      if (isImportCancelled(err)) return;
      console.error('Failed to import script:', err);
      showToast(translate('projects:view.importFailed', { error: err instanceof Error ? err.message : String(err) }), 'error');
    }
  };

  const formatSize = (bytes: number): string => {
    const oneDecimal = { minimumFractionDigits: 1, maximumFractionDigits: 1 };
    if (bytes < 1024) return t('view.size.bytes', { value: formatNumber(bytes) });
    if (bytes < 1024 * 1024) return t('view.size.kb', { value: formatNumber(bytes / 1024, oneDecimal) });
    return t('view.size.mb', { value: formatNumber(bytes / (1024 * 1024), oneDecimal) });
  };

  const formatDate = (iso: string): string => {
    try {
      return formatDateLocale(iso, {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      }) || iso;
    } catch {
      return iso;
    }
  };

  // The open project's own commands. One list, shown twice: as the Project
  // menu in the menu bar and as the Project ▾ button in the header.
  const projectMenuItems: MenuItem[] = tidySeparators([
    ...(!sharedProject ? [{
      icon: <FaInfoCircle />,
      label: translate('menu:file.projectProperties'),
      action: () => setShowProperties(true),
      disabled: !project,
    }] : []),
    ...(canLinkFiles ? [{
      icon: <FaHdd />,
      label: t('view.storageMenu'),
      title: t('view.storageTitle'),
      action: () => setShowStorage(true),
      disabled: !project,
    }] : []),
    { separator: true, label: '' },
    ...(seriesEpisodes.length > 0 ? [{
      icon: <FaSearch />,
      label: translate('menu:edit.findInEveryScript'),
      action: () => setFindOpen(true),
      disabled: loading,
    }] : []),
    ...(!sharedProject && renameScripts.length > 0 ? [{
      icon: <FaExchangeAlt />,
      label: translate('menu:file.renameAcrossScripts'),
      action: () => setRenameOpen(true),
      disabled: loading,
    }] : []),
    ...(seriesEpisodes.length > 0 || hasSeason || hasRoomNotes ? [{
      icon: <FaChartBar />,
      label: translate('menu:file.seriesReports'),
      action: () => setSeriesReportsOpen('reports'),
      disabled: loading,
    }] : []),
    {
      icon: <FaBook />,
      label: translate('menu:file.seriesBible'),
      action: () => setSeriesBibleOpen(true),
      disabled: !project || loading,
    },
    ...(offersGuide ? [{
      icon: <FaBookOpen />,
      label: translate('menu:file.writersGuide'),
      action: () => setGuideOpen(true),
      disabled: !project || loading,
    }] : []),
    { separator: true, label: '' },
    ...(exportableScripts.length > 0 ? [{
      icon: <FaFileExport />,
      label: translate('projects:batchExport.open'),
      action: () => setBatchExport({}),
      disabled: loading,
    }] : []),
    ...(exportPresets.length > 0 && exportableScripts.length > 0 ? [{
      icon: <FaFileExport />,
      label: translate('menu:file.exportWithPreset'),
      disabled: loading,
      children: exportPresets.map((preset) => ({ label: preset.name, action: () => setBatchExport({ preset }) })),
    }] : []),
    {
      icon: <FaFileArchive />,
      label: translate('menu:file.exportProjectZip'),
      action: () => setShowArchiveExport(true),
      disabled: !projectId || loading,
    },
  ]);
  const projectMenus: MenuSection[] = [{
    id: 'Project',
    label: translate('menu:project.menu'),
    icon: <FaFolder />,
    items: projectMenuItems,
  }];
  // File › Import ▸ Script from Link… — the same command as + New ▾.
  const projectImportItems: MenuItem[] = !sharedProject ? [{
    icon: <FaLink />,
    label: translate('menu:file.scriptFromLink'),
    action: () => setBatchImport({ files: [], links: true }),
    disabled: !projectId || loading,
  }] : [];
  // + New ▾ on the Scripts tab: everything that adds a script.
  const newScriptItems: PageMenuItem[] = [
    { icon: <FaFileAlt />, label: t('view.screenplay'), hint: t('view.screenplayHint'), action: handleCreateScript },
    { icon: <FaBookOpen />, label: t('view.treatment'), hint: t('view.treatmentHint'), action: handleCreateTreatment },
    { separator: true, label: '' },
    { icon: <FaFileImport />, label: t('view.importFile'), action: () => { void handleImportScript(); } },
    { icon: <FaLink />, label: t('view.importFromLink'), action: () => setBatchImport({ files: [], links: true }) },
  ];

  if (loading) {
    return (
      <ProjectScreen importItems={projectImportItems} extraMenus={projectMenus}>
        <div className="project-view">
          <div className="project-view-loading">{t('view.loading')}</div>
        </div>
      </ProjectScreen>
    );
  }

  return (
    <ProjectScreen importItems={projectImportItems} extraMenus={projectMenus}>
    <div className="project-view">
      <div className="project-view-header">
        <button
          className="project-back-btn"
          onClick={backToProjects}
        >
          &#x2190; {t('list.title')}
        </button>
        <div className="project-view-heading">
          {editingProjectName ? (
            <input
              className="inline-rename-input project-view-title-input"
              value={editProjectName}
              onChange={(e) => setEditProjectName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  const trimmed = editProjectName.trim();
                  if (trimmed && project && trimmed !== project.name) {
                    projectApi.updateProject(project.id, { name: trimmed }).then((updated) => setProject(updated)).catch(() => {});
                  }
                  setEditingProjectName(false);
                }
                if (e.key === 'Escape') setEditingProjectName(false);
              }}
              onBlur={() => {
                const trimmed = editProjectName.trim();
                if (trimmed && project && trimmed !== project.name) {
                  projectApi.updateProject(project.id, { name: trimmed }).then((updated) => setProject(updated)).catch(() => {});
                }
                setEditingProjectName(false);
              }}
              autoFocus
            />
          ) : (
            <h1
              className="project-view-title"
              onDoubleClick={() => { if (sharedProject) return; setEditProjectName(project?.name || ''); setEditingProjectName(true); }}
              title={sharedProject ? undefined : t('list.doubleClickRename')}
            >
              {project?.name || projectId}
            </h1>
          )}
          {project && (
            <div className="project-view-meta">
              <span>
                {t('view.scripts', { count: scripts.length })}
              </span>
              <span className="project-card-dot">&middot;</span>
              <span>{t('list.created', { date: formatDate(project.created_at) })}</span>
              <span className="project-card-dot">&middot;</span>
              <span>{t('list.modified', { date: formatDate(project.updated_at) })}</span>
              {sharedInfo && (
                <>
                  <span className="project-card-dot">&middot;</span>
                  <span
                    className="source-badge source-badge--shared"
                    title={t('list.sharedTitle', { name: sharedInfo.owner_name, role: t(`list.sharedRole.${sharedInfo.role}`) })}
                  >
                    <FaUserFriends /> <bdi>{t('list.sharedBadge', { name: sharedInfo.owner_name })}</bdi>
                    <span className="project-card-dot">&middot;</span>
                    {t(`list.sharedRole.${sharedInfo.role}`)}
                  </span>
                </>
              )}
              {canLinkFiles && projectFolder && (
                <>
                  <span className="project-card-dot">&middot;</span>
                  <span
                    className="source-badge source-badge--local source-badge--path"
                    title={t('view.scriptsSavedTo', { folder: projectFolder })}
                    style={{ cursor: 'pointer' }}
                    onClick={() => setShowStorage(true)}
                  >
                    <FaFolder /> {projectFolder}
                  </span>
                </>
              )}
            </div>
          )}
        </div>
        <div className="project-view-header-actions">
          {/* Cloud sync for a project kept on this device: a status chip that
              opens the full control, instead of a row on the Scripts tab. */}
          {!isCloud && project && supportsDeviceSync() && (
            <DeviceProjectSyncControl key={project.id} projectId={project.id} onSync={refreshSyncedScripts} />
          )}
          {projectMenuItems.length > 0 && (
            <PageMenuButton label={t('view.projectMenu')} items={projectMenuItems} align="right" />
          )}
        </div>
      </div>

      {/* Tabs */}
      <div className="project-view-tabs">
        {(['scripts', ...(sharedProject ? [] : ['season', 'ideas', 'room']), 'assets', 'versions', ...(sharedProject ? [] : ['submissions'])] as TabKey[]).map((tab) => (
          <button
            key={tab}
            className={`project-tab ${activeTab === tab ? 'active' : ''}`}
            onClick={() => setActiveTab(tab)}
          >
            {t(`view.tab.${tab}`)}
            {tab === 'assets' && assetDecisions > 0 && <span className="sync-issues-badge">{assetDecisions}</span>}
            {tab === 'submissions' && submissionsDue && (
              <span className="sync-issues-badge" title={submissionsDue} aria-label={submissionsDue}>
                {followUpsDue + deadlinesDue}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* Tab content */}
      <div className={`project-view-body${activeTab === 'season' ? ' project-view-body-wide' : ''}`}>
        {activeTab === 'scripts' && (
          <div className="project-scripts-tab">
            <div className="project-scripts-actions project-scripts-toolbar">
              {sharedProject ? (
                canCreateScripts && (
                  <button className="project-action-btn" onClick={() => void handleCreateSharedScript()}>
                    {t('view.screenplay')}
                  </button>
                )
              ) : (
                <PageMenuButton className="project-new-btn" label={t('view.newMenu')} items={newScriptItems} />
              )}
              <div className="project-scripts-toolbar-end">
                <Select
                  aria-label={t('open.sortLabel')}
                  className="sort-select"
                  value={scriptSortKey}
                  onChange={(e) =>
                    setScriptSortKey(e.target.value as ScriptSortKey)
                  }
                >
                  <option value="custom">{t('list.sort.custom')}</option>
                  <option value="title">{t('view.sort.title')}</option>
                  <option value="created">{t('list.sort.created')}</option>
                  <option value="updated">{t('list.sort.updated')}</option>
                  <option value="color">{t('list.sort.color')}</option>
                  <option value="size">{t('view.sort.size')}</option>
                  <option value="pages">{t('view.sort.pages')}</option>
                </Select>
                <div className="view-toggle-group" role="group">
                  <button
                    type="button"
                    className={`view-toggle-btn${viewMode === 'list' ? ' active' : ''}`}
                    onClick={() => setViewMode('list')}
                    title={t('view.listView')}
                    aria-label={t('view.listView')}
                    aria-pressed={viewMode === 'list'}
                  >
                    <FaThList aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className={`view-toggle-btn${viewMode === 'card' ? ' active' : ''}`}
                    onClick={() => setViewMode('card')}
                    title={t('view.cardView')}
                    aria-label={t('view.cardView')}
                    aria-pressed={viewMode === 'card'}
                  >
                    <FaThLarge aria-hidden="true" />
                  </button>
                </div>
              </div>
            </div>
            {scripts.length === 0 ? (
              <div className="project-tab-empty">
                {t('view.noScripts')}
              </div>
            ) : viewMode === 'card' ? (
              /* ── Card view ── */
              <DndContext
                sensors={sensors}
                collisionDetection={closestCenter}
                onDragEnd={handleScriptDragEnd}
              >
                {pinnedScripts.length > 0 && (
                  <>
                    <div className="pinned-section-header">{t('list.pinned')}</div>
                    <SortableContext
                      items={pinnedScripts.map((s) => s.id)}
                      strategy={rectSortingStrategy}
                    >
                      <div className="script-cards-grid">
                        {pinnedScripts.map((script) => (
                          <ScriptCard
                            key={script.id}
                            script={script}
                            source={projectSource}
                            sortKey={scriptSortKey}
                            onNavigate={navigateToScript}
                            onPin={handlePinScript}
                            onColor={handleColorScript}
                            onRename={handleRenameScript}
                            onDuplicate={handleDuplicateScript}
                            readOnly={sharedProject}
                            onExport={handleExportScript}
                            onDelete={handleDeleteScript}
                            formatDate={formatDate}
                            filePath={fileLinks[script.id]}
                            fileState={fileStates[script.id]?.state}
                            onFileAction={canLinkFiles ? handleFileAction : undefined}
                          />
                        ))}
                      </div>
                    </SortableContext>
                  </>
                )}
                {unpinnedScripts.length > 0 && (
                  <>
                    <div className="section-header">{t('view.allScripts')}</div>
                    <SortableContext
                      items={unpinnedScripts.map((s) => s.id)}
                      strategy={rectSortingStrategy}
                    >
                      <div className="script-cards-grid">
                        {unpinnedScripts.map((script) => (
                          <ScriptCard
                            key={script.id}
                            script={script}
                            source={projectSource}
                            sortKey={scriptSortKey}
                            onNavigate={navigateToScript}
                            onPin={handlePinScript}
                            onColor={handleColorScript}
                            onRename={handleRenameScript}
                            onDuplicate={handleDuplicateScript}
                            readOnly={sharedProject}
                            onExport={handleExportScript}
                            onDelete={handleDeleteScript}
                            formatDate={formatDate}
                            filePath={fileLinks[script.id]}
                            fileState={fileStates[script.id]?.state}
                            onFileAction={canLinkFiles ? handleFileAction : undefined}
                          />
                        ))}
                      </div>
                    </SortableContext>
                  </>
                )}
              </DndContext>
            ) : (
              /* ── List view ── */
              <DndContext
                sensors={sensors}
                collisionDetection={closestCenter}
                onDragEnd={handleScriptDragEnd}
              >
                {pinnedScripts.length > 0 && (
                  <>
                    <div className="pinned-section-header">{t('list.pinned')}</div>
                    <SortableContext
                      items={pinnedScripts.map((s) => s.id)}
                      strategy={verticalListSortingStrategy}
                    >
                      <div className="project-scripts-list">
                        {pinnedScripts.map((script) => (
                          <SortableScriptRow
                            key={script.id}
                            script={script}
                            projectId={projectId!}
                            source={projectSource}
                            sortKey={scriptSortKey}
                            onNavigate={navigateToScript}
                            onPin={handlePinScript}
                            onColor={handleColorScript}
                            onDelete={handleDeleteScript}
                            onRename={handleRenameScript}
                            onDuplicate={handleDuplicateScript}
                            readOnly={sharedProject}
                            onExport={handleExportScript}
                            formatDate={formatDate}
                            formatSize={formatSize}
                            filePath={fileLinks[script.id]}
                            fileState={fileStates[script.id]?.state}
                            onFileAction={canLinkFiles ? handleFileAction : undefined}
                          />
                        ))}
                      </div>
                    </SortableContext>
                  </>
                )}
                {unpinnedScripts.length > 0 && (
                  <>
                    <div className="section-header">{t('view.allScripts')}</div>
                    <SortableContext
                      items={unpinnedScripts.map((s) => s.id)}
                      strategy={verticalListSortingStrategy}
                    >
                      <div className="project-scripts-list">
                        {unpinnedScripts.map((script) => (
                          <SortableScriptRow
                            key={script.id}
                            script={script}
                            projectId={projectId!}
                            source={projectSource}
                            sortKey={scriptSortKey}
                            onNavigate={navigateToScript}
                            onPin={handlePinScript}
                            onColor={handleColorScript}
                            onDelete={handleDeleteScript}
                            onRename={handleRenameScript}
                            onDuplicate={handleDuplicateScript}
                            readOnly={sharedProject}
                            onExport={handleExportScript}
                            formatDate={formatDate}
                            formatSize={formatSize}
                            filePath={fileLinks[script.id]}
                            fileState={fileStates[script.id]?.state}
                            onFileAction={canLinkFiles ? handleFileAction : undefined}
                          />
                        ))}
                      </div>
                    </SortableContext>
                  </>
                )}
              </DndContext>
            )}
          </div>
        )}

        {activeTab === 'assets' && projectId && (
          <AssetManager
            projectId={projectId}
            embedded
            canUpload={!sharedInfo || sharedInfo.role === 'editor'}
            canDelete={!sharedInfo}
          />
        )}

        {activeTab === 'season' && project && !sharedProject && (
          <SeasonBoard key={project.id} projectId={project.id} scripts={scripts} onOpenScript={navigateToScript}
            onExport={() => setSeriesReportsOpen('season')} />
        )}

        {activeTab === 'ideas' && project && !sharedProject && <IdeaInbox key={project.id} projectId={project.id} />}

        {activeTab === 'room' && project && !sharedProject && <RoomNotes key={project.id} projectId={project.id} />}

        {activeTab === 'submissions' && project && !sharedProject && (
          <SubmissionTracker key={`${project.id}:${propertiesSaves}`} project={project} onSaved={setProject} />
        )}

        {activeTab === 'versions' && (
          <div className="project-versions-tab">
            {versions.length === 0 ? (
              <div className="project-tab-empty">
                {versionsRefused ? t('view.versionsOwnerOnly') : t('view.noVersions')}
              </div>
            ) : (
              <div className="project-versions-list">
                {versions.map((v) => (
                  <div key={v.hash} className="project-version-item">
                    <div className="project-version-message">{v.message}</div>
                    <div className="project-version-time">
                      {formatDate(v.date)}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* New Treatment — name prompt */}
      {treatmentNamePrompt !== null && (
        <ModalOverlay
          className="dialog-overlay"
          onClick={() => setTreatmentNamePrompt(null)}
        >
          <div className="dialog-box" onClick={(e) => e.stopPropagation()}>
            <div className="dialog-header">{t('view.newTreatment.title')}</div>
            <div className="dialog-body">
              <p style={{ margin: '0 0 10px 0' }}>{t('view.newTreatment.prompt')}</p>
              <input
                autoFocus
                type="text"
                className="dialog-input"
                value={treatmentNamePrompt}
                onChange={(e) => setTreatmentNamePrompt(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') confirmCreateTreatment(treatmentNamePrompt);
                  if (e.key === 'Escape') setTreatmentNamePrompt(null);
                }}
                placeholder={t('view.newTreatment.placeholder')}
                style={{
                  width: '100%',
                  padding: '8px 10px',
                  fontSize: '14px',
                  background: 'var(--fd-overlay-subtle)',
                  border: '1px solid var(--fd-border)',
                  borderRadius: 4,
                  color: 'var(--fd-text)',
                  boxSizing: 'border-box',
                }}
              />
            </div>
            <div className="dialog-actions">
              <button onClick={() => setTreatmentNamePrompt(null)}>{t('common:cancel')}</button>
              <button
                className="dialog-primary"
                onClick={() => confirmCreateTreatment(treatmentNamePrompt)}
              >
                {t('common:create')}
              </button>
            </div>
          </div>
        </ModalOverlay>
      )}

      {emptyPrompt && project && (
        <DeleteEmptyProjectDialog
          projectName={project.name}
          source={projectSource}
          deletedScriptTitle={emptyPrompt.deletedTitle}
          versionCount={versions.length}
          folderPath={projectFolder}
          onKeep={() => setEmptyPrompt(null)}
          onDelete={handleDeleteEmptyProject}
        />
      )}

      {/* Delete Confirmation Dialog */}
      {pendingDeleteId && (
        <ModalOverlay
          className="dialog-overlay"
          onClick={() => setPendingDeleteId(null)}
        >
          <div className="dialog-box" onClick={(e) => e.stopPropagation()}>
            <div className="dialog-header">{t('deleteScript.title')}</div>
            <div className="dialog-body">
              <p>
                {t('view.deleteScriptConfirm')}
              </p>
              {isCloud && <p>{translate('toolbar:status.save.cloudDeleteCopies')}</p>}
              {fileLinks[pendingDeleteId] && (
                <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 13 }}>
                  <input
                    type="checkbox"
                    checked={deleteFileToo}
                    onChange={(e) => setDeleteFileToo(e.target.checked)}
                  />
                  <span>
                    <Trans ns="projects" i18nKey="deleteScript.alsoDeleteFile" values={{ file: fileNameOf(fileLinks[pendingDeleteId]) }} components={{ strong: <strong /> }} />
                  </span>
                </label>
              )}
            </div>
            <div className="dialog-actions">
              <button onClick={() => setPendingDeleteId(null)}>{t('common:cancel')}</button>
              <button
                className="dialog-primary"
                style={{ background: '#c0392b' }}
                onClick={confirmDeleteScript}
              >
                {t('common:delete')}
              </button>
            </div>
          </div>
        </ModalOverlay>
      )}

      {showStorage && project && (
        <ProjectStorageDialog
          project={project}
          onClose={() => setShowStorage(false)}
          onProjectChanged={(updated) => setProject(updated)}
          onScriptsChanged={() => { void fetchScripts(); void fetchFileLinks(); }}
        />
      )}

      {showArchiveExport && projectId && (
        <ArchiveExportDialog projectId={projectId} client={client} onClose={() => setShowArchiveExport(false)} />
      )}

      {batchExport && projectId && (
        <BatchExportDialog
          projectName={project?.name ?? ''}
          scripts={exportableScripts}
          readScript={(scriptId) => client.getScript(projectId, scriptId)}
          runPreset={batchExport.preset}
          onClose={() => setBatchExport(null)}
        />
      )}

      {batchImport && projectId && (
        <BatchImportDialog
          projectId={projectId}
          initial={batchImport.files}
          startWithLinks={batchImport.links}
          createScript={(id, data) => client.createScript(id, data)}
          onImported={() => { void fetchScripts(); }}
          onOpenScript={(scriptId) => {
            setBatchImport(null);
            navigate(`/project/${projectId}/edit/${scriptId}`, { state: { from: `/project/${projectId}` } });
          }}
          onClose={() => setBatchImport(null)}
        />
      )}

      {findOpen && projectId && (
        <ProjectFindDialog
          projectId={projectId}
          listScripts={() => projectApi.listScripts(projectId)}
          // As the script would open, unsent edits included, without settling or syncing anything.
          readScript={(scriptId) => (isCloud ? offlineCloud.getScript(projectId, scriptId, { checkLive: false }) : api.getScript(projectId, scriptId))}
          onOpen={(script, landing) => {
            useProjectFindStore.getState().setLanding(landing);
            navigateToScript(script.id);
          }}
          onClose={() => setFindOpen(false)}
        />
      )}

      {seriesBibleOpen && project && (
        <SeriesBibleDialog
          project={project}
          scripts={seriesEpisodes}
          readScript={readEpisode}
          onClose={() => setSeriesBibleOpen(false)}
        />
      )}

      {guideOpen && project && (
        <WritersGuideDialog
          project={project}
          scripts={seriesEpisodes}
          readScript={readEpisode}
          season={hasSeason ? seasonItems : undefined}
          titles={scripts}
          onSaved={setProject}
          onClose={() => setGuideOpen(false)}
        />
      )}

      {seriesReportsOpen && project && (
        <SeriesReportsDialog
          project={project}
          projectName={project?.name ?? ''}
          scripts={seriesEpisodes}
          readScript={readEpisode}
          season={hasSeason ? seasonItems : undefined}
          titles={scripts}
          startWithSeason={seriesReportsOpen === 'season'}
          onClose={() => setSeriesReportsOpen(null)}
        />
      )}

      {renameOpen && projectId && (
        <ProjectRenameDialog
          scripts={renameScripts}
          readScript={readForRename}
          saveScript={(scriptId, content) => client.saveScript(projectId, scriptId, { content })}
          locations={{
            list: () => api.listLocations(projectId),
            update: (id, patch) => api.updateLocation(projectId, id, patch),
          }}
          renameInBible={(from, to) => useSeriesBibleStore.getState().change(projectId, (entries) => renameBibleCharacter(entries, from, to))}
          isLive={isLiveScript}
          isOpen={(scriptId) => scriptOpenAnywhere(projectId, scriptId)}
          // In the apps, versions are kept on the device, where a cloud
          // project's scripts are not: checking it in would keep nothing.
          checkin={isCloud && !isWeb() ? undefined : (message) => api.checkin(projectId, message)}
          onRenamed={() => { void fetchScripts(); void fetchVersions(); }}
          onClose={() => setRenameOpen(false)}
        />
      )}

      {/* Properties Dialog */}
      {showProperties && project && (
        <ProjectPropertiesDialog
          project={project}
          onClose={() => setShowProperties(false)}
          onSaved={(updated) => { setProject(updated); setPropertiesSaves((n) => n + 1); }}
        />
      )}
    </div>
    </ProjectScreen>
  );
};

export default ProjectView;
