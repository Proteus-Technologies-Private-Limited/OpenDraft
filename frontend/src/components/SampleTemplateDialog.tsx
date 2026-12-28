/**
 * What was read from a sample script, for the writer to correct before it
 * becomes a template: its acts, page breaks, scene numbers, header and footer.
 * Opened from the template manager's From a Sample Script button. The reading
 * itself is in utils/sampleTemplate.
 */
import React, { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FaPlus } from 'react-icons/fa';
import { ModalOverlay } from './ModalOverlay';
import Select from './Select';
import { DEFAULT_FOOTER_CONTENT, DEFAULT_HEADER_CONTENT, type HeaderFooterContent } from '../stores/editorStore';
import { findTemplate, SYSTEM_TEMPLATE_LIST } from '../stores/formattingTemplateStore';
import type { FormattingTemplate } from '../stores/formattingTypes';
import { INDUSTRY_STANDARD_TEMPLATE } from '../stores/industryStandardTemplate';
import { sampleTemplate, type SampleLayout, type SampleSceneNumbering } from '../utils/sampleTemplate';
import { defaultActName } from '../utils/scriptStructure';
import { templateName } from '../utils/templateLabels';

const OWN = '__sample_own__';

interface SampleTemplateDialogProps {
  fileName: string;
  sample: SampleLayout;
  onCreate: (template: Partial<FormattingTemplate>) => void;
  onCancel: () => void;
}

