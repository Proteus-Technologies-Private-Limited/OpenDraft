/**
 * "Blind copy" in the Export PDF dialog: whose name comes off, and where the
 * script still has it (utils/blindCopy).
 */
import React, { useEffect, useId, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { JSONContent } from '@tiptap/react';
import { useSubmissionDetails } from '../hooks/useSubmissionDetails';
import { useEditorStore } from '../stores/editorStore';
import { blindDocument, blindTitle, blindWriter, namesLeft, titleNames } from '../utils/blindCopy';
import { anonymousLayout, layoutHasOwnText, titlePageOwnLines } from '../utils/submissionPackage';
import { namesInStory, namesWriter, writersIn, type Writer } from '../utils/writerNames';

/** Lines shown before the rest are only counted. */
const SHOWN = 5;

interface Props {
  /** The whole script, for who wrote it. */
  doc: JSONContent;
  /** The scenes that go into the file. */
  exported: JSONContent;
  /** What to call a scene of `exported`, by its place in it. */
  sceneLabel: (index: number) => string;
  includeTitlePage: boolean;
  /** The watermark's text; empty without one. */
  watermark: string;
  /** Whether the file is signed with Content Credentials. */
  signed: boolean;
  /** Null until the project and the title page have been read. */
  writer: Writer | null;
  onChange: (writer: Writer) => void;
}

const BlindCopyOption: React.FC<Props> = ({ doc, exported, sceneLabel, includeTitlePage, watermark, signed, writer, onChange }) => {
  const { t } = useTranslation(['tools', 'dialogs']);
  const id = useId();
  const pageLayout = useEditorStore((s) => s.pageLayout);
  const documentTitle = useEditorStore((s) => s.documentTitle);
  const { details } = useSubmissionDetails(doc);
  useEffect(() => {
    if (details && !writer) onChange(blindWriter(doc, details));
  }, [details, writer, doc, onChange]);

  const checked = useMemo(() => {
    if (!writer) return null;
    const blind = blindDocument(exported, writer, pageLayout);
    const title = blindTitle(documentTitle, exported, writer);
    return {
      title: titleNames(title, writer) ? title : null,
      left: namesLeft(blind, writer).filter((line) => includeTitlePage || !line.titlePage),
      titlePageText: includeTitlePage && titlePageOwnLines(blind) > 0,
      headerText: layoutHasOwnText(anonymousLayout(pageLayout, writer)),
    };
  }, [writer, exported, pageLayout, includeTitlePage, documentTitle]);

  if (!writer || !checked) return null;
  const places = checked.left.map((line) => ({
    where: line.titlePage ? t('pdfExport.titlePage') : line.scene === null ? t('pdfExport.blind.opening') : sceneLabel(line.scene),
    text: line.text,
  }));
  if (namesWriter(watermark, namesInStory(writer))) places.unshift({ where: t('pdfExport.watermark'), text: watermark });
  if (checked.title !== null) places.unshift({ where: t('dialogs:submission.field.title'), text: checked.title });
  const named = writersIn(writer.author).length > 0;

  return (
    <div className="pdf-export-blind">
      <div className="pdf-export-field">
        <label htmlFor={`${id}-name`}>{t('pdfExport.blind.writer')}</label>
        <input id={`${id}-name`} type="text" value={writer.author} aria-describedby={`${id}-hint`}
          onChange={(e) => onChange({ ...writer, author: e.target.value })} />
      </div>
      <p className="pdf-export-hint" id={`${id}-hint`}>{t('pdfExport.blind.hint')}</p>
      <div role="status">
        {places.length > 0 ? (
          <>
            <p className="submission-note">{t('pdfExport.blind.found', { count: places.length })}</p>
            <ul className="pdf-export-blind-places">
              {places.slice(0, SHOWN).map((place, index) => (
                <li key={index}><span>{place.where}</span> <q>{place.text}</q></li>
              ))}
            </ul>
            {places.length > SHOWN && <p className="pdf-export-hint">{t('pdfExport.blind.more', { count: places.length - SHOWN })}</p>}
          </>
        ) : (
          <p className="pdf-export-hint">{t(named ? 'pdfExport.blind.clear' : 'pdfExport.blind.noName')}</p>
        )}
      </div>
      {checked.titlePageText && <p className="submission-note">{t('dialogs:submission.titlePageNote')}</p>}
      {checked.headerText && <p className="submission-note">{t('dialogs:submission.headerNote')}</p>}
      {signed && <p className="submission-note">{t('pdfExport.blind.credentials')}</p>}
    </div>
  );
};

export default BlindCopyOption;
