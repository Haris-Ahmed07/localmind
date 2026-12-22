import type { Tool } from './types.js';

function describeNow(now: Date, timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone): string {
  const local = new Intl.DateTimeFormat('en-GB', { dateStyle: 'full', timeStyle: 'medium', timeZone }).format(now);
  return `${local} (${timeZone}). ISO: ${now.toISOString()}`;
}

export const datetimeTool: Tool = {
  name: 'datetime',
  description: 'Get the current date, time and timezone of the server.',
  parameters: { type: 'object', properties: {} },
  run: async () => describeNow(new Date()),
};
