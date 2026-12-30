import React, { useEffect, useState, useCallback, useRef, useSyncExternalStore } from 'react';
import { useEditor, EditorContent, type JSONContent } from '@tiptap/react';
import Document from '@tiptap/extension-document';
import Paragraph from '@tiptap/extension-paragraph';
import Text from '@tiptap/extension-text';
import Heading from '@tiptap/extension-heading';
import Bold from '@tiptap/extension-bold';
import Italic from '@tiptap/extension-italic';
import Underline from '@tiptap/extension-underline';
import BulletList from '@tiptap/extension-bullet-list';
import OrderedList from '@tiptap/extension-ordered-list';
import ListItem from '@tiptap/extension-list-item';
import Blockquote from '@tiptap/extension-blockquote';
import HardBreak from '@tiptap/extension-hard-break';
import History from '@tiptap/extension-history';
import Dropcursor from '@tiptap/extension-dropcursor';
import Gapcursor from '@tiptap/extension-gapcursor';
import Placeholder from '@tiptap/extension-placeholder';
import { useNavigate, useParams } from 'react-router-dom';
import { markDocumentShowing } from '../services/openDocuments';
import { useTranslation } from 'react-i18next';
import { t as translate } from '../i18n';
import { ApiError } from '../services/api';
import { openTreatmentSession, type SettledConflict, type TreatmentDraft, type TreatmentSession } from '../services/treatmentSession';
import { offlineCloudStatus, subscribeOfflineCloud } from '../services/offlineCloud';
import { TreatmentCloudConflict } from './TreatmentCloudConflict';
import { useGoBackTo } from '../hooks/useGoBack';
import { showToast } from './Toast';
import {
  FaBold, FaItalic, FaUnderline, FaListUl, FaListOl,
  FaQuoteLeft, FaArrowLeft, FaSave, FaBook, FaFilm,
} from 'react-icons/fa';
import Select from './Select';
import TreatmentToScriptDialog from './TreatmentToScriptDialog';

const CLOUD_STATUS_KEYS = {
  synced: 'toolbar:status.save.cloudSynced',
  syncing: 'toolbar:status.save.cloudSyncing',
  pending: 'toolbar:status.save.cloudPending',
  conflict: 'toolbar:status.save.cloudConflict',
  problem: 'toolbar:status.save.cloudProblem',
} as const;

/**
 * TreatmentEditor — a simplified TipTap editor for prose treatments.
 * Manuscript-format page layout (serif font, double-spaced, 1-inch margins).
 */
