import { describe, expect, it } from 'vitest';
import { pastTenseVerb } from './pastTense';

const verb = (sentence: string) => pastTenseVerb(sentence)?.word ?? null;

describe('a past tense verb', () => {
  it.each([
    ['Ana walked to the door.', 'walked'], ['She opened it.', 'opened'], ['He was late.', 'was'], ['They didn’t move.', 'didn’t'],
    ['There were three of them.', 'were'], ['The old man in the hat stood up.', 'stood'], ['An old MAN (60s) walked in.', 'walked'],
    ['ANA (30s), tired, came in.', 'came'], ['Ana and Bo grabbed the rope.', 'grabbed'], ['Ana’s hand shook.', 'shook'],
    ['Mr. Hall slowly opened the case.', 'opened'], ['She saw a light.', 'saw'], ['Ana saw the light.', 'saw'], 
    ['A gun lay on the table.', 'lay'], ['She put the gun down.', 'put'],
  ])('is found after the subject: %j', (sentence, found) => {
    expect(verb(sentence)).toBe(found);
  });

  it.each([
    ['As she turned, the lights go out.', 'turned'], ['When the door opened a crack, she runs.', 'opened'], ['At the window, Bo waited.', 'waited'],
    ['Ana opens the door and ran out.', 'ran'], ['Ana takes the gun, then dropped it.', 'dropped'], ['Ana runs, but the car was gone.', 'was'],
    ['Grabbed the gun.', 'Grabbed'], ['Ran for the door.', 'Ran'], ['Drew his gun.', 'Drew'], ['Ran.', 'Ran'],
  ])('is found in a later clause, or with no subject: %j', (sentence, found) => {
    expect(verb(sentence)).toBe(found);
  });

  it('is pointed at', () => {
    expect(pastTenseVerb('ANA (30s) walked in.')).toEqual({ word: 'walked', at: 10 });
  });
});

describe('what is not the past tense', () => {
  it.each([
    'Ana walks to the door.', 'They put the gun down.', 'They read.', 'She needs a drink.', 'They need the money.', 'Weeds. Red light.',
    'They lay the body down.', 'Ana and Bo lay waste to the room.',
    // Descriptions, and words that can be a noun.
    'The sun rose.',
    'A man dressed in black walks in.', 'Ana, covered in blood, sits.', 'The locked door shakes.', 'A door marked EXIT opens.', 'Dressed in white.',
    'A man named the Duke enters.', 'The walls painted a dull green.', 'The note left on the table is gone.', 'A red rose lies on the bed.',
    'A rusty saw hangs there.', 'A long shot of the city.', 'Ana, exhausted, his gun in her hand.', 'Left alone, she cries.', 'Rose enters.',
    'The newly arrived guests wait.', 'Newly arrived guests wait.', 'A recently emerged moth dries its wings.',
    // A name that is also a verb, of someone with no line and no profile.
    'Drew opens the door.', 'DREW (30s) opens the door.', 'Drew, 30s, waits.', 'Drew and Ana sit.', 'As Drew opens the door, Ana runs.', 'Drew slowly turns.',
    // Part of a present tense verb.
    'Ana has finished the book.', 'Ana’s got a gun.', 'They’ve taken the car.', 'The tunnel has reached its end.', 'He is lifted up and held a moment.',
    'It just turned red.', 'His first thought is the gun.',
  ])('leaves %j alone', (sentence) => {
    expect(verb(sentence)).toBeNull();
  });
});

describe('what happened earlier', () => {
  it.each([
    'Ana looks at the man who shot her brother.', 'The gun Bo dropped is gone.', 'Ana finds the note Bo left.', 'She stands where he stood.',
    'Ana knows he was lying.', 'It was once a church.', 'This used to be a school.', 'What was a church is a bar.', 'After Ana took the gun, nobody sleeps.',
    'This is the song that played when she and Bo went away.', 'SUPER: The war ended in 1945.',
  ])('leaves %j alone', (sentence) => {
    expect(verb(sentence)).toBeNull();
  });
});
