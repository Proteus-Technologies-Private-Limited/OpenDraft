/**
 * Edit → Alternates → Scene Versions…: the scenes with other versions, by
 * number, with Go To, version switching and Copy to Clipboard (utils/sceneLists).
 */
import React, { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { Editor } from '@tiptap/react';
import { ModalOverlay } from './ModalOverlay';
import { showToast } from './Toast';
import { useEditorDoc } from '../hooks/useEditorTransactions';
import { sceneListText, scenesWithVersions, type ListedScene } from '../utils/sceneLists';
import { cycleSceneAlternateTransaction } from '../editor/sceneAlternates';
import { goToPosition } from '../utils/storyPanels';

interface Props {
  editor: Editor;
  onClose: () => void;
}

const SceneVersionsDialog: React.FC<Props> = ({ editor, onClose }) => {
  const { t } = useTranslation(['dialogs', 'common', 'menu']);
  const doc = useEditorDoc(editor);
  const rows = useMemo(() => (doc ? scenesWithVersions(doc.toJSON()) : []), [doc]);
  const versionOf = (row: ListedScene) => t('sceneList.versionOf', { version: row.version, count: row.versions });

  const switchVersion = (row: ListedScene, direction: 1 | -1) => {
    const tr = cycleSceneAlternateTransaction(editor.state, headingPos(row) + 1, direction);
    if (tr) editor.view.dispatch(tr);
  };

  /** The heading's position now, from its index among the top-level nodes. */
  const headingPos = (row: ListedScene) => {
    let pos = 0;
    for (let i = 0; i < row.nodeIndex; i++) pos += editor.state.doc.child(i).nodeSize;
    return pos;
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(sceneListText(rows, versionOf));
      showToast(t('sceneList.copied'), 'success');
    } catch (err) {
      console.error('[SceneVersionsDialog] could not copy the list', err);
      showToast(t('sceneList.copyFailed'), 'error');
    }
  };

  return (
    <ModalOverlay className="dialog-overlay" onClick={onClose}>
      <div
        className="tp-editor-dialog scene-versions-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="scene-versions-title"
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: 640, width: '100%' }}
      >
        <div className="dialog-header" id="scene-versions-title">{t('sceneList.versionsTitle')}</div>
        <div className="tp-editor-body" style={{ display: 'block', padding: 20, maxHeight: '60vh', overflow: 'auto' }}>
          <p style={{ marginTop: 0 }}>{t('sceneList.versionsIntro')}</p>
          {rows.length === 0 ? (
            <p role="status">{t('sceneList.versionsEmpty', {
              path: [t('menu:edit.edit'), t('menu:edit.alternates'), t('menu:edit.addSceneAlternate')].join(' → '),
            })}</p>
          ) : (
            <table className="sp-table">
              <thead>
                <tr>
                  <th scope="col">{t('sceneList.number')}</th>
                  <th scope="col">{t('sceneList.heading')}</th>
                  <th scope="col">{t('sceneList.version')}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.nodeIndex}>
                    <td>{row.number}</td>
                    <td>
                      <button type="button" className="scene-versions-go"
                        aria-label={t('sceneList.goTo', { number: row.number })}
                        onClick={() => { goToPosition(editor, headingPos(row) + 1); onClose(); }}>
                        {row.heading}
                      </button>
                    </td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      <button type="button" className="dialog-btn" aria-label={t('sceneList.previous', { heading: row.heading })}
                        onClick={() => switchVersion(row, -1)}>‹</button>
                      {' '}{versionOf(row)}{' '}
                      <button type="button" className="dialog-btn" aria-label={t('sceneList.next', { heading: row.heading })}
                        onClick={() => switchVersion(row, 1)}>›</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        <div className="dialog-actions">
          <button onClick={copy} disabled={rows.length === 0}>{t('sceneList.copy')}</button>
          <button className="dialog-primary" onClick={onClose}>{t('common:close')}</button>
        </div>
      </div>
    </ModalOverlay>
  );
};

export default SceneVersionsDialog;
