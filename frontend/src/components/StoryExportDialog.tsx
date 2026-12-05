/**
 * File → Export → Outline… and Beat Board…
 *
 * The outline (by act, by section, or as one list of scenes) or the Beat
 * Board (column by column), previewed as the Markdown it exports, with the
 * parts to include chosen first — the writer shares only what is under
 * discussion. Saved as Markdown, or as a PDF printed by the script's own
 * exporter (utils/storyExport).
 */
import React, { useEffect, useMemo, useState } from 'react';
import type { Editor } from '@tiptap/react';
import { useTranslation } from 'react-i18next';
import { ModalOverlay } from './ModalOverlay';
import { showToast } from './Toast';
import { useEditorStore } from '../stores/editorStore';
import { docJSON } from '../hooks/useEditorTransactions';
import { sanitizeExportFilename } from '../utils/exportFilename';
import {
  beatBoardParts, numberedScenes, outlineGroupings, outlineParts, storyDocument, storyMarkdown,
  type OutlineGrouping, type StoryPart,
} from '../utils/storyExport';

export type StoryExportKind = 'outline' | 'beatBoard';

interface Props {
  editor: Editor | null;
  kind: StoryExportKind;
  onClose: () => void;
}

const StoryExportDialog: React.FC<Props> = ({ editor, kind, onClose }) => {
  const { t } = useTranslation(['story', 'common']);
  const documentTitle = useEditorStore((s) => s.documentTitle);
  const beats = useEditorStore((s) => s.beats);
  const beatColumns = useEditorStore((s) => s.beatColumns);
  // i18n-ignore: the script's own name when it has none, as every export names it
  const scriptTitle = documentTitle || 'Untitled';

  const doc = useMemo(() => (editor ? docJSON(editor.state.doc) : { type: 'doc', content: [] }), [editor]);
  const groupings = useMemo(() => outlineGroupings(doc), [doc]);
  const [grouping, setGrouping] = useState<OutlineGrouping>(groupings[0]);

  const parts = useMemo<StoryPart[]>(
    () => (kind === 'outline' ? outlineParts(doc, grouping) : beatBoardParts(beatColumns, beats, numberedScenes(doc))),
    [kind, doc, grouping, beatColumns, beats],
  );
  const [chosen, setChosen] = useState<Set<string>>(() => new Set(parts.map((p) => p.key)));
  useEffect(() => { setChosen(new Set(parts.map((p) => p.key))); }, [parts]);

  const title = kind === 'outline'
    ? t('export.outlineDocument', { title: scriptTitle })
    : t('export.beatBoardDocument', { title: scriptTitle });
  const included = parts.filter((p) => chosen.has(p.key));
  const markdown = storyMarkdown(title, included);
  const [busy, setBusy] = useState(false);

  const toggle = (key: string) => setChosen((prev) => {
    const next = new Set(prev);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    return next;
  });

  const exportAs = async (format: 'markdown' | 'pdf') => {
    setBusy(true);
    try {
      // i18n-ignore: the file name is written to disk, in the form the other exports use
      const base = `${sanitizeExportFilename(scriptTitle)} - ${kind === 'outline' ? 'Outline' : 'Beat Board'}`;
      if (format === 'markdown') {
        const { saveFile } = await import('../utils/fileOps');
        const saved = await saveFile(markdown, `${base}.md`, [{ name: 'Markdown', extensions: ['md'] }]);
        if (saved) showToast(t('export.exported', { name: `${base}.md` }), 'success');
      } else {
        const store = useEditorStore.getState();
        const { exportPDF } = await import('../utils/pdfExporter');
        const warning = await exportPDF(storyDocument(title, included), base, store.pageLayout, {
          documentTitle: scriptTitle,
          documentFont: store.fontFamily,
          includeTitlePage: false,
          showRevisionMarks: false,
          textColors: false,
        });
        if (warning) showToast(warning, 'error');
      }
    } catch (err) {
      console.error('[story export] export failed', err);
      showToast(t('export.exportFailed', { message: err instanceof Error ? err.message : String(err) }), 'error');
    } finally {
      setBusy(false);
    }
  };

  const empty = kind === 'outline'
    ? !parts.some((p) => p.blocks.some((b) => b.type === 'scene'))
    : parts.length === 0;
  const groupLabel: Record<OutlineGrouping, string> = {
    acts: t('export.groupActs'),
    sections: t('export.groupSections'),
    scenes: t('export.groupScenes'),
  };

  return (
    <ModalOverlay className="dialog-overlay" onClick={onClose}>
      <div
        className="dialog-box reports-dialog story-export-dialog"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="story-export-title"
      >
        <div className="dialog-header" id="story-export-title">
          {kind === 'outline' ? t('export.outlineTitle') : t('export.beatBoardTitle')}
        </div>
        <div className="dialog-body reports-body">
          <div className="story-export-options">
            {kind === 'outline' && groupings.length > 1 && (
              <label className="story-export-grouping">
                {t('export.groupBy')}
                <select className="dialog-input" value={grouping} onChange={(e) => setGrouping(e.target.value as OutlineGrouping)}>
                  {groupings.map((g) => <option key={g} value={g}>{groupLabel[g]}</option>)}
                </select>
              </label>
            )}
            {parts.length > 1 && (
              <fieldset className="story-export-parts">
                <legend>{t('export.partsLabel')}</legend>
                <div className="story-export-all">
                  <button type="button" onClick={() => setChosen(new Set(parts.map((p) => p.key)))}>{t('export.selectAll')}</button>
                  <button type="button" onClick={() => setChosen(new Set())}>{t('export.selectNone')}</button>
                </div>
                {parts.map((part) => (
                  <label key={part.key}>
                    <input type="checkbox" checked={chosen.has(part.key)} onChange={() => toggle(part.key)} />
                    {part.label}
                  </label>
                ))}
              </fieldset>
            )}
          </div>
          <div className="reports-preview">
            {empty ? (
              <p className="reports-empty">{kind === 'outline' ? t('export.emptyOutline') : t('export.emptyBoard')}</p>
            ) : included.length === 0 ? (
              <p className="reports-empty">{t('export.nothingChosen')}</p>
            ) : (
              <pre className="story-export-preview" aria-label={t('export.preview')} tabIndex={0}>{markdown}</pre>
            )}
          </div>
        </div>
        <div className="dialog-actions">
          <button onClick={onClose}>{t('common:close')}</button>
          <button onClick={() => { void exportAs('markdown'); }} disabled={empty || included.length === 0 || busy}>{t('export.exportMarkdown')}</button>
          <button className="dialog-primary" onClick={() => { void exportAs('pdf'); }} disabled={empty || included.length === 0 || busy}>{t('export.exportPdf')}</button>
        </div>
      </div>
    </ModalOverlay>
  );
};

export default StoryExportDialog;
