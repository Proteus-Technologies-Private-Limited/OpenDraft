import { describe, it, expect } from 'vitest';
import { SYSTEM_TEMPLATE_LIST } from './formattingTemplateStore';
import { HALF_HOUR_SINGLE_CAM_TEMPLATE } from './templates/halfHourSingleCamTemplate';
import { VERTICAL_SERIES_TEMPLATE } from './templates/verticalSeriesTemplate';
import { MULTICAM_SITCOM_TEMPLATE } from './templates/multicamSitcomTemplate';
import { ONE_HOUR_DRAMA_TEMPLATE } from './templates/oneHourDramaTemplate';
import { actOutline, numberedActName } from '../utils/actStructure';
import { templateElementLabel, templateName } from '../utils/templateLabels';
import { parseTemplateSnapshot } from '../utils/templateSnapshot';

describe('half-hour single-camera format', () => {
  it('is listed with the TV formats on the drama page', () => {
    expect(SYSTEM_TEMPLATE_LIST).toContain(HALF_HOUR_SINGLE_CAM_TEMPLATE);
    expect(HALF_HOUR_SINGLE_CAM_TEMPLATE.scriptTypeGroup).toBe('TV');
    expect(HALF_HOUR_SINGLE_CAM_TEMPLATE.rules).toEqual(ONE_HOUR_DRAMA_TEMPLATE.rules);
    expect(HALF_HOUR_SINGLE_CAM_TEMPLATE.forceBreakBefore).toEqual(['newAct']);
    expect(templateName(HALF_HOUR_SINGLE_CAM_TEMPLATE)).toBe('Half-Hour Single-Cam');
  });

  it('opens on a cold open and closes on a tag', () => {
    expect(actOutline(HALF_HOUR_SINGLE_CAM_TEMPLATE)).toMatchObject({ opener: 'COLD OPEN', closer: 'TAG', prefix: 'ACT ' });
  });
});

describe('vertical series format', () => {
  const episode = VERTICAL_SERIES_TEMPLATE.rules.newAct;

  it('heads episodes with a centred, bold, underlined caps Episode element', () => {
    expect(SYSTEM_TEMPLATE_LIST).toContain(VERTICAL_SERIES_TEMPLATE);
    expect(episode).toMatchObject({ bold: true, underline: true, textTransform: 'uppercase', textAlign: 'center' });
    expect(templateElementLabel(VERTICAL_SERIES_TEMPLATE, 'newAct')).toBe('Episode');
  });

  it('goes to Scene Heading on Enter, but an episode needs neither a new scene nor a new page', () => {
    expect(episode.nextOnEnter).toBe('sceneHeading');
    expect(episode.nextOnTab).toBe('action');
    expect(VERTICAL_SERIES_TEMPLATE.forceBreakBefore ?? []).not.toContain('newAct');
    const starter = VERTICAL_SERIES_TEMPLATE.starterDocument!;
    const second = starter.findIndex((n, i) => i > 0 && n.type === 'newAct');
    expect(starter[second + 1].type).toBe('action');
  });

  it('numbers its episodes EPISODE 1, 2, 3 with no closing marker', () => {
    const outline = actOutline(VERTICAL_SERIES_TEMPLATE)!;
    expect(outline).toMatchObject({ opener: null, closer: null, endPrefix: null });
    expect(numberedActName(outline, 42)).toBe('EPISODE 42');
    expect(VERTICAL_SERIES_TEMPLATE.rules.endOfAct.enabled).toBe(false);
  });

  it('labels built-in elements of other formats as before', () => {
    expect(templateElementLabel(ONE_HOUR_DRAMA_TEMPLATE, 'newAct')).toBe('New Act');
    expect(templateElementLabel(MULTICAM_SITCOM_TEMPLATE, 'sceneCharacters')).toBe('Scene Characters');
  });
});

describe('multi-camera scene letters', () => {
  it('letters the sitcom scenes and keeps the setting in a saved copy', () => {
    expect(MULTICAM_SITCOM_TEMPLATE.sceneLetters).toBe(true);
    expect(ONE_HOUR_DRAMA_TEMPLATE.sceneLetters).toBeUndefined();
    expect(parseTemplateSnapshot(MULTICAM_SITCOM_TEMPLATE, MULTICAM_SITCOM_TEMPLATE.id)?.sceneLetters).toBe(true);
    expect(parseTemplateSnapshot({ ...MULTICAM_SITCOM_TEMPLATE, sceneLetters: 'yes' }, MULTICAM_SITCOM_TEMPLATE.id)).toBeNull();
  });
});
