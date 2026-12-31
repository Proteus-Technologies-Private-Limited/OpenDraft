import { beforeEach, expect, it, vi } from 'vitest';

const stored = new Map<string, string>();
let full = false;
vi.stubGlobal('localStorage', {
  getItem: (key: string) => stored.get(key) ?? null,
  setItem: (key: string, value: string) => { if (full) throw new Error('full'); stored.set(key, value); },
  removeItem: (key: string) => stored.delete(key),
});
const { useWritingGroupStore } = await import('./writingGroupStore');
const add = (id: string) => useWritingGroupStore.getState().change((g) => ({ ...g, members: [...g.members, { id, name: id }] }));

beforeEach(() => { full = false; stored.clear(); useWritingGroupStore.getState().reload(); });

it('builds on what another window stored meanwhile', () => {
  add('ana');
  const other = JSON.parse(stored.get('opendraft:writingGroup')!);
  stored.set('opendraft:writingGroup', JSON.stringify({ ...other, members: [...other.members, { id: 'ben', name: 'Ben' }] }));
  add('chidi');
  expect(useWritingGroupStore.getState().group.members.map((m) => m.id)).toEqual(['ana', 'ben', 'chidi']);
});

it('keeps the group as it was when it cannot be stored', () => {
  add('ana');
  full = true;
  expect(() => add('ben')).toThrow('full');
  expect(useWritingGroupStore.getState().group.members.map((m) => m.id)).toEqual(['ana']);
});
