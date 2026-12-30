/**
 * Turn into Script, in the treatment editor: shows the acts and scenes found in
 * the treatment and makes a new script of them in the same project (see
 * utils/treatmentToScript). The treatment is only read.
 */
import React, { useEffect, useId, useMemo, useState } from 'react';
import type { JSONContent } from '@tiptap/core';
import { useTranslation } from 'react-i18next';
import { ModalOverlay } from './ModalOverlay';
import Select from './Select';
import { api, ApiError } from '../services/api';
import { cloudApi } from '../services/cloudApi';
import { ensureTemplatesLoaded, findTemplate, useFormattingTemplateStore } from '../stores/formattingTemplateStore';
import { INDUSTRY_STANDARD_ID, type FormattingTemplate } from '../stores/formattingTypes';
import { useProjectStore } from '../stores/projectStore';
import { useSettingsStore } from '../stores/settingsStore';
import { templateName } from '../utils/templateLabels';
import { hasSceneLines, newScriptContent, readOutline } from '../utils/treatmentToScript';

interface Props {
  projectId: string;
  doc: JSONContent;
  title: string;
  onCreated: (scriptId: string) => void;
  onClose: () => void;
}

const TreatmentToScriptDialog: React.FC<Props> = ({ projectId, doc, title, onCreated, onClose }) => {
  const { t } = useTranslation(['story', 'dialogs', 'common']);
  const id = useId();
  const [name, setName] = useState(title);
  const [headingsAreScenes, setHeadingsAreScenes] = useState(() => !hasSceneLines(doc));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  // The writer's own templates arrive after the app has started.
  useEffect(() => { void ensureTemplatesLoaded(); }, []);
  const templates = useFormattingTemplateStore((s) => s.templates);
  const enabled = useSettingsStore((s) => s.enabledScriptFormats);
  const preferred = useSettingsStore((s) => s.defaultScriptFormat);
  const formats = useMemo(() => {
    const found = enabled.map(findTemplate).filter((f): f is FormattingTemplate => f !== null);
    return found.length ? found : [findTemplate(INDUSTRY_STANDARD_ID)!];
    // eslint-disable-next-line react-hooks/exhaustive-deps -- findTemplate reads the templates from the store
  }, [enabled, templates]);
  const [picked, setPicked] = useState<string | null>(preferred);
  const format = formats.find((f) => f.id === picked) ?? formats[0];

  const parts = useMemo(() => readOutline(doc, { headingsAreScenes }), [doc, headingsAreScenes]);
  const shown = parts.filter((part) => part.kind === 'act' || part.kind === 'scene' || part.kind === 'section');
  const acts = parts.filter((part) => part.kind === 'act').length;
  const scenes = parts.filter((part) => part.kind === 'scene').length;

  const close = () => { if (!busy) onClose(); };
  const create = async () => {
    setBusy(true);
    setProblem('');
    try {
      const store = useProjectStore.getState();
      const cloud = store.isCloudProject(projectId);
      const created = await (cloud ? cloudApi : api).createScript(projectId, {
        title: name.trim(), content: newScriptContent(parts, format),
      });
      if (cloud) store.markCloudScript(projectId, created.meta.id);
      onCreated(created.meta.id);
    } catch (err) {
      console.error('[treatment to script] could not make the script', err);
      setBusy(false);
      // The API layer has already told the writer about these.
      if (err instanceof ApiError && err.handled) return;
      setProblem(t('treatment.toScript.failed', { message: err instanceof Error ? err.message : String(err) }));
    }
  };

  return (
    <ModalOverlay className="dialog-overlay" onClick={close}>
      <div
        className="dialog-box pdf-export-dialog"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-title`}
      >
        <div className="dialog-header" id={`${id}-title`}>{t('treatment.toScript.title')}</div>
        <div className="dialog-body pdf-export-body">
          <p className="pdf-export-hint">{t('treatment.toScript.intro')}</p>
          <div className="pdf-export-field">
            <label htmlFor={`${id}-name`}>{t('dialogs:submission.field.title')}</label>
            <input id={`${id}-name`} type="text" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="pdf-export-field">
            <label htmlFor={`${id}-format`}>{t('dialogs:coverage.format')}</label>
            <Select id={`${id}-format`} value={format.id} onChange={(e) => setPicked(e.target.value)}>
              {formats.map((f) => <option key={f.id} value={f.id}>{templateName(f)}</option>)}
            </Select>
          </div>
          <label className="pdf-export-check">
            <input type="checkbox" checked={headingsAreScenes} onChange={(e) => setHeadingsAreScenes(e.target.checked)} />
            <span>{t('treatment.toScript.headingsAreScenes')}</span>
          </label>
          {scenes + acts > 0 ? (
            <div className="pdf-export-section">
              <div className="pdf-export-label" role="status">
                {[acts > 0 && t('navigator.actCount', { count: acts }), t('timeline.sceneCount', { count: scenes })]
                  .filter(Boolean).join(' · ')}
              </div>
              <ul className="treatment-script-parts" tabIndex={0} aria-label={t('treatment.toScript.preview')}>
                {shown.map((part, i) => (
                  <li key={i} className={`is-${part.kind}`}>
                    <span dir="auto">{part.heading}</span>
                    {part.lines.length > 0 && <small dir="auto">{part.lines.join(' ')}</small>}
                  </li>
                ))}
              </ul>
            </div>
          ) : <p className="pdf-export-empty" role="status">{t('treatment.toScript.empty')}</p>}
          {problem && <p className="pdf-export-hint" role="alert">{problem}</p>}
        </div>
        <div className="dialog-actions">
          <button type="button" onClick={close} disabled={busy}>{t('common:cancel')}</button>
          <button
            type="button"
            className="dialog-primary"
            onClick={() => void create()}
            disabled={busy || !name.trim() || scenes + acts === 0}
          >
            {t('treatment.toScript.create')}
          </button>
        </div>
      </div>
    </ModalOverlay>
  );
};

export default TreatmentToScriptDialog;
