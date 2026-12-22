import { FolderOpen } from 'lucide-react';
import { useLoad } from '../../hooks.js';
import { formatBytes } from '../../lib/format.js';
import { loadModelsDir, type ModelsDirInfo } from '../../lib/modelsDirApi.js';
import { Badge, Card, Progress, Skeleton } from '../../ui/index.js';

/** Percent of the disk that models use, or null when the server cannot tell. */
export function usedPercent(info: Pick<ModelsDirInfo, 'usedBytes' | 'freeBytes'>): number | null {
  if (info.usedBytes === null || info.freeBytes === null) return null;
  const total = info.usedBytes + info.freeBytes;
  return total > 0 ? (info.usedBytes / total) * 100 : null;
}

const bytesOrDash = (value: number | null): string => (value === null ? '-' : formatBytes(value));

/** Where the models live, how much space they use, and a warning when Ollama keeps them somewhere else. */
export function ModelsDirCard() {
  const { data, loading } = useLoad(loadModelsDir);
  if (loading && !data) return <Skeleton className="h-24 w-full rounded-lg" />;
  if (!data) return null;
  const percent = usedPercent(data);
  return (
    <Card className="flex flex-col gap-3 p-4 md:p-5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="grid size-9 shrink-0 place-items-center rounded-md bg-surface-2 text-muted shadow-[inset_0_0_0_1px_var(--border)]">
          <FolderOpen size={17} aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="label-caps text-muted">Models folder</p>
          <p className="break-all font-mono text-xs leading-5 text-fg">{data.path}</p>
        </div>
        <Badge tone={data.inSync ? 'success' : 'danger'} dot>{data.inSync ? 'In sync' : 'Not in sync'}</Badge>
      </div>
      {data.exists ? (
        <div className="flex flex-col gap-1.5">
          {percent !== null && <Progress value={percent} aria-label="Disk space used by models" />}
          <p className="text-xs tabular-nums text-subtle">Used {bytesOrDash(data.usedBytes)} · Free {bytesOrDash(data.freeBytes)}</p>
        </div>
      ) : (
        <p className="text-[13px] text-muted">The folder does not exist yet.</p>
      )}
      {!data.inSync && (
        <p className="text-[13px] leading-5 text-warn">
          Some installed models are not in this folder. Run <code className="font-mono text-xs text-fg">setup-models-folder.bat</code> once, then restart Ollama.
        </p>
      )}
    </Card>
  );
}
