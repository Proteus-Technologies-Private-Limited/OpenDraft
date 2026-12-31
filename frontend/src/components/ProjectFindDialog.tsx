/**
 * Find in Every Script…: the words of every screenplay in a project searched
 * at once, the hits listed under each script in the project's order. Choosing
 * one opens its script there, with Find & Replace on the same search.
 *
 * The scripts are read when the dialog opens, one at a time, and searched as
 * they arrive. It only reads: replacing stays in each script.
 */
import React, { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { JSONContent } from '@tiptap/react';
import { ModalOverlay } from './ModalOverlay';
import { elementLabel } from '../editor/elementLabels';
import { formatNumber } from '../i18n/format';
import type { ScriptMeta } from '../services/api';
import { useProjectFindStore, type FindLanding } from '../stores/projectFindStore';
import { findInLines, scriptLines, type FindHit, type FindQuery, type ScriptLine } from '../utils/projectFind';
import { episodeScripts } from '../utils/seriesReports';

interface Props {
  projectId: string;
  listScripts: () => Promise<ScriptMeta[]>;
  readScript: (scriptId: string) => Promise<{ content?: unknown }>;
  /** The script open in the editor, searched as it is there. */
  openScript?: { id: string; read: () => JSONContent };
  /** Hosting a live session: opening another script takes everyone in it there, so that is asked first. */
  movesEveryone?: boolean;
  /** Go to a script. The hit goes into the store once the script is sure to open, so none waits for one the writer called off. */
  onOpen: (script: ScriptMeta, landing: FindLanding) => void;
  onClose: () => void;
}

interface Read {
  meta: ScriptMeta;
  lines: ScriptLine[];
}

/** Hits listed under each script before the writer asks for the rest. */
const SHOWN = 50;
/** Text shown on either side of a match. */
const AROUND = 60;

const NO_QUERY: FindQuery = { term: '', matchCase: false, wholeWord: false };

const ProjectFindDialog: React.FC<Props> = ({ projectId, listScripts, readScript, openScript, movesEveryone, onOpen, onClose }) => {
  const { t } = useTranslation(['tools', 'projects', 'common']);
  const [query, setQuery] = useState<FindQuery>(() => useProjectFindStore.getState().queries[projectId] ?? NO_QUERY);
  const [read, setRead] = useState<Read[]>([]);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [unread, setUnread] = useState<string[]>([]);
  const [failed, setFailed] = useState(false);
  const [whole, setWhole] = useState<ReadonlySet<string>>(new Set());
  const [asking, setAsking] = useState<{ meta: ScriptMeta; hit: FindHit } | null>(null);
  const input = useRef<HTMLInputElement>(null);
  // The sources as they were when the dialog opened: it reads once.
  const [sources] = useState({ listScripts, readScript, openScript });

  useEffect(() => { input.current?.select(); }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      let scripts: ScriptMeta[];
      try {
        scripts = episodeScripts(await sources.listScripts());
      } catch (err) {
        console.error('[find in every script] could not list the scripts', err);
        if (!cancelled) setFailed(true);
        return;
      }
      if (cancelled) return;
      setRead([]);
      setUnread([]);
      setProgress({ done: 0, total: scripts.length });
      for (const [i, meta] of scripts.entries()) {
        try {
          const content = meta.id === sources.openScript?.id ? sources.openScript.read() : (await sources.readScript(meta.id)).content;
          if (cancelled) return;
          const lines = scriptLines(content as JSONContent | null);
          setRead((prev) => [...prev, { meta, lines }]);
        } catch (err) {
          console.error('[find in every script] could not read', meta.title, err);
          if (cancelled) return;
          setUnread((prev) => [...prev, meta.title]);
        }
        setProgress({ done: i + 1, total: scripts.length });
      }
    })();
    return () => { cancelled = true; };
  }, [sources]);

  const asked = useDeferredValue(query);
  const found = useMemo(
    () => (asked.term.trim() ? read.map(({ meta, lines }) => ({ meta, hits: findInLines(lines, asked) })).filter((s) => s.hits.length > 0) : []),
    [read, asked],
  );
  const total = found.reduce((n, s) => n + s.hits.length, 0);
  const reading = !failed && (!progress || progress.done < progress.total);

  const open = (meta: ScriptMeta, hit: FindHit) => {
    useProjectFindStore.getState().setQuery(projectId, asked);
    onClose();
    onOpen(meta, { ...asked, index: hit.index, text: hit.line.text, offset: hit.offset, scriptId: meta.id, ready: false });
  };

  const choose = (meta: ScriptMeta, hit: FindHit) => {
    if (movesEveryone && meta.id !== openScript?.id) setAsking({ meta, hit });
    else open(meta, hit);
  };

  const close = () => {
    useProjectFindStore.getState().setQuery(projectId, query);
    onClose();
  };

  const hitButton = (meta: ScriptMeta, hit: FindHit) => {
    const { line, offset } = hit;
    const end = offset + asked.term.length;
    const from = Math.max(0, offset - AROUND);
    const kind = line.customLabel ?? elementLabel(line.element);
    return (
      <li key={hit.index}>
        <button type="button" className="project-find-hit" onClick={() => choose(meta, hit)}>
          <span className="project-find-where">
            {[line.element === 'sceneHeading' ? '' : line.scene, line.speaker && line.element !== 'character' ? `${line.speaker}, ${kind}` : kind].filter(Boolean).join(' · ')}
          </span>
          <span className="project-find-text">
            {from > 0 && '…'}{line.text.slice(from, offset)}
            <mark>{line.text.slice(offset, end)}</mark>
            {line.text.slice(end, end + AROUND)}{end + AROUND < line.text.length && '…'}
          </span>
        </button>
      </li>
    );
  };

  return (
    <>
      <ModalOverlay className="dialog-overlay" onClick={close}>
        <div
          className="dialog-box project-find-dialog"
          role="dialog"
          aria-modal="true"
          aria-labelledby="project-find-title"
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } }}
        >
          <div className="dialog-header" id="project-find-title">{t('projectFind.title')}</div>
          <div className="dialog-body project-find-body">
            <input
              ref={input}
              type="text"
              className="props-input"
              value={query.term}
              onChange={(e) => { setQuery({ ...query, term: e.target.value }); setWhole(new Set()); }}
              aria-label={t('search.findText')}
              placeholder={t('search.findPlaceholder')}
              autoComplete="off"
              spellCheck={false}
              autoFocus
            />
            <div className="search-options">
              <label className="search-checkbox">
                <input type="checkbox" checked={query.matchCase} onChange={(e) => setQuery({ ...query, matchCase: e.target.checked })} />
                {t('search.matchCase')}
              </label>
              <label className="search-checkbox">
                <input type="checkbox" checked={query.wholeWord} onChange={(e) => setQuery({ ...query, wholeWord: e.target.checked })} />
                {t('search.wholeWord')}
              </label>
            </div>
            <p className="project-find-note" role="status">
              {failed ? t('projectFind.listFailed')
                : reading ? t('projects:projectRename.loading', { done: progress?.done ?? 0, total: progress?.total ?? 0 })
                  : !asked.term.trim() ? t('projectFind.intro')
                    : total === 0 ? t('projects:projectRename.none')
                      : t('projectFind.summary', { matches: formatNumber(total), scripts: formatNumber(found.length) })}
            </p>
            {unread.length > 0 && <p className="project-find-note">{t('projects:projectRename.unread', { titles: unread.join(', ') })}</p>}
            {found.length > 0 && (
              <div className="project-find-results">
                {found.map(({ meta, hits }) => (
                  <section key={meta.id} aria-label={meta.title}>
                    <h3>{meta.title}<span>{formatNumber(hits.length)}</span></h3>
                    <ul>{(whole.has(meta.id) ? hits : hits.slice(0, SHOWN)).map((hit) => hitButton(meta, hit))}</ul>
                    {!whole.has(meta.id) && hits.length > SHOWN && (
                      <button type="button" className="project-find-more" onClick={() => setWhole(new Set([...whole, meta.id]))}>
                        {t('projectFind.showAll', { total: formatNumber(hits.length) })}
                      </button>
                    )}
                  </section>
                ))}
              </div>
            )}
          </div>
          <div className="dialog-actions">
            <button onClick={close}>{t('common:close')}</button>
          </div>
        </div>
      </ModalOverlay>
      {asking && (
        <ModalOverlay className="dialog-overlay" onClick={() => setAsking(null)}>
          <div
            className="dialog-box"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="project-find-ask-title"
            aria-describedby="project-find-ask"
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setAsking(null); } }}
          >
            <div className="dialog-header" id="project-find-ask-title">{asking.meta.title}</div>
            <div className="dialog-body"><p id="project-find-ask">{t('projectFind.moveEveryone', { title: asking.meta.title })}</p></div>
            <div className="dialog-actions">
              <button autoFocus onClick={() => setAsking(null)}>{t('common:cancel')}</button>
              <button className="dialog-primary" onClick={() => open(asking.meta, asking.hit)}>{t('common:open')}</button>
            </div>
          </div>
        </ModalOverlay>
      )}
    </>
  );
};

export default ProjectFindDialog;
