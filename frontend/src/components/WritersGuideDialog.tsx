/**
 * A project's Writers' Guide…: the show explained to a writer new to it, as a
 * PDF or a Word document (utils/writersGuide). What is written here is kept
 * with the project as each box is left; the rest is chosen from what the
 * scripts, the Series Bible and the Season Board already hold.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { JSONContent } from '@tiptap/react';
import { useTranslation } from 'react-i18next';
import { useSeriesBible } from '../hooks/useSeriesBible';
import { formatDate } from '../i18n/format';
import type { ProjectInfo, ScriptMeta, ScriptResponse } from '../services/api';
import { wakeDeviceProjectSync } from '../services/deviceProjectSync';
import { projectApi } from '../services/projectApi';
import { tagPdfsOn } from '../stores/accessibilityStore';
import { DEFAULT_PAGE_LAYOUT } from '../stores/editorStore';
import { scriptLanguage } from '../utils/pdfDocumentInfo';
import { readSeason, type SeasonItem } from '../utils/seasonBoard';
import {
  GUIDE_FIELDS, guideCharacters, guideKept, guideProperties, guideStories, guideTexts, guideWorld, startsInGuide, writersGuide,
  type GuideField, type GuideTexts,
} from '../utils/writersGuide';
import { ModalOverlay } from './ModalOverlay';
import { characterRoleLabel } from './RelationshipMap';
import { showToast } from './Toast';

interface Props {
  project: ProjectInfo;
  /** The project's episodes in its order (utils/seriesReports, episodeScripts). */
  scripts: ScriptMeta[];
  readScript: (scriptId: string) => Promise<ScriptResponse>;
  season?: SeasonItem[];
  /** All the project's scripts, for the titles of the board's episodes. */
  titles: ScriptMeta[];
  onSaved: (project: ProjectInfo) => void;
  onClose: () => void;
}

const ROWS: Partial<Record<GuideField, number>> = { logline: 2, synopsis: 4, formula: 5, dos: 4, donts: 4 };
const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

