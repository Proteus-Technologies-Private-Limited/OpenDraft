/**
 * Edit → Alternates → Scene Versions… and Tools → Production → Omitted
 * Scenes…: the scenes with other versions, or the omitted ones, by number,
 * with Go To, version switching and Copy to Clipboard (utils/sceneLists).
 */
import React from 'react';
import { useTranslation } from 'react-i18next';
import type { Editor } from '@tiptap/react';
import { ModalOverlay } from './ModalOverlay';
import { showToast } from './Toast';
import { useEditorDoc } from '../hooks/useEditorTransactions';
import { omittedScenes, sceneListText, scenesWithVersions, type ListedScene } from '../utils/sceneLists';
import { cycleSceneAlternateTransaction } from '../editor/sceneAlternates';
import { goToPosition } from '../utils/storyPanels';

interface Props {
  editor: Editor;
  kind: 'versions' | 'omitted';
  onClose: () => void;
}

const SceneListDialog: React.FC<Props> = ({ editor, kind, onClose }) => {
  const { t } = useTranslation(['dialogs', 'common', 'menu']);
  const doc = useEditorDoc(editor);
  const rows = doc ? (kind === 'versions' ? scenesWithVersions(doc) : omittedScenes(doc)) : [];
  const versionOf = (row: ListedScene) => t('sceneList.versionOf', { version: row.version, count: row.versions });

  const switchVersion = (row: ListedScene, direction: 1 | -1) => {
    const tr = cycleSceneAlternateTransaction(editor.state, row.pos + 1, direction);
    if (tr) editor.view.dispatch(tr);
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(sceneListText(rows, kind === 'versions' ? versionOf : undefined));
      showToast(t('sceneList.copied'), 'success');
    } catch (err) {
      console.error('[SceneListDialog] could not copy the list', err);
      showToast(t('sceneList.copyFailed'), 'error');
    }
  };

  const title = kind === 'versions' ? t('sceneList.versionsTitle') : t('sceneList.omittedTitle');
  return (
    <ModalOverlay className="dialog-overlay" onClick={onClose}>
      <div
        className="tp-editor-dialog scene-list-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="scene-list-title"
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: 640, width: '100%' }}
      >
        <div className="dialog-header" id="scene-list-title">{title}</div>
        <div className="tp-editor-body" style={{ display: 'block', padding: 20, maxHeight: '60vh', overflow: 'auto' }}>
          <p style={{ marginTop: 0 }}>{kind === 'versions'
            ? t('sceneList.versionsIntro')
            : t('sceneList.omittedIntro', { command: t('menu:tools.omitScene') })}</p>
          {rows.length === 0 ? (
            <p role="status">{kind === 'versions'
              ? t('sceneList.versionsEmpty', { path: [t('menu:edit.edit'), t('menu:edit.alternates'), t('menu:edit.addSceneAlternate')].join(' → ') })
              : t('sceneList.omittedEmpty')}</p>
          ) : (
            <table className="sp-table">
              <thead>
                <tr>
                  <th scope="col">{t('sceneList.number')}</th>
                  <th scope="col">{t('sceneList.heading')}</th>
                  {kind === 'versions' && <th scope="col">{t('sceneList.version')}</th>}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.pos}>
                    <td>{row.number}</td>
                    <td>
                      <button type="button" className="scene-list-go"
                        aria-label={t('sceneList.goTo', { number: row.number })}
                        onClick={() => { goToPosition(editor, row.pos + 1); onClose(); }}>
                        {row.heading}
                      </button>
                    </td>
                    {kind === 'versions' && (
                      <td style={{ whiteSpace: 'nowrap' }}>
                        <button type="button" className="dialog-btn" aria-label={t('sceneList.previous', { heading: row.heading })}
                          onClick={() => switchVersion(row, -1)}>‹</button>
                        {' '}{versionOf(row)}{' '}
                        <button type="button" className="dialog-btn" aria-label={t('sceneList.next', { heading: row.heading })}
                          onClick={() => switchVersion(row, 1)}>›</button>
                      </td>
                    )}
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

export default SceneListDialog;
