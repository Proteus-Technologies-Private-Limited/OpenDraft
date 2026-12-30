/**
 * Tools → Character Arcs…
 *
 * The script's scenes against its characters: in each cell, where that
 * character stands in that scene — their state or goal — kept with the
 * scene's details (utils/characterArcs). Under it, buttons mark what the scene
 * tests: the character's want, need or contradiction. A cell is shaded where the character
 * speaks or is listed in the scene. The same notes are a report (Reports).
 */
import React, { useEffect, useMemo, useState } from 'react';
import type { Editor } from '@tiptap/react';
import { useTranslation } from 'react-i18next';
import { ModalOverlay } from './ModalOverlay';
import { useEditorStore } from '../stores/editorStore';
import { useSuggestModeStore } from '../stores/suggestModeStore';
import { characterArcGrid } from '../utils/characterArcs';
import { activeTimingOptions } from '../utils/scriptTiming';
import { withArc, withTest, type SceneDetails } from '../utils/sceneDetails';
import { characterKey, topLevelPos } from '../utils/nodeText';
import { plainText } from '../utils/scriptReports';
import { writeSceneDetails } from '../utils/storyPanels';
import DesireMarks from './DesireMarks';
import { showToast } from './Toast';

interface Props {
  editor: Editor | null;
  onClose: () => void;
}

/** How many characters the grid starts with: the ones in the most scenes. */
const FIRST_SHOWN = 6;

const CharacterArcsDialog: React.FC<Props> = ({ editor, onClose }) => {
  const { t } = useTranslation(['story', 'common']);
  const profiles = useEditorStore((s) => s.characterProfiles);
  const pageLayout = useEditorStore((s) => s.pageLayout);
  const [version, setVersion] = useState(0);
  const suggesting = useSuggestModeStore((s) => s.suggesting);
  const readOnly = !!editor && !editor.isEditable;
  const editable = !!editor && !readOnly && !suggesting;

  useEffect(() => {
    if (!editor) return;
    const bump = () => setVersion((v) => v + 1);
    editor.on('update', bump);
    return () => { editor.off('update', bump); };
  }, [editor]);

  const grid = useMemo(
    () => characterArcGrid(editor ? editor.getJSON() : { type: 'doc', content: [] }, profiles, activeTimingOptions(pageLayout)),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- version stands for the document
    [editor, profiles, pageLayout, version],
  );
  const [shown, setShown] = useState<string[] | null>(null);
  const columns = shown ?? grid.characters.slice(0, FIRST_SHOWN);
  const toggle = (name: string) => setShown(columns.includes(name)
    ? columns.filter((c) => c !== name)
    : grid.characters.filter((c) => c === name || columns.includes(c)));

  const save = (nodeIndex: number, change: (d: SceneDetails) => SceneDetails) => {
    if (!editor || editor.isDestroyed || !editor.isEditable || useSuggestModeStore.getState().suggesting) return;
    const pos = topLevelPos(editor.state.doc, nodeIndex);
    if (pos === null) return;
    try {
      writeSceneDetails(editor, pos, change);
    } catch (err) {
      console.error('[CharacterArcs] could not save the scene', err);
      showToast(t('characterArcs.saveFailed'), 'error');
    }
  };

  return (
    <ModalOverlay className="dialog-overlay" onClick={onClose}>
      <div
        className="dialog-box character-arcs-dialog"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="character-arcs-title"
      >
        <div className="dialog-header" id="character-arcs-title">{t('characterArcs.title')}</div>
        <div className="dialog-body character-arcs-body">
          <p className="character-arcs-intro">{t('characterArcs.intro')} {t('characterArcs.testsIntro')}</p>
          {readOnly && <p className="story-tool-note">{t('storyTools.readOnly')}</p>}
          {!readOnly && suggesting && <p className="story-tool-note">{t('storyTools.suggesting')}</p>}
          {grid.characters.length > 0 && (
            <div className="character-arcs-pick" role="group" aria-label={t('characterArcs.characters')}>
              {grid.characters.map((name) => (
                <button
                  key={name}
                  type="button"
                  className={`character-arcs-chip${columns.includes(name) ? ' on' : ''}`}
                  aria-pressed={columns.includes(name)}
                  onClick={() => toggle(name)}
                >
                  {name}
                </button>
              ))}
            </div>
          )}
          {grid.scenes.length === 0 || columns.length === 0 ? (
            <p className="reports-empty">{grid.scenes.length === 0 ? t('characterArcs.noScenes') : t('characterArcs.noCharacters')}</p>
          ) : (
            <div className="character-arcs-wrap">
              <table className="character-arcs-table">
                <thead>
                  <tr>
                    <th scope="col">{t('characterArcs.scene')}</th>
                    {columns.map((name) => {
                      const arc = plainText(profiles.find((p) => characterKey(p.name) === name)?.arc ?? '');
                      return <th key={name} scope="col" title={arc || undefined}>{name}</th>;
                    })}
                  </tr>
                </thead>
                <tbody>
                  {grid.scenes.map((scene) => (
                    <tr key={scene.nodeIndex}>
                      <th scope="row">
                        <span className="character-arcs-num">{scene.number}</span>
                        <span className="character-arcs-heading">{scene.heading}</span>
                      </th>
                      {columns.map((name) => (
                        <td key={name} className={scene.inScene.has(name) ? 'in-scene' : undefined}>
                          <textarea
                            key={`${scene.nodeIndex}-${name}-${scene.arcs[name] ?? ''}`}
                            defaultValue={scene.arcs[name] ?? ''}
                            rows={2}
                            readOnly={!editable}
                            aria-label={t('characterArcs.cell', { character: name, scene: scene.number })}
                            onBlur={(e) => { const note = e.target.value.trim(); save(scene.nodeIndex, (d) => withArc(d, name, note)); }}
                          />
                          <DesireMarks
                            character={name}
                            profile={profiles.find((p) => characterKey(p.name) === name)}
                            scene={scene.number}
                            marked={scene.tests[name] ?? []}
                            disabled={!editable}
                            onToggle={(kind, on) => save(scene.nodeIndex, (d) => withTest(d, name, kind, on))}
                          />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
        <div className="dialog-actions">
          <button type="button" className="dialog-primary" onClick={onClose}>{t('common:close')}</button>
        </div>
      </div>
    </ModalOverlay>
  );
};

export default CharacterArcsDialog;
