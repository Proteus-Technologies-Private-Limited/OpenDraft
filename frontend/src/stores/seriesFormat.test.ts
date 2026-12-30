/** The template setting "This format is for a series": where it is on, and that nothing drops it. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const stored = vi.hoisted(() => ({ sent: [] as Record<string, unknown>[] }));
vi.mock('../services/api', () => ({
  api: {
    createFormattingTemplate: async (template: Record<string, unknown>) => { stored.sent.push(template); },
    updateFormattingTemplate: async (_id: string, template: Record<string, unknown>) => { stored.sent.push(template); },
    listFormattingTemplates: async () => [],
  },
}));
const { SYSTEM_TEMPLATE_LIST, templateForSavedContent, usesSeriesFormat, useFormattingTemplateStore } = await import('./formattingTemplateStore');
const { MULTICAM_SITCOM_ID } = await import('./templates/multicamSitcomTemplate');
const { STAGE_PLAY_ID } = await import('./templates/stagePlayTemplate');
const { scriptFormatMeta } = await import('../utils/savedFormat');
const { parseTemplateDetails, serializeTemplateDetails } = await import('../utils/templateDetails');
const { parseTemplateSnapshot } = await import('../utils/templateSnapshot');

const store = () => useFormattingTemplateStore.getState();
beforeEach(() => { stored.sent = []; useFormattingTemplateStore.setState({ templates: [] }); });

describe('formats for a series', () => {
  it('are the built-in TV formats, and no other', () => {
    expect(SYSTEM_TEMPLATE_LIST.filter((tpl) => tpl.forSeries)).toEqual(SYSTEM_TEMPLATE_LIST.filter((tpl) => tpl.scriptTypeGroup === 'TV'));
    expect(SYSTEM_TEMPLATE_LIST.some((tpl) => tpl.forSeries)).toBe(true);
  });

  it('stay so when copied, stored and carried by a script', async () => {
    const copy = await store().duplicateTemplate(MULTICAM_SITCOM_ID);
    expect(copy.forSeries).toBe(true);
    expect(stored.sent[0].forSeries).toBe(true);
    expect(parseTemplateDetails(serializeTemplateDetails(copy), copy.rules).forSeries).toBe(true);
    expect(parseTemplateSnapshot(copy, copy.id)?.forSeries).toBe(true);
    expect(parseTemplateSnapshot({ ...copy, forSeries: 'yes' }, copy.id)).toBeNull();
    expect((await store().duplicateTemplate(STAGE_PLAY_ID)).forSeries).toBeUndefined();
  });

  it('can be switched off, and the storage is told', async () => {
    const copy = await store().duplicateTemplate(MULTICAM_SITCOM_ID);
    await store().updateTemplate(copy.id, { forSeries: undefined });
    expect(stored.sent.at(-1)?.forSeries).toBe(false);
    expect(serializeTemplateDetails({ forSeries: false })).toBeNull();
  });

  it('are known from the script list: the writer’s template as it is now, else the script’s own copy', async () => {
    const uses = (content: unknown) => usesSeriesFormat(scriptFormatMeta(content), store().templates);
    expect(uses({ _templateId: MULTICAM_SITCOM_ID })).toBe(true);
    expect(uses({ _templateId: null })).toBe(false);
    expect(uses(null)).toBe(false);
    const snapshot = { id: 'theirs', forSeries: true };
    expect(uses({ _templateId: 'theirs', _templateSnapshot: snapshot })).toBe(true);
    // Saved before scripts named their format, with the copy as text.
    expect(uses({ _templateSnapshot: JSON.stringify(snapshot) })).toBe(true);
    const copy = await store().duplicateTemplate(MULTICAM_SITCOM_ID);
    const script = { _templateId: copy.id, _templateSnapshot: { ...copy } };
    await store().updateTemplate(copy.id, { forSeries: undefined });
    expect(uses(script)).toBe(false);
    expect(templateForSavedContent(script)?.forSeries).toBeUndefined();
    // A server too old to say.
    expect(usesSeriesFormat({}, store().templates)).toBe(false);
  });
});
