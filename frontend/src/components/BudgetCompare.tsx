/**
 * What the budget is compared with (BudgetDialog → Compare): a checkpoint of
 * this script, another script of the project, or an .odraft file.
 */
import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, type ScriptMeta, type VersionInfo } from '../services/api';
import { useProjectStore } from '../stores/projectStore';
import { formatDateTime } from '../i18n/format';
import { savedBudget, type OtherBudget } from '../utils/budgetCompare';
import type { SeriesScript } from '../utils/seriesBudget';

const versionName = (v: VersionInfo) => [formatDateTime(v.date), v.message].filter(Boolean).join(' · ');

/** The budget compared with, and its entry in the list; empty for a file. */
export type PickedBudget = OtherBudget & { choice: string };

export const BudgetCompare: React.FC<{
  other: PickedBudget | null;
  onPick: (other: PickedBudget | null) => void;
  /** The project's scripts, the open one as it is now: their schedules can have each other's scenes. */
  series: readonly SeriesScript[];
}> = ({ other, onPick, series }) => {
  const { t } = useTranslation(['tools']);
  const projectId = useProjectStore((s) => s.currentProject?.id);
  const scriptId = useProjectStore((s) => s.currentScriptId);
  const [versions, setVersions] = useState<VersionInfo[]>([]);
  const [scripts, setScripts] = useState<ScriptMeta[]>([]);
  const [message, setMessage] = useState('');
  // The last choice made: a slower read of an earlier one must not replace it.
  const reading = useRef(0);

  useEffect(() => {
    if (!projectId) return;
    let cancelled = false;
    const failed = (err: unknown) => console.warn('[budget] could not list the budgets to compare with', err);
    if (scriptId) api.getVersions(projectId, scriptId).then((list) => { if (!cancelled) setVersions(list); }).catch(failed);
    api.listScripts(projectId).then((list) => { if (!cancelled) setScripts(list.filter((s) => s.id !== scriptId)); }).catch(failed);
    return () => { cancelled = true; };
  }, [projectId, scriptId]);

  /** Read a script's budget; `read` gives null when the writer picked nothing. */
  const pick = async (choice: string, read: () => Promise<{ name: string; content: Record<string, unknown> | null; scriptId?: string } | null>) => {
    const turn = ++reading.current;
    try {
      const found = await read();
      if (turn !== reading.current || !found) return;
      const next = savedBudget(found.content, found.name, found.scriptId
        ? { scriptId: found.scriptId, others: series.filter((s) => s.scriptId !== found.scriptId) } : undefined);
      setMessage(next ? '' : t('budget.noBudget', { name: found.name }));
      onPick(next && { ...next, choice });
    } catch (err) {
      console.error('[budget] could not read the budget to compare with', err);
      if (turn !== reading.current) return;
      setMessage(t('budget.compareFailed'));
      onPick(null);
    }
  };

  const choose = (choice: string) => {
    if (!projectId || !choice) return;
    const [kind, id] = [choice.slice(0, 1), choice.slice(1)];
    void pick(choice, async () => {
      if (kind === 'v') {
        const version = versions.find((v) => v.hash === id);
        if (!version || !scriptId) return null;
        return { name: versionName(version), content: (await api.getScriptAtVersion(projectId, id, scriptId)).content, scriptId };
      }
      const script = await api.getScript(projectId, id);
      return { name: script.meta.title, content: script.content, scriptId: id };
    });
  };
  const chooseFile = () => void pick('', async () => {
    const [{ openFileBytes }, { parseScreenplayImport }] = await Promise.all([import('../utils/fileOps'), import('../utils/importScreenplay')]);
    const file = await openFileBytes([{ name: 'OpenDraft', extensions: ['odraft'] }]);
    if (!file) return null;
    const { doc, metadata } = await parseScreenplayImport(file.name, new TextDecoder().decode(file.content), { hydrateStores: false });
    return { name: file.name, content: { ...(doc as Record<string, unknown>), ...metadata } };
  });

  return (
    <>
      <div className="budget-fields">
        {versions.length + scripts.length > 0 && (
          <label className="budget-field-name">{t('budget.compareWith')}
            <select value={other?.choice ?? ''} onChange={(e) => choose(e.target.value)}>
              <option value="" disabled>{t('budget.choose')}</option>
              {versions.length > 0 && (
                <optgroup label={t('budget.checkpoints')}>
                  {versions.map((v) => <option key={v.hash} value={`v${v.hash}`}>{versionName(v)}</option>)}
                </optgroup>
              )}
              {scripts.length > 0 && (
                <optgroup label={t('budget.otherScripts')}>
                  {scripts.map((s) => <option key={s.id} value={`s${s.id}`}>{s.title}</option>)}
                </optgroup>
              )}
            </select>
          </label>
        )}
        <button type="button" className="dialog-btn" onClick={chooseFile}>{t('budget.chooseFile')}</button>
      </div>
      <p className="budget-message" role="status">{message || (!other && t('budget.compareIntro'))}</p>
    </>
  );
};
