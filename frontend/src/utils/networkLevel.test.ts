import { afterEach, describe, expect, it } from 'vitest';
import { getSchema, type JSONContent } from '@tiptap/core';
import { block, doc as jsonDoc, testExtensions } from '../test/screenplaySchema';
import { ElementNumbers } from '../editor/extensions/ElementNumbers';
import { useEditorStore } from '../stores/editorStore';
import { networkFindings, networkHealthOptions } from './networkLevel';
import { DEFAULT_SCRIPT_PROFILE, normalizeScriptProfile } from './scriptProfile';
import { analyzeScriptHealth } from './scriptHealth';
import { healthFindingMessage } from './scriptReports';

const schema = getSchema([...testExtensions, ElementNumbers]);
const document = (...nodes: JSONContent[]) => schema.nodeFromJSON(jsonDoc(...nodes));
const found = (level: 'broadcast' | 'basicCable' | 'premium', ...nodes: JSONContent[]) =>
  networkFindings(document(...nodes), level).map(({ check, reference }) => [check, reference]);
const line = (text: string) => block('dialogue', text);
const action = (text: string) => block('action', text);

describe('language', () => {
  it('is cut on broadcast, and only the strongest words are held back on basic cable', () => {
    const speech = line('Bullshit. You asshole, get the fuck out.');
    expect(found('broadcast', speech)).toEqual([['broadcastLanguage', 'bullshit, asshole, fuck']]);
    expect(found('basicCable', speech)).toEqual([['cableLanguage', 'fuck']]);
    expect(found('premium', speech)).toEqual([]);
  });

  it.each(['Damn it to hell, you bitch.', 'Shiitake mushrooms, Akshita?', 'Tit for tat.', 'Scunthorpe.', 'Cock the gun.'])('leaves %j alone', (text) => {
    expect(found('broadcast', line(text))).toEqual([]);
  });

  it('is read where the audience hears or sees it, not in description', () => {
    expect(found('broadcast', action('A shitty car. A sign: "NO SHIT HERE".'))).toEqual([['broadcastLanguage', 'shit']]);
    expect(found('broadcast', block('parenthetical', '(pissed as shit)'))).toEqual([]);
    expect(found('broadcast', block('lyrics', 'Shit happens'))).toEqual([['broadcastLanguage', 'shit']]);
    expect(found('broadcast', { type: 'customElement', attrs: { customTypeId: 'textMessage' }, content: [{ type: 'text', text: 'ANA: oh shit' }] }))
      .toEqual([['broadcastLanguage', 'shit']]);
  });

  it('counts the rationed words of the whole script on basic cable', () => {
    const findings = networkFindings(document(line('Fuck. Fuck!'), line('Motherfucker.')), 'basicCable');
    expect(findings.map(({ reference, total }) => [reference, total])).toEqual([['fuck', 3], ['motherfucker', 3]]);
  });
});

describe('what is shown', () => {
  it('finds nudity and sex', () => {
    expect(found('broadcast', action('Ana, naked, crosses. They make love.'))).toEqual([['broadcastNudity', 'naked, make love']]);
    expect(found('basicCable', action('Ana, naked, crosses. They make love.'))).toEqual([['cableNudity', 'naked']]);
  });

  it('finds graphic violence on broadcast only', () => {
    const gore = action('He slits the guard’s throat. Blood sprays the wall. A severed hand twitches.');
    expect(found('broadcast', gore)).toEqual([['broadcastViolence', 'slits the guard’s throat, blood sprays, severed hand']]);
    expect(found('basicCable', gore)).toEqual([]);
  });

  it.each([
    'Too far for the naked eye.', 'A naked bulb swings.', 'She wears nude heels.', 'He is half-naked.', 'A half naked man runs.',
    'Ana shoots him. He bleeds.', 'The severed cable sparks.',
    'His head bursts out of the water.', 'A topless Jeep pulls up.', 'He has a sex life.', 'Her head explodes with pain.', 'A poster: "NAKED TRUTHS, NAKED PEOPLE".',
  ])('leaves %j alone', (text) => {
    expect(found('broadcast', action(text))).toEqual([]);
  });

  it('is looked for in shots, which say what is seen', () => {
    expect(found('broadcast', block('shot', 'CLOSE ON A SEVERED HAND'))).toEqual([['broadcastViolence', 'severed hand']]);
    expect(found('broadcast', action('His head bursts. They have rough sex.'))).toEqual([['broadcastNudity', 'have rough sex'], ['broadcastViolence', 'head bursts']]);
  });

  it('is not looked for in dialogue', () => {
    expect(found('broadcast', line('I was naked when they beheaded him.'))).toEqual([]);
  });
});

describe('in Script Health', () => {
  const health = { numbering: {}, sceneNumbersVisible: false, dialogueChecks: false, notes: [] };
  afterEach(() => useEditorStore.getState().setScriptProfile(DEFAULT_SCRIPT_PROFILE));

  it('puts the position on the word, with the scene and an excerpt that shows it', () => {
    const doc = document(block('sceneHeading', 'INT. BAR - NIGHT'), line(`${'We waited all night for you. '.repeat(10)}Holy shit.`));
    const [finding] = analyzeScriptHealth(doc, { ...health, networkLevel: 'broadcast' });
    expect(doc.textBetween(finding.position!, finding.position! + 4)).toBe('shit');
    expect(finding.scene).toBe('INT. BAR - NIGHT');
    expect(finding.excerpt).toMatch(/^….*Holy shit\.$/u);
    expect(healthFindingMessage(finding)).toContain('“shit”');
  });

  it('gives the total in the basic cable message', () => {
    const [finding] = analyzeScriptHealth(document(line('Fuck. Fuck.')), { ...health, networkLevel: 'basicCable' });
    expect(healthFindingMessage(finding)).toMatch(/“fuck”.*2/u);
  });

  it('runs only once a level is chosen, in English scripts in a TV format', () => {
    const doc = document(line('Hello there.'));
    expect(networkHealthOptions(doc, { scriptTypeGroup: 'TV' })).toEqual({});
    useEditorStore.getState().updateScriptProfile({ networkLevel: 'broadcast' });
    expect(networkHealthOptions(doc, { scriptTypeGroup: 'TV' })).toEqual({ networkLevel: 'broadcast' });
    expect(networkHealthOptions(doc, {})).toEqual({});
    expect(networkHealthOptions(doc, { scriptTypeGroup: 'Stage' })).toEqual({});
    useEditorStore.getState().updateScriptProfile({ language: 'fr' });
    expect(networkHealthOptions(doc, { scriptTypeGroup: 'TV' })).toEqual({});
  });

  it('saves the level with the script, keeps it when the pacing changes, and can clear it', () => {
    expect(normalizeScriptProfile({ networkLevel: 'premium' }).networkLevel).toBe('premium');
    expect(normalizeScriptProfile({ networkLevel: 'moon' })).not.toHaveProperty('networkLevel');
    const { updateScriptProfile } = useEditorStore.getState();
    updateScriptProfile({ networkLevel: 'basicCable' });
    updateScriptProfile({ pacing: 'brisk' });
    expect(useEditorStore.getState().scriptProfile.networkLevel).toBe('basicCable');
    updateScriptProfile({ networkLevel: undefined });
    expect(useEditorStore.getState().scriptProfile).not.toHaveProperty('networkLevel');
  });
});
