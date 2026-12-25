import { describe, expect, it } from 'vitest';
import { NO_ADJUSTMENT, adjustmentFor, deliveryOf } from './delivery';

describe('deliveryOf', () => {
  it.each([
    ['whispering', 'whisper'], ['in a whisper', 'whisper'], ['under her breath', 'whisper'], ['sotto voce', 'whisper'],
    ['quietly', 'quiet'], ['to himself', 'quiet'], ['in a low voice', 'quiet'],
    ['shouting', 'shout'], ['even louder', 'shout'], ['calling out', 'shout'],
    ['angry', 'angry'], ['suddenly furious', 'angry'], ['with anger', 'angry'],
    ['in tears', 'cry'], ['voice breaking', 'cry'], ['sadly', 'sad'], ['laughing', 'laugh'], ['very excited', 'excited'],
    ['smiling', 'happy'], ['terrified', 'afraid'], ['deadpan', 'sarcastic'], ['dry', 'sarcastic'], ['calmly', 'calm'],
    ['exhausted', 'tired'], ['quickly', 'fast'], ['slowly', 'slow'],
  ])('hears "%s" as %s', (said, id) => expect(deliveryOf(said)?.id).toBe(id));

  it.each([
    ['susurrando', 'whisper'], ['à voix basse', 'whisper'], ['gritando', 'shout'], ['en colère', 'angry'],
    ['com raiva', 'angry'], ['très triste', 'sad'],
  ])('knows "%s" in other languages', (said, id) => expect(deliveryOf(said)?.id).toBe(id));

  it.each([
    ['whispering to Ben', 'whisper'], ['laughing hysterically', 'laugh'], ['angry at her', 'angry'], ['smiling through it', 'happy'],
    ['gritando a Juan', 'shout'], ['quick', 'fast'],
  ])('still hears it when the clause carries on: "%s"', (said, id) => expect(deliveryOf(said)?.id).toBe(id));

  it('finds the delivery among other directions', () => {
    expect(deliveryOf('to John, whispering')?.id).toBe('whisper');
    expect(deliveryOf('beat; then angry')?.id).toBe('angry');
    expect(deliveryOf('turning away - sadly')?.id).toBe('sad');
    expect(deliveryOf('Whispering')?.id).toBe('whisper');
  });

  it.each([
    'to John', 'into phone', 'beat', 'quick beat', 'slow clap', 'low battery', 'not angry', 'no longer shouting',
    'to the angry man', 'seeing the screaming child', 'shaking his head', 'snapping his fingers', 'drying a glass',
    'bright light', 'screaming child offstage', 'low rumble', 'soft music', 'happy crowd', 'dry cough', 'in Spanish', 'O.S.', '',
  ])('leaves "%s" alone', (said) => {
    expect(deliveryOf(said)).toBeNull();
    expect(adjustmentFor(said)).toEqual(NO_ADJUSTMENT);
  });

  it('makes a whisper quieter than normal and a shout no slower', () => {
    expect(adjustmentFor('whispering').volume).toBeLessThan(0.6);
    expect(adjustmentFor('shouting').rate).toBeGreaterThan(1);
    expect(adjustmentFor(null)).toEqual(NO_ADJUSTMENT);
  });
});
