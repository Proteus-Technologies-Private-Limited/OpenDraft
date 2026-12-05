import React, { useState, useEffect, useRef, useCallback } from 'react';
import { ModalOverlay } from './ModalOverlay';
import { FaCloud, FaDesktop, FaPlus } from 'react-icons/fa';
import { Trans, useTranslation } from 'react-i18next';
import { api } from '../services/api';
import { activeCloudCounterparts } from '../services/deviceProjectSync';
import { cloudApi } from '../services/cloudApi';
import { isWeb } from '../services/platform';
import type { ProjectInfo } from '../services/api';
import { useSettingsStore } from '../stores/settingsStore';
import { useEditorStore } from '../stores/editorStore';

export type SaveDestination = 'local' | 'cloud';

// i18n-ignore: stored as the project's name when the writer accepts it, so it stays as data
const DEFAULT_PROJECT_NAME = 'My Project';

const LAST_PROJECT_KEY = 'opendraft:lastProject';

function getLastProjectName(): string {
  try { return localStorage.getItem(LAST_PROJECT_KEY) || ''; } catch { return ''; }
}
function saveLastProjectName(name: string) {
  try { localStorage.setItem(LAST_PROJECT_KEY, name); } catch { /* noop */ }
}

interface SaveAsDialogProps {
  defaultProjectName: string;
  defaultFileName: string;
  /** Pre-select the destination tab. Pass 'cloud' when the user came from a
   *  cloud project — otherwise the dialog defaults to 'local' and the
   *  cloud-only project name will not match anything in the local list,
   *  silently filing the new screenplay under a random local project. */
  defaultDestination?: SaveDestination;
  onSaved: (
    projectId: string,
    projectName: string,
    scriptId: string,
    scriptTitle: string,
    destination: SaveDestination,
  ) => void;
  onClose: () => void;
  buildContent: () => Record<string, unknown> | undefined;
  captureWritingSave?: () => (() => void) | undefined;
  /**
   * Runs once the destination project exists but BEFORE the document is
   * serialized, so images living outside a project can be moved into it and the
   * very first stored copy already references real assets. Doing this after the
   * save would leave that first copy — the one another device may open — full of
   * references only this machine can resolve.
   */
  onProjectReady?: (projectId: string, destination: SaveDestination) => Promise<void>;
}

/** Web is always cloud-backed; the device/cloud toggle would be misleading. */
const WEB_ONLY_CLOUD = isWeb();

/** Banner shown when the user is saving a document that came from an external
 *  file (FDX, Fountain, DOCX, etc.). Clarifies that the save goes into
 *  OpenDraft's library — it does *not* write back to the source file. */
const ImportedSourceNotice: React.FC = () => {
  const importedSource = useEditorStore((s) => s.importedSource);
  if (!importedSource) return null;
  return (
    <div
      style={{
        padding: '10px 12px',
        margin: '0 0 12px 0',
        border: '1px solid rgba(46,125,215,0.4)',
        background: 'rgba(46,125,215,0.10)',
        borderRadius: 6,
        fontSize: 12,
        color: 'var(--fd-text)',
        lineHeight: 1.45,
      }}
    >
      <Trans
        ns="projects"
        i18nKey="saveAs.importedNotice"
        values={{ name: importedSource.name, format: importedSource.format }}
        components={{ strong: <strong />, em: <em /> }}
      />
    </div>
  );
};

