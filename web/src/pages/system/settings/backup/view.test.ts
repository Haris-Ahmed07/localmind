import { describe, expect, it } from 'vitest';
import { canRestore, groupSize, pickableGroups } from './view.js';

describe('pickableGroups', () => {
  const all = ['chats', 'settings', 'knowledge'] as const;
  it('uses all groups when the backup does not say', () => {
    expect(pickableGroups(all, null)).toEqual(['chats', 'settings', 'knowledge']);
  });
  it('keeps the order of all and only groups in the backup', () => {
    expect(pickableGroups(all, ['knowledge', 'chats'])).toEqual(['chats', 'knowledge']);
  });
});

describe('canRestore', () => {
  it('needs a group and an idle state', () => {
    expect(canRestore([], false)).toBe(false);
    expect(canRestore(['chats'], true)).toBe(false);
    expect(canRestore(['chats'], false)).toBe(true);
  });
});

describe('groupSize', () => {
  it('sums the files of one group', () => {
    const files = [
      { path: 'a', group: 'chats' as const, size: 10 },
      { path: 'b', group: 'chats' as const, size: 5 },
      { path: 'c', group: 'memory' as const, size: 7 },
    ];
    expect(groupSize('chats', files)).toBe(15);
  });
});
