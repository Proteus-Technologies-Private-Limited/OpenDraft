import { beforeEach, describe, expect, it } from 'vitest';
import { aiWordsIn, kdpAiText, kdpAiUsed, normalizeKdpAiUse } from './kdpAiUse';
import { normalizeAiInserts } from './writingGoals';
import { previewWords } from '../addons/ai-assistant/commands/preview';
import { useWritingGoalsStore } from '../stores/writingGoalsStore';

describe('KDP AI answers', () => {
  it('keeps only answers KDP offers for that kind', () => {
    expect(normalizeKdpAiUse({ texts: 'fewMinimal', images: 'fewMinimal', translations: 'none', tools: 7 }))
      .toEqual({ texts: '', images: 'fewMinimal', translations: 'none', tools: '' });
    expect(normalizeKdpAiUse(null)).toEqual({ texts: '', images: '', translations: '', tools: '' });
  });

  it('answers yes or no only once every kind is answered', () => {
    const none = normalizeKdpAiUse({ texts: 'none', images: 'none', translations: 'none' });
    expect(kdpAiUsed({ ...none, texts: 'entireMinimal', images: '' })).toBeNull();
    expect(kdpAiText({ ...none, images: '' })).toBe('');
    expect(kdpAiUsed(none)).toBe(false);
    expect(kdpAiUsed({ ...none, images: 'manyExtensive' })).toBe(true);
  });

  it('copies the details only when the answer is yes, as KDP asks them', () => {
    const none = normalizeKdpAiUse({ texts: 'none', images: 'none', translations: 'none' });
    expect(kdpAiText(none)).toBe('Did you use AI tools in creating texts, images, and/or translations in your book? No');
    expect(kdpAiText({ ...none, texts: 'someExtensive' }).split('\n').slice(1))
      .toEqual(['Texts: Some sections, with extensive editing', 'Images: None', 'Translations: None']);
  });
});

describe('the log of AI Assistant insertions', () => {
  beforeEach(() => {
    localStorage.clear();
    useWritingGoalsStore.setState({ aiInserts: [] });
  });

  it('adds up the words put in one script and survives a restart', () => {
    const { recordAiInsert } = useWritingGoalsStore.getState();
    recordAiInsert('a', 12);
    recordAiInsert('b', 5);
    recordAiInsert('a', 3);
    recordAiInsert('a', 0);
    expect(aiWordsIn('a')).toBe(15);
    expect(normalizeAiInserts(JSON.parse(localStorage.getItem('opendraft:aiInserts')!))).toHaveLength(3);
    expect(normalizeAiInserts([null, { script: 'a', at: 1 }, { script: '', at: 1, words: 2 }])).toEqual([]);
  });

  it('counts the words a proposal puts in the script', () => {
    expect(previewWords([
      { kind: 'blocks', blocks: [{ type: 'character', text: 'ADA' }, { type: 'dialogue', text: 'Close the door.' }] },
      { kind: 'element', type: 'action' },
      { kind: 'replace', text: 'Rain falls.\nHard.' },
    ])).toBe(7);
  });
});