const SampleTemplateDialog: React.FC<SampleTemplateDialogProps> = ({ fileName, sample, onCreate, onCancel }) => {
  const { t } = useTranslation(['templates', 'common', 'format', 'story', 'tools']);
  const headingId = useId();
  const [name, setName] = useState(() => t('sample.defaultName', { title: sample.title }));
  const [baseId, setBaseId] = useState(sample.own ? OWN : sample.suggestedBase);
  const baseFor = (id: string) => (id === OWN && sample.own) || findTemplate(id) || INDUSTRY_STANDARD_TEMPLATE;
  const base = baseFor(baseId);
  const [acts, setActs] = useState(() => sample.acts.map((act) => ({ ...act, include: true })));
  // Null until the writer decides: what the file says, or else the chosen layout's own.
  const [actsBreakChoice, setActsBreak] = useState<boolean | null>(null);
  const [scenesBreakChoice, setScenesBreak] = useState<boolean | null>(null);
  const actsBreak = actsBreakChoice ?? sample.actsBreak ?? !!base.forceBreakBefore?.includes('newAct');
  const scenesBreak = scenesBreakChoice ?? sample.scenesBreak ?? !!base.forceBreakBefore?.includes('sceneHeading');
  const [numbering, setNumbering] = useState<SampleSceneNumbering>(sample.sceneNumbering);
  const [headerChoice, setHeader] = useState<HeaderFooterContent | null>(sample.header);
  const [footerChoice, setFooter] = useState<HeaderFooterContent | null>(sample.footer);
  const header = headerChoice ?? base.pageLayout?.headerContent ?? DEFAULT_HEADER_CONTENT;
  const footer = footerChoice ?? base.pageLayout?.footerContent ?? DEFAULT_FOOTER_CONTENT;

  const updateAct = (index: number, change: Partial<(typeof acts)[number]>) =>
    setActs((prev) => prev.map((act, i) => (i === index ? { ...act, ...change } : act)));

  const create = () => onCreate(sampleTemplate(sample, {
    name: name.trim() || t('sample.defaultName', { title: sample.title }),
    description: t('sample.storedDescription', { file: fileName }),
    base,
    acts: acts.filter((act) => act.include && act.name.trim()).map((act) => ({ name: act.name.trim(), end: act.end.trim() })),
    actsBreak, scenesBreak, sceneNumbering: numbering, header, footer,
  }));

  const band = (label: string, value: HeaderFooterContent, change: (next: HeaderFooterContent) => void) => (
    <fieldset className="sample-template-group">
      <legend>{label}</legend>
      <div className="sample-template-band">
        {(['left', 'center', 'right'] as const).map((slot) => (
          <input
            key={slot}
            className="dialog-input"
            value={value[slot]}
            placeholder={t(`format:headerFooter.position.${slot}`)}
            aria-label={`${label}: ${t(`format:headerFooter.position.${slot}`)}`}
            onChange={(e) => change({ ...value, [slot]: e.target.value })}
          />
        ))}
      </div>
    </fieldset>
  );

  return (
    <ModalOverlay className="template-editor-overlay" onClick={onCancel}>
      <div className="template-select-dialog sample-template-dialog" role="dialog" aria-modal="true" aria-labelledby={headingId}
        onClick={(e) => e.stopPropagation()}>
        <h3 id={headingId}>{t('sample.title')}</h3>
        <p className="template-select-hint">
          {t(sample.pagesEstimated ? 'sample.foundEstimate' : 'sample.found', { file: fileName, pages: sample.pages, scenes: sample.scenes })}
          {' '}{t('sample.onlyLayout')}
        </p>

        <div className="sample-template-body">
          <div className="sample-template-row">
            <label className="sample-template-field">
              <span>{t('common:name')}</span>
              <input className="dialog-input" value={name} onChange={(e) => setName(e.target.value)} />
            </label>
            <label className="sample-template-field">
              <span>{t('tools:houseStyle.startFrom')}</span>
              <Select className="dialog-input" value={baseId} aria-label={t('tools:houseStyle.startFrom')} onChange={(e) => setBaseId(e.target.value)}>
                {sample.own && <option value={OWN}>{t('sample.own')}</option>}
                {SYSTEM_TEMPLATE_LIST.map((tpl) => <option key={tpl.id} value={tpl.id}>{templateName(tpl)}</option>)}
              </Select>
            </label>
          </div>

          <fieldset className="sample-template-group">
            <legend>{t('story:outline.acts')}</legend>
            <p className="template-select-hint">{acts.length ? t('sample.actsHint') : t('sample.noActs')}</p>
            {acts.map((act, i) => (
              <div className="sample-template-act" key={i}>
                <input type="checkbox" checked={act.include} aria-label={t('sample.actInclude', { name: act.name })}
                  onChange={(e) => updateAct(i, { include: e.target.checked })} />
                <input className="dialog-input" value={act.name} disabled={!act.include} placeholder={t('sample.actName')}
                  aria-label={t('sample.actName')} onChange={(e) => updateAct(i, { name: e.target.value })} />
                <input className="dialog-input" value={act.end} disabled={!act.include} placeholder={t('sample.actEnd')}
                  aria-label={t('sample.actEnd')} onChange={(e) => updateAct(i, { end: e.target.value })} />
                <span className="sample-template-scenes">{t('sample.actScenes', { scenes: act.scenes })}</span>
              </div>
            ))}
            <button type="button" className="dialog-btn dialog-btn-sm"
              onClick={() => setActs((prev) => [...prev, { name: defaultActName(prev.length + 1), end: '', scenes: 0, include: true }])}>
              <FaPlus aria-hidden="true" /> {t('acts.add')}
            </button>
          </fieldset>

          <div className="sample-template-row">
            <fieldset className="sample-template-group">
              <legend>{t('sample.breaks')}</legend>
              <label className="sample-template-check">
                <input type="checkbox" checked={actsBreak} onChange={(e) => setActsBreak(e.target.checked)} /> {t('sample.breakActs')}
              </label>
              <label className="sample-template-check">
                <input type="checkbox" checked={scenesBreak} onChange={(e) => setScenesBreak(e.target.checked)} /> {t('sample.breakScenes')}
              </label>
            </fieldset>
            <label className="sample-template-field">
              <span>{t('tools:pdfExport.sceneNumbers')}</span>
              <Select className="dialog-input" value={numbering} aria-label={t('tools:pdfExport.sceneNumbers')}
                onChange={(e) => setNumbering(e.target.value as SampleSceneNumbering)}>
                <option value="none">{t('sample.numberingNone')}</option>
                <option value="numbers">1, 2, 3{/* i18n-ignore: an example of the numbers */}</option>
                <option value="letters">A, B, C{/* i18n-ignore: an example of the letters */}</option>
              </Select>
            </label>
          </div>

          {band(t('format:headerFooter.header'), header, setHeader)}
          {band(t('format:headerFooter.footer'), footer, setFooter)}
          <p className="template-select-hint">{t('sample.fieldsHint')}</p>
        </div>

        <div className="template-select-actions">
          <button className="dialog-btn" onClick={onCancel}>{t('common:cancel')}</button>
          <button className="dialog-btn dialog-btn-primary" onClick={create}>{t('common:create')}</button>
        </div>
      </div>
    </ModalOverlay>
  );
};

export default SampleTemplateDialog;
