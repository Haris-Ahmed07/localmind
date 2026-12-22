/** Pure helper for FileDrop. A drop ignores the `accept` attribute, so we check it ourselves. */

function matches(file: { name: string; type: string }, token: string): boolean {
  const rule = token.trim().toLowerCase();
  if (rule === '') return false;
  if (rule.startsWith('.')) return file.name.toLowerCase().endsWith(rule);
  if (rule.endsWith('/*')) return file.type.toLowerCase().startsWith(rule.slice(0, -1));
  return file.type.toLowerCase() === rule;
}

export function filterByAccept<T extends { name: string; type: string }>(files: T[], accept: string | undefined): T[] {
  if (!accept || accept.trim() === '') return files;
  const tokens = accept.split(',');
  return files.filter((file) => tokens.some((token) => matches(file, token)));
}