const TreatmentEditor: React.FC = () => {
  const { t, i18n } = useTranslation(['story', 'common', 'toolbar']);
  const { projectId, scriptId } = useParams<{ projectId: string; scriptId: string }>();
  // A background cloud merge must not write under this editor (scriptOpenAnywhere).
  useEffect(() => markDocumentShowing(projectId, scriptId), [projectId, scriptId]);
  // Pop back to the project rather than pushing another copy of it, or the
  // project's own back control walks straight back in here (issue #66).
  const navigate = useNavigate();
  const handleBack = useGoBackTo(projectId ? `/project/${projectId}` : '/projects');

  const [title, setTitle] = useState('Untitled Treatment');
  const titleRef = useRef(title);
  const showTitle = useCallback((next: string) => { titleRef.current = next; setTitle(next); }, []);
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const reload = useCallback(() => setReloadKey((key) => key + 1), []);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sessionRef = useRef<TreatmentSession | null>(null);
  const lastSaveError = useRef('');
  const cloudSync = useSyncExternalStore(subscribeOfflineCloud, () => offlineCloudStatus(projectId, scriptId));

  const editor = useEditor({
    extensions: [
      Document,
      Paragraph,
      Text,
      Heading.configure({ levels: [1, 2, 3] }),
      Bold,
      Italic,
      Underline,
      BulletList,
      OrderedList,
      ListItem,
      Blockquote,
      HardBreak,
      History,
      Dropcursor,
      Gapcursor,
      Placeholder.configure({
        // A function so the text follows the interface language (the editor is created once).
        placeholder: () => translate('story:treatment.placeholder'),
      }),
    ],
    content: { type: 'doc', content: [{ type: 'paragraph' }] },
    editorProps: {
      attributes: {
        class: 'treatment-content',
      },
    },
  });

  /** Save now. */
  const save = useCallback(async (): Promise<void> => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = null;
    const session = sessionRef.current;
    if (!session || !editor) return;
    setSaveStatus('saving');
    try {
      await session.save({ title: titleRef.current, content: editor.getJSON() as Record<string, unknown> });
      lastSaveError.current = '';
      if (sessionRef.current === session) setSaveStatus('saved');
    } catch (err) {
      console.error('[TreatmentEditor] save failed:', err);
      if (sessionRef.current === session) setSaveStatus('error');
      const message = err instanceof Error ? err.message : translate('story:treatment.saveFailed');
      // Every autosave tries again; say why once, not after each pause in typing.
      if (message !== lastSaveError.current && !(err instanceof ApiError && err.handled)) showToast(message, 'error');
      lastSaveError.current = message;
    }
  }, [editor]);

  const scheduleSave = useCallback(() => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => void save(), 1200);
  }, [save]);

  // Load the treatment. Until it has loaded nothing can be typed or saved, so
  // the blank page a failed load leaves can never replace the stored text.
  useEffect(() => {
    if (!projectId || !scriptId || !editor) return;
    let cancelled = false;
    const session = openTreatmentSession(projectId, scriptId);
    setReady(false);
    setLoadError(null);
    // A save of the treatment shown before no longer reports back here.
    setSaveStatus('idle');
    editor.setEditable(false, false);
    (async () => {
      try {
        // A treatment in a project folder is an .odraft file there (issue
        // #135); pick up a change made to it elsewhere before showing it.
        try {
          const lf = await import('../services/linkedFiles');
          if (lf.linkingSupported()) {
            const sync = await lf.syncScriptWithFile(projectId, scriptId);
            if (sync.kind === 'loaded-from-file' && !cancelled) {
              showToast(translate('story:treatment.changedOutside', { name: lf.basenameOf(sync.path) }), 'info');
            }
          }
        } catch (err) {
          console.warn('[TreatmentEditor] linked file check failed:', err);
        }
        const resp = await session.load();
        if (cancelled) return;
        showTitle(resp.meta.title || 'Untitled Treatment');
        const c = resp.content as { type?: string; content?: unknown[] } | null | undefined;
        const hasContent = c?.type === 'doc' && Array.isArray(c.content) && c.content.length > 0;
        editor.commands.setContent(hasContent ? c as JSONContent : { type: 'doc', content: [{ type: 'paragraph' }] });
        session.opened({ title: titleRef.current, content: editor.getJSON() as Record<string, unknown> });
        sessionRef.current = session;
        editor.setEditable(true, false);
        setReady(true);
      } catch (err) {
        console.error('[TreatmentEditor] load failed:', err);
        if (!cancelled) setLoadError(err instanceof Error ? err.message : translate('story:treatment.loadFailed'));
      }
    })();
    return () => {
      cancelled = true;
      // Leaving before the autosave fired: save it now, to the treatment it belongs to.
      if (saveTimer.current) void save();
      sessionRef.current = null;
    };
  }, [projectId, scriptId, editor, reloadKey, save, showTitle]);

  /** Run a step of settling a cloud conflict on what is on screen. */
  const withDraft = <T,>(work: (session: TreatmentSession, draft: TreatmentDraft) => Promise<T>): Promise<T> => {
    const session = sessionRef.current;
    if (!session || !editor) return Promise.reject(new Error(translate('story:treatment.saveFailed')));
    return work(session, { title: titleRef.current, content: editor.getJSON() as Record<string, unknown> });
  };

  const handleSettled = ({ result, reload: stale, renameError }: SettledConflict) => {
    if (result === 'removed') { handleBack(); return; }
    lastSaveError.current = '';
    if (stale) { setSaveStatus('idle'); reload(); return; }
    setSaveStatus(renameError === undefined ? 'saved' : 'error');
  };

  // Wire editor changes to autosave
  useEffect(() => {
    if (!editor) return;
    const handler = () => scheduleSave();
    editor.on('update', handler);
    return () => { editor.off('update', handler); };
  }, [editor, scheduleSave]);

  // Back online: open what could not be opened, or send a rename that could not be.
  useEffect(() => {
    const onOnline = () => {
      if (loadError) reload();
      else if (saveStatus === 'error') void save();
    };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [loadError, saveStatus, reload, save]);

  // Keyboard shortcut: Cmd/Ctrl+S
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 's') {
        e.preventDefault();
        void save();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [save]);

  const handleTitleChange = (newTitle: string) => {
    showTitle(newTitle);
    scheduleSave();
  };

  const [exporting, setExporting] = useState(false);
  const exportEpub = async () => {
    if (!editor || exporting) return;
    setExporting(true);
    try {
      const [{ proseToEpub }, { saveFile }, { sanitizeExportFilename }] = await Promise.all([
        import('../utils/epubExporter'), import('../utils/fileOps'), import('../utils/exportFilename'),
      ]);
      const name = title.trim() || t('common:untitled');
      const bytes = await proseToEpub(editor.getJSON(), {
        title: name, language: i18n.language, contentsLabel: t('treatment.contents'),
        accessibilitySummary: t('treatment.epubAccessibilitySummary'),
      });
      await saveFile(bytes, `${sanitizeExportFilename(name)}.epub`, [{ name: 'EPUB', extensions: ['epub'] }]);
    } catch (err) {
      console.error('[TreatmentEditor] EPUB export failed:', err);
      showToast(t('treatment.exportEpubFailed'), 'error');
    } finally {
      setExporting(false);
    }
  };

  // What the dialog reads: the treatment as it was when the dialog was opened.
  const [toScript, setToScript] = useState<JSONContent | null>(null);

  const isActive = (type: string, opts?: Record<string, unknown>) =>
    editor ? editor.isActive(type, opts) : false;

  return (
    <div className="treatment-editor-root">
      <div className="treatment-header">
        <button
          className="treatment-back-btn"
          onClick={handleBack}
          title={t('treatment.backToProject')}
        >
          <FaArrowLeft />
        </button>
        <input
          type="text"
          className="treatment-title-input"
          value={title}
          onChange={(e) => handleTitleChange(e.target.value)}
          readOnly={!ready}
          placeholder={t('treatment.titlePlaceholder')}
        />
        <div className="treatment-save-status">
          {saveStatus === 'saving' && t('treatment.saving')}
          {(saveStatus === 'saved' || saveStatus === 'idle') && (cloudSync
            ? t(CLOUD_STATUS_KEYS[cloudSync.state])
            : saveStatus === 'saved' && t('treatment.saved'))}
          {saveStatus === 'error' && t('treatment.saveFailed')}
        </div>
        <button
          type="button"
          className="treatment-tool-btn"
          onClick={() => editor && setToScript(editor.getJSON())}
          disabled={!ready}
          title={t('treatment.toScript.title')}
          aria-label={t('treatment.toScript.title')}
        >
          <FaFilm />
        </button>
        <button
          type="button"
          className="treatment-tool-btn"
          onClick={exportEpub}
          disabled={!ready || exporting}
          title={t('treatment.exportEpub')}
          aria-label={t('treatment.exportEpub')}
        >
          <FaBook />
        </button>
        <button
          className="treatment-save-btn"
          onClick={() => void save()}
          disabled={saveStatus === 'saving' || !ready}
          title={t('treatment.saveTitle')}
        >
          <FaSave /> {t('common:save')}
        </button>
      </div>

      {loadError && (
        <div className="save-failure-banner cloud-sync-banner" role="alert">
          <span className="save-failure-icon" aria-hidden="true">&#9888;</span>
          <span className="save-failure-text">{t('treatment.loadFailed')}: {loadError}</span>
          <button type="button" className="save-failure-btn" onClick={reload}>{t('common:retry')}</button>
        </div>
      )}
      {ready && projectId && scriptId && editor && (
        <TreatmentCloudConflict
          key={`${projectId}/${scriptId}`}
          projectId={projectId}
          scriptId={scriptId}
          state={cloudSync?.state}
          editor={editor}
          settle={(choice) => withDraft((session, draft) => session.settle(draft, choice))}
          keepAsNew={() => withDraft((session, draft) => session.keepAsNew(draft))}
          onSettled={handleSettled}
          onKept={(id) => navigate(`/project/${projectId}/treatment/${id}`,
            { replace: true, state: { from: `/project/${projectId}` } })}
        />
      )}

      {toScript && projectId && (
        <TreatmentToScriptDialog
          projectId={projectId}
          doc={toScript}
          title={title.trim() || t('common:untitled')}
          onCreated={(id) => navigate(`/project/${projectId}/edit/${id}`, { state: { from: `/project/${projectId}` } })}
          onClose={() => setToScript(null)}
        />
      )}

      <div className="treatment-toolbar">
        <Select
          className="treatment-element-select"
          value={
            isActive('heading', { level: 1 }) ? 'h1' :
            isActive('heading', { level: 2 }) ? 'h2' :
            isActive('heading', { level: 3 }) ? 'h3' :
            isActive('blockquote') ? 'blockquote' :
            'paragraph'
          }
          disabled={!ready}
          onChange={(e) => {
            if (!editor) return;
            const v = e.target.value;
            const chain = editor.chain().focus();
            if (v === 'paragraph') chain.setParagraph().run();
            else if (v === 'h1') chain.toggleHeading({ level: 1 }).run();
            else if (v === 'h2') chain.toggleHeading({ level: 2 }).run();
            else if (v === 'h3') chain.toggleHeading({ level: 3 }).run();
            else if (v === 'blockquote') chain.toggleBlockquote().run();
          }}
        >
          <option value="paragraph">{t('treatment.style.paragraph')}</option>
          <option value="h1">{t('treatment.style.h1')}</option>
          <option value="h2">{t('treatment.style.h2')}</option>
          <option value="h3">{t('treatment.style.h3')}</option>
          <option value="blockquote">{t('treatment.style.blockquote')}</option>
        </Select>
        <button
          className={`treatment-tool-btn${isActive('bold') ? ' active' : ''}`}
          onClick={() => editor?.chain().focus().toggleBold().run()}
          disabled={!ready}
          title={t('treatment.tool.bold')}
        ><FaBold /></button>
        <button
          className={`treatment-tool-btn${isActive('italic') ? ' active' : ''}`}
          onClick={() => editor?.chain().focus().toggleItalic().run()}
          disabled={!ready}
          title={t('treatment.tool.italic')}
        ><FaItalic /></button>
        <button
          className={`treatment-tool-btn${isActive('underline') ? ' active' : ''}`}
          onClick={() => editor?.chain().focus().toggleUnderline().run()}
          disabled={!ready}
          title={t('treatment.tool.underline')}
        ><FaUnderline /></button>
        <div className="treatment-tool-sep" />
        <button
          className={`treatment-tool-btn${isActive('bulletList') ? ' active' : ''}`}
          onClick={() => editor?.chain().focus().toggleBulletList().run()}
          disabled={!ready}
          title={t('treatment.tool.bulletList')}
        ><FaListUl /></button>
        <button
          className={`treatment-tool-btn${isActive('orderedList') ? ' active' : ''}`}
          onClick={() => editor?.chain().focus().toggleOrderedList().run()}
          disabled={!ready}
          title={t('treatment.tool.numberedList')}
        ><FaListOl /></button>
        <button
          className={`treatment-tool-btn${isActive('blockquote') ? ' active' : ''}`}
          onClick={() => editor?.chain().focus().toggleBlockquote().run()}
          disabled={!ready}
          title={t('treatment.tool.blockQuote')}
        ><FaQuoteLeft /></button>
      </div>

      <div className="treatment-page-container">
        <div className="treatment-page">
          {editor ? (
            <EditorContent editor={editor} />
          ) : (
            <div className="treatment-initializing">{t('treatment.initializing')}</div>
          )}
        </div>
      </div>
    </div>
  );
};

export default TreatmentEditor;
