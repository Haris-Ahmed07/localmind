import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLoad } from '../../hooks.js';
import { apiJson, postJson } from '../../lib/api.js';
import type { PsModel, ShowResponse, TagModel } from '../../lib/types.js';
import { isVirtualModel, splitModels, type SplitModels } from './modelRows.js';

interface RawList {
  models: TagModel[];
  loaded: PsModel[];
}

async function fetchList(signal: AbortSignal): Promise<RawList> {
  const [tags, ps] = await Promise.all([
    apiJson<{ models: TagModel[] }>('/api/tags', undefined, signal),
    apiJson<{ models: PsModel[] }>('/api/ps', undefined, signal),
  ]);
  return { models: tags.models ?? [], loaded: ps.models ?? [] };
}

export interface ModelCatalog extends SplitModels {
  loading: boolean;
  error: string | null;
  reload: () => void;
}

/** Models from /api/tags and /api/ps, plus capabilities from /api/show for each real model. */
export function useModelCatalog(): ModelCatalog {
  const load = useCallback(fetchList, []);
  const { data, error, loading, reload } = useLoad(load);
  const [shows, setShows] = useState<Record<string, ShowResponse>>({});

  useEffect(() => {
    if (!data) return;
    const controller = new AbortController();
    for (const tag of data.models) {
      // Virtual models are not in Ollama. Asking /api/show would only fail or reach the router.
      if (isVirtualModel(tag)) continue;
      postJson<ShowResponse>('/api/show', { model: tag.name }, controller.signal).then(
        (show) => setShows((old) => ({ ...old, [tag.name]: show })),
        () => undefined, // The details sheet shows the real error.
      );
    }
    return () => controller.abort();
  }, [data]);

  const split = useMemo(() => splitModels(data?.models ?? [], data?.loaded ?? [], shows), [data, shows]);
  return { ...split, loading: loading && !data, error, reload };
}
