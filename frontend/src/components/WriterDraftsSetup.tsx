/**
 * What the Writer Contributions report asks (hooks/useWriterContributions):
 * the earlier drafts to compare, who wrote each, and how to break it down.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, type ScriptMeta, type VersionInfo } from '../services/api';
import { useEditorStore } from '../stores/editorStore';
import { useProjectStore } from '../stores/projectStore';
import { formatDate, formatDateTime } from '../i18n/format';
import { draftRows } from '../utils/draftTree';
import { CONTRIBUTION_VIEWS, type ContributionView } from '../utils/writerContributions';
import { refOf, type WriterDraft, type WriterDrafts } from '../utils/writerDrafts';

type Source = Omit<WriterDraft, 'writer'> & {
  /** How the list of drafts to add tells it from others of the same day. */
  label?: string;
};

/** The check-ins, drafts and other scripts an earlier draft can be. */
function useSources(): { versions: Source[]; drafts: Source[]; scripts: Source[]; failed: boolean } {
  const { t } = useTranslation(['collab', 'common']);
  const projectId = useProjectStore((s) => s.currentProject?.id);
  const scriptId = useProjectStore((s) => s.currentScriptId);
  const tree = useEditorStore((s) => s.draftTree);
  const [versions, setVersions] = useState<VersionInfo[]>([]);
  const [scripts, setScripts] = useState<ScriptMeta[]>([]);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!projectId || !scriptId) return;
    let cancelled = false;
    const failure = (err: unknown) => {
      console.error('[reports] could not list the earlier drafts', err);
      if (!cancelled) setFailed(true);
    };
    api.getVersions(projectId, scriptId).then((list) => { if (!cancelled) setVersions(list); }, failure);
    api.listScripts(projectId).then((list) => { if (!cancelled) setScripts(list.filter((s) => s.id !== scriptId)); }, failure);
    return () => { cancelled = true; };
  }, [projectId, scriptId]);
  return useMemo(() => ({
    failed,
    versions: versions.map((v) => {
      const message = v.message || v.short_hash;
      return { kind: 'version', id: v.hash, name: `${message} (${formatDate(v.date)})`, label: `${message} (${formatDateTime(v.date)})` };
    }),
    drafts: tree ? draftRows(tree).filter(({ draft }) => draft.id !== tree.currentId)
      .map(({ draft }) => ({ kind: 'draft', id: draft.id, name: draft.name || t('drafts.unnamed') })) : [],
    scripts: scripts.map((s) => ({ kind: 'script', id: s.id, name: s.title || t('common:untitled') })),
  }), [versions, scripts, tree, failed, t]);
}

const WriterDraftsSetup: React.FC<{
  value: WriterDrafts;
  onChange: (next: WriterDrafts) => void;
  view: ContributionView;
  onView: (view: ContributionView) => void;
}> = ({ value, onChange, view, onView }) => {
  const { t } = useTranslation(['tools', 'messages', 'collab']);
  const { versions, drafts, scripts, failed } = useSources();
  const listed = new Set(value.drafts.map(refOf));
  const groups = [
    { label: t('authorship.checkInsTitle'), sources: versions },
    { label: t('collab:drafts.title'), sources: drafts },
    { label: t('contributions.scripts'), sources: scripts },
  ].map((g) => ({ ...g, sources: g.sources.filter((s) => !listed.has(refOf(s))) })).filter((g) => g.sources.length);
  const sources = [...versions, ...drafts, ...scripts];
  const names = [...new Set([...value.drafts.map((d) => d.writer.trim()), value.writer.trim()].filter(Boolean))];
  const setDrafts = (next: WriterDraft[]) => onChange({ ...value, drafts: next });
  const move = (from: number, to: number) => {
    const next = [...value.drafts];
    next.splice(to, 0, ...next.splice(from, 1));
    setDrafts(next);
  };
  const views: Record<ContributionView, string> = {
    writers: t('contributions.byWriter'), scenes: t('contributions.byScene'), characters: t('contributions.byCharacter'),
  };
  return (
    <div className="writer-drafts">
      <p className="reports-summary">{t('contributions.intro')}</p>
      <datalist id="writer-drafts-names">{names.map((name) => <option key={name} value={name} />)}</datalist>
      <ol className="writer-drafts-list">
        {value.drafts.map((draft, i) => (
          <li key={refOf(draft)}>
            <span className="writer-drafts-name" title={draft.name}>{draft.name}</span>
            <input type="text" list="writer-drafts-names" value={draft.writer} placeholder={t('messages:reports.contributions.columns.writer')}
              aria-label={t('messages:reports.contributions.writerOf', { draft: draft.name })}
              onChange={(e) => setDrafts(value.drafts.map((d, k) => (k === i ? { ...d, writer: e.target.value } : d)))} />
            <button type="button" disabled={i === 0} onClick={() => move(i, i - 1)}
              aria-label={t('contributions.earlier', { draft: draft.name })} title={t('contributions.earlier', { draft: draft.name })}>↑</button>
            <button type="button" disabled={i === value.drafts.length - 1} onClick={() => move(i, i + 1)}
              aria-label={t('contributions.later', { draft: draft.name })} title={t('contributions.later', { draft: draft.name })}>↓</button>
            <button type="button" onClick={() => setDrafts(value.drafts.filter((_, k) => k !== i))}
              aria-label={t('contributions.remove', { draft: draft.name })} title={t('contributions.remove', { draft: draft.name })}>×</button>
          </li>
        ))}
        <li>
          <span className="writer-drafts-name">{t('contributions.now')}</span>
          <input type="text" list="writer-drafts-names" value={value.writer} placeholder={t('messages:reports.contributions.columns.writer')}
            aria-label={t('messages:reports.contributions.writerOf', { draft: t('contributions.now') })}
            onChange={(e) => onChange({ ...value, writer: e.target.value })} />
        </li>
      </ol>
      <div className="writer-drafts-actions">
        <select value="" aria-label={t('contributions.add')} disabled={groups.length === 0}
          onChange={(e) => {
            const source = sources.find((s) => refOf(s) === e.target.value);
            if (source) setDrafts([...value.drafts, { kind: source.kind, id: source.id, name: source.name, writer: '' }]);
          }}>
          <option value="">{groups.length ? t('contributions.add') : t('contributions.noSources')}</option>
          {groups.map((g) => (
            <optgroup key={g.label} label={g.label}>
              {g.sources.map((s) => <option key={refOf(s)} value={refOf(s)}>{s.label ?? s.name}</option>)}
            </optgroup>
          ))}
        </select>
        <select value={view} aria-label={t('contributions.show')} onChange={(e) => onView(e.target.value as ContributionView)}>
          {CONTRIBUTION_VIEWS.map((v) => <option key={v} value={v}>{views[v]}</option>)}
        </select>
      </div>
      {failed && <p className="reports-error" role="alert">{t('contributions.listFailed')}</p>}
    </div>
  );
};

export default WriterDraftsSetup;
