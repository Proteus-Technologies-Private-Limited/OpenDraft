/**
 * Where one Choice or Go To of an interactive script leads, and its conditions
 * (utils/branches). Opened from the button beside the line, the right-click
 * menu, or Edit → Choice Settings.
 */
import React, { useEffect, useId, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Editor } from '@tiptap/react';
import type { Transaction } from '@tiptap/pm/state';
import { FaTimes } from 'react-icons/fa';
import { ModalOverlay } from './ModalOverlay';
import Select from './Select';
import { showToast } from './Toast';
import { linkableScenes } from '../utils/beatScenes';
import {
  BELOW, BRANCH_ATTR, branchAttr, branchKind, branchLineAt, conditionNames, linkToScene, readBranch, setBranchTransaction, typedTarget, type Condition,
} from '../utils/branches';
import { sceneLabel } from '../utils/branchesReport';
import { BlockTracker } from '../utils/followBlocks';
import { refusedByWordsLock } from '../utils/wordsLock';
import '../styles/branches.css';

const NEW = 'new';
const GONE = 'gone';

interface Props {
  editor: Editor;
  /** Position of the line. */
  pos: number;
  /** Suggest Changes is on: a link can't be suggested, so it is only shown. */
  suggesting: boolean;
  onClose: () => void;
}

