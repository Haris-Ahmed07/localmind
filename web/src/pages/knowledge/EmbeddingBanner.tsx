import { AlertTriangle } from 'lucide-react';
import { useLoad } from '../../hooks.js';
import { apiJson } from '../../lib/api.js';
import { EMBEDDING_SUGGESTIONS, embeddingStatus, loadHarness, type EmbeddingStatus } from '../../lib/harnessApi.js';
import type { TagModel } from '../../lib/types.js';

async function loadStatus(signal: AbortSignal): Promise<EmbeddingStatus> {
  const [harness, tags] = await Promise.all([loadHarness(signal), apiJson<{ models: TagModel[] }>('/api/tags', undefined, signal)]);
  return embeddingStatus(harness.settings.agent.embeddingModel, (tags.models ?? []).map((m) => m.name));
}

/** Warns when uploads cannot be embedded. Shows nothing while the model is fine or the check fails. */
export function EmbeddingBanner() {
  const { data } = useLoad(loadStatus);
  if (data === null || data === 'ok') return null;
  return (
    <div role="status" className="flex items-start gap-3 rounded-lg bg-warn/10 px-4 py-3 text-[13px] leading-5 text-fg shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--warn)_30%,transparent)]">
      <AlertTriangle size={16} className="mt-0.5 shrink-0 text-warn" aria-hidden="true" />
      <p className="min-w-0">
        <span className="font-medium">{data === 'not-set' ? 'No embedding model is set.' : 'The embedding model is not installed.'}</span>{' '}
        Search needs one. Files you upload are saved, and become searchable after you{' '}
        <a href="#/pull" className="font-medium text-accent underline underline-offset-2">pull {EMBEDDING_SUGGESTIONS.join(' or ')}</a>{' '}
        and choose it in the Harness page.
      </p>
    </div>
  );
}
