import { Cpu } from 'lucide-react';
import { formatNumber } from '../../../lib/format.js';
import type { GpuInfo, GpuResult } from '../../../lib/types.js';
import { Card, CardBody, EmptyState, Skeleton, Stat, cn } from '../../../ui/index.js';
import { memoryTone, percentOf, temperatureTone, type MeterTone } from './monitorLogic.js';

const TONE_STROKE: Record<MeterTone, string> = { normal: 'stroke-accent', warn: 'stroke-warn', danger: 'stroke-danger' };
const RADIUS = 52;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

function VramRing({ percent, tone, used, total }: { percent: number | null; tone: MeterTone; used: number | null; total: number | null }) {
  const filled = ((percent ?? 0) / 100) * CIRCUMFERENCE;
  return (
    <div className="relative size-36 shrink-0 md:size-40" role="img" aria-label={percent === null ? 'VRAM not available' : `VRAM ${percent} percent used, ${formatNumber(used, 0)} of ${formatNumber(total, 0)} MB`}>
      <svg viewBox="0 0 120 120" className="size-full -rotate-90" aria-hidden="true">
        <circle cx="60" cy="60" r={RADIUS} fill="none" strokeWidth="9" className="stroke-surface-3" />
        <circle
          cx="60" cy="60" r={RADIUS} fill="none" strokeWidth="9" strokeLinecap="round"
          strokeDasharray={`${filled} ${CIRCUMFERENCE}`}
          className={cn('transition-[stroke-dasharray] duration-500 ease-out-ux', TONE_STROKE[tone])}
        />
      </svg>
      <div className="absolute inset-0 grid place-content-center text-center">
        <span className="text-3xl font-semibold tabular-nums tracking-[-0.02em] text-fg">{percent ?? '-'}<span className="text-base font-normal text-subtle">%</span></span>
        <span className="text-xs text-subtle">VRAM</span>
      </div>
    </div>
  );
}

function GpuCard({ gpu }: { gpu: GpuInfo }) {
  const percent = percentOf(gpu.memoryUsedMb, gpu.memoryTotalMb);
  const tempTone = temperatureTone(gpu.temperatureC);
  return (
    <Card>
      <CardBody className="flex flex-col gap-5 md:p-6">
        <div className="flex items-center gap-2">
          <Cpu size={16} aria-hidden="true" className="text-muted" />
          <h3 className="min-w-0 truncate text-[15px] font-semibold text-fg">{gpu.name}</h3>
        </div>
        <div className="flex flex-col items-center gap-6 sm:flex-row sm:items-center">
          <VramRing percent={percent} tone={memoryTone(percent)} used={gpu.memoryUsedMb} total={gpu.memoryTotalMb} />
          <div className="grid w-full flex-1 grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="VRAM used" value={formatNumber(gpu.memoryUsedMb, 0)} unit="MB" hint={`of ${formatNumber(gpu.memoryTotalMb, 0)} MB`} />
            <Stat label="Utilization" value={formatNumber(gpu.utilizationPercent, 0)} unit="%" />
            <Stat
              label="Temperature"
              value={formatNumber(gpu.temperatureC, 0)}
              unit="°C"
              hint={tempTone === 'normal' ? undefined : tempTone === 'warn' ? 'Running warm' : 'Too hot'}
              className={tempTone === 'danger' ? 'text-danger' : undefined}
            />
            <Stat label="Power" value={formatNumber(gpu.powerW, 0)} unit="W" />
          </div>
        </div>
      </CardBody>
    </Card>
  );
}

export function GpuHero({ gpu }: { gpu: GpuResult | null }) {
  if (!gpu) return <Card><CardBody className="flex gap-6"><Skeleton className="size-36 rounded-full" /><div className="grid flex-1 grid-cols-2 gap-3"><Skeleton className="h-24" /><Skeleton className="h-24" /></div></CardBody></Card>;
  if (!gpu.available) {
    return <Card><EmptyState icon={Cpu} title="No GPU data" text="nvidia-smi was not found, so GPU stats are not available on this server." /></Card>;
  }
  return <div className="flex flex-col gap-3">{gpu.gpus.map((item) => <GpuCard key={item.name} gpu={item} />)}</div>;
}
