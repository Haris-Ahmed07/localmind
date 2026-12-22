import { useCallback } from 'react';
import { usePolling } from '../hooks.js';
import { apiJson } from '../lib/api.js';
import type { GpuResult, ServerInfo } from '../lib/types.js';
import { cn } from '../ui/cn.js';

const GPU_POLL_MS = 10_000;
const loadGpu = (signal: AbortSignal): Promise<GpuResult> => apiJson<GpuResult>('/admin/gpu', undefined, signal);

/** Ollama status, its version and a mini bar for the VRAM of the first GPU. */
export function StatusPill({ info, onOpen }: { info: ServerInfo | null; onOpen: () => void }) {
  const load = useCallback(loadGpu, []);
  const { data: gpu } = usePolling(load, GPU_POLL_MS);
  const reachable = info?.ollama.reachable === true;
  const card = gpu?.available ? gpu.gpus[0] : undefined;
  const used = card?.memoryUsedMb ?? null;
  const total = card?.memoryTotalMb ?? null;
  const percent = used !== null && total ? Math.min(100, Math.round((used / total) * 100)) : null;
  const label = info === null ? 'Connecting' : reachable ? `Ollama ${info.ollama.version ?? ''}`.trim() : 'Ollama is down';

  return (
    <button
      type="button"
      onClick={onOpen}
      className="ux group flex min-h-11 w-full min-w-0 flex-1 flex-col justify-center gap-1.5 rounded-md bg-surface-2 px-3 py-2 text-left shadow-[inset_0_0_0_1px_var(--border)] transition-colors duration-150 hover:bg-surface-3"
      aria-label={`${label}${percent !== null ? `, GPU memory ${percent} percent used` : ''}. Open Monitor.`}
    >
      <span className="flex items-center gap-2 text-xs font-medium text-fg">
        <span className={cn('size-1.5 rounded-full', info === null ? 'bg-subtle' : reachable ? 'bg-ok' : 'bg-danger')} aria-hidden="true" />
        <span className="truncate">{label}</span>
      </span>
      {percent !== null && used !== null && total !== null && (
        <span className="flex items-center gap-2">
          <span className="h-1 flex-1 overflow-hidden rounded-full bg-surface-3 group-hover:bg-bg" aria-hidden="true">
            <span className="block h-full rounded-full bg-accent transition-[width] duration-500" style={{ width: `${percent}%` }} />
          </span>
          <span className="shrink-0 text-[11px] tabular-nums text-subtle">{(used / 1024).toFixed(1)} / {(total / 1024).toFixed(0)} GB</span>
        </span>
      )}
    </button>
  );
}