const SaveAsDialog: React.FC<SaveAsDialogProps> = ({
  defaultProjectName,
  defaultFileName,
  defaultDestination,
  onSaved,
  onProjectReady,
  onClose,
  buildContent,
  captureWritingSave,
}) => {
  const { t } = useTranslation(['projects', 'common']);
  const [projects, setProjects] = useState<ProjectInfo[]>([]);
  const [projectName, setProjectName] = useState('');
  const [fileName, setFileName] = useState(defaultFileName);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [isTyping, setIsTyping] = useState(false);  // true when user is actively typing to filter
  const [destination, setDestination] = useState<SaveDestination>(
    WEB_ONLY_CLOUD ? 'cloud' : (defaultDestination ?? 'local'),
  );
  const fileInputRef = useRef<HTMLInputElement>(null);
  const comboRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Re-fetch projects when the signed-in user changes. The dialog can open
  // while the user is anonymous (we got a 401 on the initial listProjects),
  // AuthGate then prompts a sign-in, and when the token lands we want to
  // reload the list so a subsequent save doesn't hit 409 on a project the
  // user actually already owns.
  const accessToken = useSettingsStore((s) => s.collabAuth.accessToken);
  const authVerified = useSettingsStore((s) => s.authVerified);
  const signedIn = Boolean(accessToken && authVerified);

  // Load projects and pick the best default project name. Re-runs when the
  // destination tab flips so cloud projects appear when the user switches to
  // the Cloud tab and vice versa.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        // Cloud listing requires a verified login. Without one, just leave the
        // projects list empty and let the user sign in via the warning banner;
        // a fallback to local would silently mis-route a "Save to Cloud".
        if (destination === 'cloud' && !signedIn) {
          if (!cancelled) setProjects([]);
          return;
        }
        const client = destination === 'cloud' ? cloudApi : api;
        let list = await client.listProjects();
        if (destination === 'cloud') {
          // Saving into the cloud copy of a synced device project would bypass the device copy.
          const counterparts = await activeCloudCounterparts().catch(() => new Set<string>());
          list = list.filter(project => !counterparts.has(project.id));
        }
        if (cancelled) return;
        setProjects(list);

        // Only overwrite the project-name field the first time it is populated;
        // preserve what the user is typing on subsequent refetches.
        setProjectName((current) => {
          if (current) return current;
          const lastUsed = getLastProjectName();
          if (defaultProjectName && list.some((p) => p.name.toLowerCase() === defaultProjectName.toLowerCase())) {
            return defaultProjectName;
          }
          if (lastUsed && list.some((p) => p.name.toLowerCase() === lastUsed.toLowerCase())) {
            return lastUsed;
          }
          if (list.length > 0) {
            const sorted = [...list].sort((a, b) => b.updated_at.localeCompare(a.updated_at));
            return sorted[0].name;
          }
          return defaultProjectName || DEFAULT_PROJECT_NAME;
        });
      } catch {
        if (!cancelled) {
          setProjectName((current) => current || defaultProjectName || DEFAULT_PROJECT_NAME);
        }
      }
    })();
    return () => { cancelled = true; };
  }, [defaultProjectName, accessToken, destination, signedIn]);

  // Focus the file name input once the project name has been auto-populated
  // by the projects-list load. Two guards:
  //  - didInitialFocusRef: only fire once, so clearing & retyping doesn't
  //    yank focus.
  //  - active-element check inside the timer: if the user has already
  //    clicked into the project input (e.g. they were faster than the
  //    list load), don't steal their focus mid-typing.
  const didInitialFocusRef = useRef(false);
  useEffect(() => {
    if (didInitialFocusRef.current) return;
    if (!projectName) return;
    didInitialFocusRef.current = true;
    // Small delay to let React render the field
    const focusTimer = setTimeout(() => {
      // If the user has already focused (or typed into) any input in this
      // dialog, leave them alone — auto-focus is only a convenience when
      // they haven't engaged with the form yet.
      const active = document.activeElement;
      if (active && active.tagName === 'INPUT') return;
      fileInputRef.current?.focus();
      fileInputRef.current?.select();
      // Android: the soft keyboard appears ~150-300ms after focus and the
      // visual viewport shrinks — explicitly scroll the input into view so
      // it's not hidden behind the keyboard, with a follow-up scroll once
      // the IME has finished animating.
      fileInputRef.current?.scrollIntoView({ block: 'center', behavior: 'auto' });
      setTimeout(() => {
        fileInputRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }, 350);
    }, 50);
    return () => clearTimeout(focusTimer);
  }, [projectName]);

  // Close dropdown on outside click
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (comboRef.current && !comboRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const filteredProjects = isTyping && projectName.trim()
    ? projects.filter((p) => p.name.toLowerCase().includes(projectName.toLowerCase()))
    : projects;

  const handleSelectProject = useCallback((name: string) => {
    setProjectName(name);
    setIsTyping(false);
    setDropdownOpen(false);
    // Focus filename after selection
    setTimeout(() => {
      fileInputRef.current?.focus();
      fileInputRef.current?.select();
    }, 30);
  }, []);

  /**
   * Whether the name in the box would create a project rather than reuse one.
   *
   * The dialog has always created a project for a name it did not recognise —
   * `handleSave` does it — but nothing said so, and a combo box full of
   * existing projects reads as a list of the only choices available (issue
   * #89). This drives the "New Project…" row and the line under the input, so
   * the behaviour that was already there is visible before the writer commits
   * to it.
   */
  const trimmedProjectName = projectName.trim();
  const defaultProjectFolder = useSettingsStore((s) => s.defaultProjectFolder);
  const isNewProject = trimmedProjectName !== ''
    && !projects.some((p) => p.name.toLowerCase() === trimmedProjectName.toLowerCase());

  /**
   * Start naming a new project: empty the box and put the caret in it.
   *
   * Focusing the input is what re-opens the dropdown, so the focus this does
   * would spring the list straight back open over the empty field. The flag
   * lets that one focus through silently; it is cleared either by the focus
   * handler consuming it or by the timeout, so it can never swallow the next
   * genuine click into the field.
   */
  const skipNextFocusOpen = useRef(false);
  const handleNewProject = useCallback(() => {
    setProjectName('');
    setIsTyping(true);
    setDropdownOpen(false);
    skipNextFocusOpen.current = true;
    setTimeout(() => {
      inputRef.current?.focus();
      skipNextFocusOpen.current = false;
    }, 30);
  }, []);

  const handleSave = async () => {
    const trimmedProject = projectName.trim();
    const trimmedFile = fileName.trim();
    if (!trimmedProject || !trimmedFile) return;

    if (destination === 'cloud' && !signedIn) {
      // AuthGate handles dispatching the login dialog. The user can re-click
      // Save once they're back; the projects list will refresh automatically
      // via the auth-token effect dependency.
      window.dispatchEvent(new CustomEvent('opendraft:auth-required'));
      return;
    }

    setSaving(true);
    setError('');

    const client = destination === 'cloud' ? cloudApi : api;

    try {
      // Create or find existing project. The cached `projects` list can be
      // stale (e.g. empty because an earlier listProjects returned 401 before
      // sign-in), so if create fails with 409 we refetch and look up the
      // conflicting project instead of giving up.
      let project: ProjectInfo | undefined;
      const cached = projects.find(
        (p) => p.name.toLowerCase() === trimmedProject.toLowerCase()
      );
      if (cached) {
        project = cached;
      } else {
        try {
          // With a projects folder set in Settings, a new local project is
          // kept in a folder of its own there, like one made from the
          // project list (issue #135).
          const lf = destination === 'local' ? await import('../services/linkedFiles') : null;
          const folder = lf?.defaultFolderFor(trimmedProject) ?? null;
          if (lf && folder) {
            project = (await lf.createProjectInFolder(
              trimmedProject, folder, lf.projectFileFormat(null),
            )).project;
          } else {
            project = await client.createProject(trimmedProject);
          }
        } catch (err: any) {
          if (err?.status === 409) {
            const fresh = await client.listProjects().catch(() => [] as ProjectInfo[]);
            setProjects(fresh);
            project = fresh.find(
              (p) => p.name.toLowerCase() === trimmedProject.toLowerCase(),
            );
          }
          if (!project) {
            if (!(err as any)?.handled) {
              const msg = err instanceof Error ? err.message : String(err);
              setError(t('saveAs.createFailed', { error: msg }));
            }
            setSaving(false);
            return;
          }
        }
      }

      // Move any images that live outside a project into this one, before the
      // document is serialized. A failure here must not cost the writer the
      // save: unpromoted images still resolve locally.
      if (onProjectReady) {
        try {
          await onProjectReady(project.id, destination);
        } catch (err) {
          console.warn('[save-as] could not move images into the project:', err);
        }
      }

      // Create script in the project
      const content = buildContent();
      const writingSaved = content ? captureWritingSave?.() : undefined;
      const scriptResp = await client.createScript(project.id, {
        title: trimmedFile,
        content: content || undefined,
      });

      saveLastProjectName(trimmedProject);
      writingSaved?.();
      onSaved(project.id, trimmedProject, scriptResp.meta.id, trimmedFile, destination);
    } catch (err) {
      // AuthGate / QuotaExceededDialog already showed a dialog for these —
      // don't duplicate the raw message inline.
      if (!(err as any)?.handled) {
        setError(err instanceof Error ? err.message : t('saveAs.saveFailed'));
      }
      setSaving(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && projectName.trim() && fileName.trim()) {
      setDropdownOpen(false);
      handleSave();
    } else if (e.key === 'Escape') {
      if (dropdownOpen) {
        e.preventDefault();
        e.stopPropagation();
        setDropdownOpen(false);
      } else {
        onClose();
      }
    }
  };

  return (
    <ModalOverlay className="dialog-overlay" onClick={onClose}>
      <div className="dialog-box" onClick={(e) => e.stopPropagation()} onKeyDown={handleKeyDown}>
        <div className="dialog-header">{t('saveAs.title')}</div>
        <div className="dialog-body">
          <ImportedSourceNotice />

          {!WEB_ONLY_CLOUD && (
            <div className="dialog-row" style={{ marginBottom: 12 }}>
              <label>{t('saveAs.saveTo')}</label>
              <div className="open-file-source-tabs" role="tablist">
                <button
                  type="button"
                  role="tab"
                  aria-selected={destination === 'local'}
                  className={`open-file-source-tab ${destination === 'local' ? 'active' : ''}`}
                  onClick={() => setDestination('local')}
                >
                  <FaDesktop /> {t('saveAs.thisDevice')}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={destination === 'cloud'}
                  className={`open-file-source-tab ${destination === 'cloud' ? 'active' : ''}`}
                  onClick={() => setDestination('cloud')}
                >
                  <FaCloud /> {/* i18n-ignore: product name */}OpenDraft Cloud
                </button>
              </div>
              {destination === 'cloud' && !signedIn && (
                <div style={{ fontSize: 12, color: '#ff9966', marginTop: 6 }}>
                  {t('saveAs.signInHint')}
                </div>
              )}
            </div>
          )}
          <div className="dialog-row">
            <label>{t('saveAs.project')}</label>
            <div ref={comboRef} style={{ position: 'relative' }}>
              <div style={{ display: 'flex', gap: 0 }}>
                <input
                  ref={inputRef}
                  value={projectName}
                  onChange={(e) => {
                    setProjectName(e.target.value);
                    setIsTyping(true);
                    setDropdownOpen(true);
                  }}
                  onFocus={() => {
                    if (skipNextFocusOpen.current) {
                      skipNextFocusOpen.current = false;
                      return;
                    }
                    setIsTyping(false);
                    setDropdownOpen(true);
                  }}
                  placeholder={t('saveAs.projectPlaceholder')}
                  style={{ flex: 1, borderRadius: '4px 0 0 4px' }}
                />
                <button
                  type="button"
                  onClick={() => { setIsTyping(false); setDropdownOpen((v) => !v); }}
                  style={{
                    width: 32,
                    border: '1px solid var(--fd-border)',
                    borderLeft: 'none',
                    borderRadius: '0 4px 4px 0',
                    background: 'var(--fd-bg)',
                    color: 'var(--fd-text)',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: 12,
                    padding: 0,
                  }}
                  tabIndex={-1}
                >
                  &#9662;
                </button>
              </div>
              {/* Opens even with nothing to list: the "New Project…" row has to
                  be reachable by a writer whose library is still empty, which
                  is exactly when they most need it. */}
              {dropdownOpen && (
                <div
                  style={{
                    position: 'absolute',
                    top: '100%',
                    left: 0,
                    right: 0,
                    maxHeight: 160,
                    overflowY: 'auto',
                    background: 'var(--fd-menu-bg, var(--fd-bg))',
                    border: '1px solid var(--fd-border)',
                    borderRadius: 4,
                    marginTop: 2,
                    zIndex: 10,
                    boxShadow: '0 4px 12px rgba(0,0,0,.3)',
                  }}
                >
                  <div
                    onClick={handleNewProject}
                    style={{
                      padding: '8px 12px',
                      cursor: 'pointer',
                      fontSize: 13,
                      color: 'var(--fd-accent, #3b82f6)',
                      borderBottom: filteredProjects.length > 0
                        ? '1px solid var(--fd-border)'
                        : 'none',
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                    }}
                    onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--fd-menu-hover)')}
                    onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
                  >
                    <FaPlus size={11} /> {t('saveAs.newProject')}
                  </div>
                  {filteredProjects.map((p) => (
                    <div
                      key={p.id}
                      onClick={() => handleSelectProject(p.name)}
                      style={{
                        padding: '8px 12px',
                        cursor: 'pointer',
                        fontSize: 13,
                        color: 'var(--fd-text)',
                        background:
                          p.name.toLowerCase() === projectName.toLowerCase()
                            ? 'var(--fd-menu-hover)'
                            : 'transparent',
                      }}
                      onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--fd-menu-hover)')}
                      onMouseLeave={(e) =>
                        (e.currentTarget.style.background =
                          p.name.toLowerCase() === projectName.toLowerCase()
                            ? 'var(--fd-menu-hover)'
                            : 'transparent')
                      }
                    >
                      {p.name}
                    </div>
                  ))}
                </div>
              )}
              {isNewProject && (
                <div style={{ fontSize: 12, color: 'var(--fd-text-muted)', marginTop: 6 }}>
                  {destination === 'local' && defaultProjectFolder
                    ? t('saveAs.newProjectInFolder', { name: trimmedProjectName, folder: defaultProjectFolder })
                    : t('saveAs.newProjectNote', { name: trimmedProjectName })}
                </div>
              )}
            </div>
          </div>
          <div className="dialog-row" style={{ marginTop: 12 }}>
            <label>{t('saveAs.fileName')}</label>
            <input
              ref={fileInputRef}
              value={fileName}
              onChange={(e) => setFileName(e.target.value)}
              placeholder={t('saveAs.fileNamePlaceholder')}
            />
          </div>
          {error && (
            <div style={{ color: '#ff6b6b', fontSize: 12, marginTop: 8 }}>{error}</div>
          )}
        </div>
        <div className="dialog-actions">
          <button onClick={onClose}>{t('common:cancel')}</button>
          <button
            className="dialog-primary"
            onClick={handleSave}
            disabled={saving || !projectName.trim() || !fileName.trim()}
          >
            {saving
              ? t('saveAs.saving')
              : destination === 'cloud' ? t('saveAs.saveToCloud') : t('common:save')}
          </button>
        </div>
      </div>
    </ModalOverlay>
  );
};

export default SaveAsDialog;
