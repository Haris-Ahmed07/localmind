import type { ModelDiskRow } from '../../../lib/usageApi.js';

/** Never used first, then the longest unused, then the biggest. These are the models to delete. */
export function sortByStale(models: readonly ModelDiskRow[]): ModelDiskRow[] {
  return [...models].sort((a, b) => (a.lastUsed ?? '').localeCompare(b.lastUsed ?? '') || b.sizeBytes - a.sizeBytes);
}