const ChoiceDialog: React.FC<Props> = ({ editor, pos, suggesting, onClose }) => {
  const { t } = useTranslation(['story', 'common']);
  const id = useId();
  // The script as it was when this opened. Someone else may be writing in it
  // meanwhile, so the line and the scenes are followed until it is saved.
  const [doc] = useState(() => editor.state.doc);
  const scenes = useMemo(() => linkableScenes(doc), [doc]);
  const [places] = useState(() => new BlockTracker(doc, [pos, ...scenes.map((s) => s.pos)]));
  useEffect(() => {
    const follow = () => places.update(editor.state.doc);
    editor.on('transaction', follow);
    return () => { editor.off('transaction', follow); };
  }, [editor, places]);

  const node = doc.nodeAt(pos);
  const [opened] = useState(() => {
    const branch = readBranch(node?.attrs[BRANCH_ATTR]);
    const typed = node ? typedTarget(doc, node) : null;
    return {
      branch,
      typed,
      text: (typed ? node!.textBetween(0, typed.from) : node?.textContent ?? '').trim(),
      kind: node ? branchKind(node.type.name, node.attrs) : null,
    };
  });
  const names = useMemo(() => conditionNames(doc.toJSON()), [doc]);
  const jump = opened.kind === 'goTo';

  const [to, setTo] = useState(() => {
    const target = opened.branch.to;
    // Back from another program: offer the scene it names, to be linked again.
    if (!target && opened.typed) return String(opened.typed.scene.index);
    if (!target || target === BELOW) return target;
    const scene = scenes.find((s) => s.uid === target);
    return scene ? String(scene.index) : GONE;
  });
  const [heading, setHeading] = useState(opened.text.toUpperCase());
  const [needs, setNeeds] = useState<Condition[]>(opened.branch.needs);
  const [sets, setSets] = useState<Condition[]>(opened.branch.sets);

  const save = () => {
    // These change the script's words, not only the link: stay open, so what was entered isn't lost.
    const rewords = to === NEW || (!!opened.typed && !!to && to !== GONE);
    if (rewords && refusedByWordsLock()) return;
    places.update(editor.state.doc);
    const at = places.now(pos);
    const line = at === null ? null : branchLineAt(editor.state.doc, at);
    const scene = to && scenes[Number(to)];
    const scenePos = scene ? places.now(scene.pos) : null;
    let tr: Transaction | null = null;
    let saved = false;
    if (line !== null) {
      // A scene that is gone stays the link, so undoing its deletion brings it back.
      if (to === GONE) tr = editor.state.tr.setNodeAttribute(line, BRANCH_ATTR, branchAttr({ to: opened.branch.to, needs, sets }));
      else if (to === NEW) tr = setBranchTransaction(editor.state, line, { newHeading: heading.trim() }, { needs, sets });
      else if (!scene) tr = setBranchTransaction(editor.state, line, to === BELOW ? BELOW : null, { needs, sets });
      else if (scenePos !== null) saved = linkToScene(editor.view, line, scenePos, { needs, sets });
    }
    if (tr) {
      editor.view.dispatch(tr);
      saved = true;
    }
    // Left open when there is nothing to save it to, so what was entered isn't lost.
    if (saved) onClose();
    else showToast(t('branches.lineGone'), 'error');
  };

  const conditions = (list: Condition[], set: (next: Condition[]) => void, label: string, truths: [string, string]) => (
    <fieldset className="choice-conditions" disabled={suggesting}>
      <legend>{label}</legend>
      {list.map((condition, i) => {
        const change = (patch: Partial<Condition>) => set(list.map((c, j) => (j === i ? { ...c, ...patch } : c)));
        return (
          <div key={i} className="choice-condition">
            <input
              className="props-input" type="text" dir="auto" list={`${id}-names`} value={condition.name}
              placeholder={t('branches.conditionExample')} aria-label={t('branches.condition')}
              onChange={(e) => change({ name: e.target.value })}
            />
            <Select className="sp-select" value={condition.is ? 'yes' : 'no'} aria-label={label} disabled={suggesting}
              onChange={(e) => change({ is: e.target.value === 'yes' })}>
              <option value="yes">{truths[0]}</option>
              <option value="no">{truths[1]}</option>
            </Select>
            <button type="button" className="choice-remove" title={t('common:remove')}
              aria-label={`${t('common:remove')} ${condition.name}`.trim()} onClick={() => set(list.filter((_, j) => j !== i))}>
              <FaTimes />
            </button>
          </div>
        );
      })}
      <button type="button" className="choice-add" onClick={() => set([...list, { name: '', is: true }])}>{t('branches.addCondition')}</button>
    </fieldset>
  );

  return (
    <ModalOverlay className="dialog-overlay" onClick={onClose}>
      <div className="dialog-box choice-dialog" role="dialog" aria-modal="true" aria-labelledby={`${id}-title`} onClick={(e) => e.stopPropagation()}>
        <div className="dialog-header" id={`${id}-title`}>{jump ? t('branches.goToTitle') : t('branches.choiceTitle')}</div>
        <div className="dialog-body choice-body">
          {opened.text && <p className="choice-text" dir="auto">{opened.text}</p>}
          {suggesting && <p role="status">{t('branches.suggesting')}</p>}
          <div className="choice-field">
            <label htmlFor={`${id}-to`}>{t('branches.goesTo')}</label>
            <Select id={`${id}-to`} className="sp-select" value={to} disabled={suggesting} onChange={(e) => setTo(e.target.value)}>
              <option value="">{t('branches.notLinked')}</option>
              {to === GONE && <option value={GONE}>{t('branches.sceneGone')}</option>}
              {!jump && <option value={BELOW}>{t('branches.below')}</option>}
              <option value={NEW}>{t('branches.newScene')}</option>
              {scenes.map((scene) => <option key={scene.index} value={String(scene.index)}>{sceneLabel(scene)}</option>)}
            </Select>
          </div>
          {to === NEW && (
            <div className="choice-field">
              <label htmlFor={`${id}-heading`}>{t('branches.newHeading')}</label>
              <input id={`${id}-heading`} className="props-input" type="text" dir="auto" value={heading} onChange={(e) => setHeading(e.target.value)} />
              <p className="choice-hint">{t('branches.newSceneHint')}</p>
            </div>
          )}
          {conditions(needs, setNeeds, jump ? t('branches.onlyWhen') : t('branches.offeredWhen'), [t('branches.isTrue'), t('branches.isNotTrue')])}
          {conditions(sets, setSets, jump ? t('branches.goingMakes') : t('branches.choosingMakes'), [t('branches.true'), t('branches.notTrue')])}
          <p className="choice-hint">{t('branches.conditionsHint')}</p>
          <datalist id={`${id}-names`}>{names.map((name) => <option key={name} value={name} />)}</datalist>
        </div>
        <div className="dialog-actions">
          <button type="button" onClick={onClose}>{suggesting ? t('common:close') : t('common:cancel')}</button>
          {!suggesting && (
            <button type="button" className="dialog-primary" onClick={save} disabled={to === NEW && !heading.trim()}>{t('common:save')}</button>
          )}
        </div>
      </div>
    </ModalOverlay>
  );
};

export default ChoiceDialog;
