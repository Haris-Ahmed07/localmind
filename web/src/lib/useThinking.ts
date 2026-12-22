import { useEffect, useState } from 'react';
import { postJson } from './api.js';
import { classifyThinking, type ThinkingMode } from './thinkingMode.js';

/** The thinking mode from /api/show. Null while loading or when the lookup failed (the UI then does not block). */
export function useModelThinkingMode(model: string | null): ThinkingMode | null {
  const [result, setResult] = useState<{ model: string; mode: ThinkingMode } | null>(null);

  useEffect(() => {
    if (!model) return;
    const controller = new AbortController();
    postJson<{ capabilities?: string[]; template?: string }>('/api/show', { model }, controller.signal).then(
      (show) => setResult({ model, mode: classifyThinking(show.capabilities ?? [], show.template ?? '') }),
      () => undefined,
    );
    return () => controller.abort();
  }, [model]);

  return result !== null && result.model === model ? result.mode : null;
}

