import { describe, expect, it } from 'vitest';
import { hashFor, parseHash } from './routes.js';

const ID = '11111111-1111-4111-8111-111111111111';

describe('project routes', () => {
  it('reads and writes the project hashes', () => {
    expect(parseHash(`#/project/${ID}`)).toEqual({ page: 'project', projectId: ID });
    expect(parseHash('#/project')).toEqual({ page: 'project', projectId: null });
    expect(hashFor({ page: 'project', projectId: ID })).toBe(`#/project/${ID}`);
    expect(hashFor({ page: 'project', projectId: null })).toBe('#/project');
  });

  it('opens a new chat for a project hash with a bad id', () => {
    expect(parseHash('#/project/nope')).toEqual({ page: 'chat', chatId: null });
  });

  it('keeps the chat and tool hashes working', () => {
    expect(parseHash(`#/chat/${ID}`)).toEqual({ page: 'chat', chatId: ID });
    expect(parseHash('#/models')).toEqual({ page: 'tool', tool: 'models' });
  });
});
