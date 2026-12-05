import { describe, expect, it } from 'vitest';
import { isEditorScreen, isProjectsScreen } from './reviewScreens';

describe('isProjectsScreen', () => {
  it.each(['/projects', '/project/abc'])('is true for %s', (path) => expect(isProjectsScreen(path)).toBe(true));
  it.each(['/', '/settings', '/project/abc/edit/s1', '/project/abc/treatment/s1', '/collab/t'])(
    'is false for %s', (path) => expect(isProjectsScreen(path)).toBe(false),
  );
});

describe('isEditorScreen', () => {
  it.each(['/', '/project/abc/edit/s1', '/collab/t'])('is true for %s', (path) => expect(isEditorScreen(path)).toBe(true));
  it.each(['/projects', '/project/abc', '/settings', '/project/abc/treatment/s1', '/project/abc/history/s1/h'])(
    'is false for %s', (path) => expect(isEditorScreen(path)).toBe(false),
  );
});