const WritersGuideDialog: React.FC<Props> = ({ project, scripts: opened, readScript, season, titles, onSaved, onClose }) => {
  const { t, i18n } = useTranslation(['projects', 'dialogs', 'story', 'common']);
  const { t: tStory } = useTranslation('story');
  const [texts, setTexts] = useState<GuideTexts | null>(null);
  const [scripts] = useState(opened);
  const [docs, setDocs] = useState<JSONContent[] | null>(null);
  const [done, setDone] = useState(0);
  const [unread, setUnread] = useState<string[]>([]);
  const [choices, setChoices] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);

  // The project as it is saved now, which another device may have changed since the page was opened.
  const [atOpening] = useState(project);
  useEffect(() => {
    let cancelled = false;
    projectApi.getProject(atOpening.id).catch((err) => {
      console.warn('[writers guide] could not read the project again', err);
      return atOpening;
    }).then(({ properties }) => { if (!cancelled) setTexts(guideTexts(properties)); });
    return () => { cancelled = true; };
  }, [atOpening]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const read: JSONContent[] = [];
      const failed: string[] = [];
      for (const [i, meta] of scripts.entries()) {
        try {
          read.push(((await readScript(meta.id)).content ?? { type: 'doc', content: [] }) as JSONContent);
        } catch (err) {
          console.error('[writers guide] could not read', meta.title, err);
          failed.push(meta.title);
        }
        if (cancelled) return;
        setDone(i + 1);
      }
      setUnread(failed);
      setDocs(read);
    })();
    return () => { cancelled = true; };
  }, [scripts, readScript]);

  // What was typed and is not stored yet. Saves run one at a time, each made to the project as it is by then.
  const unsaved = useRef<Partial<GuideTexts>>({});
  const saving = useRef<Promise<boolean>>(Promise.resolve(true));
  const save = (): Promise<boolean> => {
    saving.current = saving.current.then(async () => {
      const sent = { ...unsaved.current };
      if (!Object.keys(sent).length) return true;
      try {
        const { properties } = await projectApi.getProject(project.id);
        const stored = await projectApi.updateProject(project.id, { properties: { ...properties, ...guideProperties(sent) } });
        if (!guideKept(sent, stored.properties)) throw new Error(t('guide.serverTooOld'));
        for (const key of GUIDE_FIELDS) if (key in sent && unsaved.current[key] === sent[key]) delete unsaved.current[key];
        wakeDeviceProjectSync(project.id);
        onSaved(stored);
        return true;
      } catch (err) {
        console.error('[writers guide] could not keep the text', err);
        showToast(t('guide.saveFailed', { message: message(err) }), 'error');
        return false;
      }
    });
    return saving.current;
  };
  const write = (key: GuideField, value: string) => {
    refused.current = false;
    unsaved.current[key] = value;
    setTexts((prev) => (prev ? { ...prev, [key]: value } : prev));
  };
  // Text that could not be kept is not thrown away the first time: the dialog stays open to try again or copy it.
  const refused = useRef(false);
  const close = async () => {
    if (refused.current || await save()) onClose();
    else refused.current = true;
  };

  const bible = useSeriesBible(project);
  const characters = useMemo(() => guideCharacters(docs ?? []), [docs]);
  const world = useMemo(() => guideWorld(bible?.entries ?? []), [bible]);
  const hasBoard = useMemo(() => readSeason(season).episodes.length > 0, [season]);
  const stories = useMemo(() => guideStories(season, titles, scripts), [season, titles, scripts]);
  const chosen = (key: string, starts = true) => choices[key] ?? starts;
  const check = (key: string, label: string, starts = true) => (
    <label key={key} className="submission-check">
      <input type="checkbox" checked={chosen(key, starts)} onChange={(e) => { const { checked } = e.target; setChoices((prev) => ({ ...prev, [key]: checked })); }} />
      {label}
    </label>
  );

  const guide = texts && writersGuide({
    title: project.name,
    author: project.properties?.author ?? '',
    genre: project.properties?.genre ?? '',
    date: formatDate(new Date(), { dateStyle: 'long' }),
    texts,
    characters: characters.filter((c) => chosen(`character:${c.key}`, startsInGuide(c))),
    world: world.filter((g) => chosen(`world:${g.key}`, g.starts)),
    stories: chosen('stories') ? stories : [],
    roleLabel: (role) => characterRoleLabel(tStory, role),
  });
  const reading = !docs || bible?.status === 'loading';

  const saveAs = async (kind: 'pdf' | 'docx') => {
    if (!guide) return;
    setBusy(true);
    try {
      void save();
      const words = (guide.lists ?? []).flatMap((l) => l.list.map((item) => item.about)).join('\n');
      const options = {
        page: { width: DEFAULT_PAGE_LAYOUT.pageWidth, height: DEFAULT_PAGE_LAYOUT.pageHeight },
        language: scriptLanguage(words) ?? i18n.language,
        rtl: i18n.dir() === 'rtl',
      };
      const [{ coveragePdf, coverageDocx }, { sanitizeExportFilename }, { saveFile }] = await Promise.all([
        import('../utils/scriptCoverageExport'), import('../utils/exportFilename'), import('../utils/fileOps'),
      ]);
      const data = kind === 'pdf'
        ? await coveragePdf(guide, { ...options, tagged: tagPdfsOn(), pageLabel: (number, total) => t('dialogs:pitch.page', { number, total }) })
        : new Uint8Array(await (await coverageDocx(guide, options)).arrayBuffer());
      const name = `${sanitizeExportFilename([project.name, t('guide.title')].join(' - '))}.${kind}`;
      // i18n-ignore: format / brand name
      const filter = kind === 'pdf' ? { name: 'PDF', extensions: ['pdf'] } : { name: 'Microsoft Word', extensions: ['docx'] };
      if (await saveFile(data, name, [filter])) showToast(t('dialogs:pitch.saved', { name }), 'success');
    } catch (err) {
      console.error('[writers guide] could not make the guide', err);
      showToast(t('guide.failed', { message: message(err) }), 'error');
    } finally {
      setBusy(false);
    }
  };

  const label: Record<GuideField, string> = {
    logline: t('dialogs:submission.summary.logline'),
    synopsis: t('dialogs:submission.summary.synopsis'),
    format: t('guide.field.format'),
    world: t('dialogs:pitch.series.world'),
    tone: t('dialogs:pitch.series.tone'),
    formula: t('guide.field.formula'),
    dos: t('guide.field.dos'),
    donts: t('guide.field.donts'),
  };
  const hint: Partial<Record<GuideField, string>> = {
    format: t('guide.hint.format'),
    world: t('dialogs:pitch.series.worldHint'),
    tone: t('dialogs:pitch.series.toneHint'),
    formula: t('guide.hint.formula'),
    dos: t('guide.hint.dos'),
    donts: t('guide.hint.donts'),
  };
  const cannotSave = !guide?.lists?.length || reading || busy;

  return (
    <ModalOverlay className="dialog-overlay" onClick={() => { void close(); }}>
      <div className="dialog-box submission-dialog" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="guide-heading">
        <div className="dialog-header" id="guide-heading">{t('guide.title')}</div>
        <div className="dialog-body submission-body">
          <p className="submission-intro">{t('guide.intro')}</p>
          {texts && (
            <div className="submission-columns">
              <section className="submission-details" aria-labelledby="guide-show">
                <h3 id="guide-show">{t('guide.show')}</h3>
                <div className="props-grid">
                  {GUIDE_FIELDS.map((key) => (
                    <div key={key} className="props-field props-field-wide">
                      <label className="props-label" htmlFor={`guide-${key}`}>{label[key]}</label>
                      <textarea id={`guide-${key}`} className="props-textarea" rows={ROWS[key] ?? 3} value={texts[key]} placeholder={hint[key]}
                        onChange={(e) => write(key, e.target.value)} onBlur={() => { void save(); }} />
                    </div>
                  ))}
                </div>
              </section>
              <section className="submission-package guide-sources" aria-labelledby="guide-characters">
                <h3 id="guide-characters">{t('dialogs:pitch.characters')}</h3>
                {!docs && <p className="submission-hint" role="status">{t('seriesReports.loading', { done, total: scripts.length })}</p>}
                {docs && characters.length === 0 && <p className="submission-hint">{t('guide.noCharacters')}</p>}
                {characters.map((c) => check(`character:${c.key}`, [c.name, characterRoleLabel(tStory, c.role)].filter(Boolean).join(' · '), startsInGuide(c)))}
                {characters.length > 0 && <p className="submission-hint">{t('guide.charactersHint')}</p>}
                {unread.length > 0 && <p className="submission-note">{t('seriesReports.leftOut', { titles: unread.join(', ') })}</p>}
                <h3>{t('guide.world')}</h3>
                {bible?.status === 'failed' && <p className="submission-note">{t('guide.worldFailed')}</p>}
                {bible?.status === 'ready' && !world.length && <p className="submission-hint">{t('guide.noWorld')}</p>}
                {world.map((g) => check(`world:${g.key}`, `${g.label} (${g.entries.length})`, g.starts))}
                {world.some((g) => !g.starts) && <p className="submission-hint">{t('guide.secretsHint')}</p>}
                <h3>{t('guide.stories')}</h3>
                {stories.length > 0 && check('stories', t('guide.includeStories'))}
                <p className="submission-hint">{hasBoard ? t('guide.fromBoard') : t('guide.noBoard')}</p>
              </section>
            </div>
          )}
        </div>
        <div className="dialog-actions">
          <button onClick={() => { void close(); }}>{t('common:close')}</button>
          <button onClick={() => { void saveAs('docx'); }} disabled={cannotSave}>{t('dialogs:coverage.saveWord')}</button>
          <button className="dialog-primary" onClick={() => { void saveAs('pdf'); }} disabled={cannotSave}>{t('dialogs:pitch.save')}</button>
        </div>
      </div>
    </ModalOverlay>
  );
};

export default WritersGuideDialog;
