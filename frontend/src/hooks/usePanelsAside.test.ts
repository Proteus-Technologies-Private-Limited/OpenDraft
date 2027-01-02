import { describe, expect, it } from 'vitest';
import { putAside } from './usePanelsAside';

const closed = {
  navigatorOpen: false, scriptNotesOpen: false, characterProfilesOpen: false, tagsPanelOpen: false, locationDatabaseOpen: false,
  sceneDetailsOpen: false, dialogueTunerOpen: false, suggestionsPanelOpen: false,
};

describe('putAside', () => {
  it('closes what is open and brings the same panels back', () => {
    const away = putAside(true, { ...closed, navigatorOpen: true, tagsPanelOpen: true }, []);
    expect(away).toEqual({ change: { navigatorOpen: false, tagsPanelOpen: false }, aside: ['navigatorOpen', 'tagsPanelOpen'] });
    expect(putAside(false, closed, away.aside)).toEqual({ change: { navigatorOpen: true, tagsPanelOpen: true }, aside: [] });
  });

  it('leaves alone a panel the writer opened meanwhile, and one that was closed all along', () => {
    expect(putAside(false, { ...closed, navigatorOpen: true }, ['navigatorOpen'])).toEqual({ change: {}, aside: [] });
    expect(putAside(true, closed, [])).toEqual({ change: {}, aside: [] });
  });
});
