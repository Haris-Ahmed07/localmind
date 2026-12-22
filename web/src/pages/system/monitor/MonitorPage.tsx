import { StatusDot } from '../../../ui/index.js';
import { usePolling } from '../../../hooks.js';
import { apiJson } from '../../../lib/api.js';
import { loadQueue } from '../../../lib/harnessApi.js';
import type { GpuResult, LogEntry, PsModel } from '../../../lib/types.js';
import { Section } from '../../../ui/index.js';
import { GpuHero } from './GpuHero.js';
import { LoadedModels } from './LoadedModels.js';
import { QueuePanel } from './QueuePanel.js';
import { RequestLog } from './RequestLog.js';

const POLL_MS = 2000;
const LOG_LIMIT = 100;

const loadGpu = (signal: AbortSignal): Promise<GpuResult> => apiJson<GpuResult>('/admin/gpu', undefined, signal);
const loadPs = (signal: AbortSignal): Promise<PsModel[]> => apiJson<{ models: PsModel[] }>('/api/ps', undefined, signal).then((d) => d.models ?? []);
const loadLogs = (signal: AbortSignal): Promise<LogEntry[]> => apiJson<LogEntry[]>(`/admin/logs?limit=${LOG_LIMIT}`, undefined, signal);

export function MonitorPage() {
  const gpu = usePolling(loadGpu, POLL_MS);
  const ps = usePolling(loadPs, POLL_MS);
  const logs = usePolling(loadLogs, POLL_MS);
  const queue = usePolling(loadQueue, POLL_MS);
  const error = gpu.error ?? ps.error ?? logs.error ?? queue.error;
  return (
    <div className="ux flex flex-col gap-8">
      <div className="flex items-center gap-2 text-[13px] text-muted">
        <StatusDot tone={error ? 'danger' : 'success'} pulse={!error} label={error ? 'Connection problem' : 'Live'} />
        {error ? 'Connection problem. Retrying every 2 seconds.' : 'Live. Updates every 2 seconds.'}
      </div>
      {error && <p role="alert" className="-mt-4 rounded-lg bg-danger-soft px-4 py-3 text-sm text-danger">{error}</p>}
      <Section title="GPU" description="Memory, load and heat of the graphics card."><GpuHero gpu={gpu.data} /></Section>
      <Section title="Loaded models" description="Models in memory right now."><LoadedModels models={ps.data} /></Section>
      <Section title="Queue" description="Requests that run or wait for a slot."><QueuePanel queue={queue.data} /></Section>
      <Section title="Requests" description="The last 100 requests."><RequestLog logs={logs.data} /></Section>
    </div>
  );
}
