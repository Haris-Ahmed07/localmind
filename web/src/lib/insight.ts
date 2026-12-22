export interface ModelInsight {
  blockCount: number | null;
  contextLength: number | null;
  expertCount: number | null;
  expertUsedCount: number | null;
}

function numberBySuffix(info: Record<string, unknown>, suffix: string): number | null {
  for (const [key, value] of Object.entries(info)) {
    if (key.endsWith(suffix) && typeof value === 'number') return value;
  }
  return null;
}

/** Keys look like "qwen3.block_count", so the match is on the suffix. */
export function parseModelInsight(modelInfo: Record<string, unknown> | undefined): ModelInsight {
  const info = modelInfo ?? {};
  return {
    blockCount: numberBySuffix(info, '.block_count'),
    contextLength: numberBySuffix(info, '.context_length'),
    expertCount: numberBySuffix(info, '.expert_count'),
    expertUsedCount: numberBySuffix(info, '.expert_used_count'),
  };
}

export function moeLabel(insight: ModelInsight): string | null {
  if (insight.expertCount === null || insight.expertCount < 1) return null;
  const active = insight.expertUsedCount === null ? '' : `, ${insight.expertUsedCount} active`;
  return `${insight.expertCount} experts${active}`;
}

export type GpuSplit = '100% GPU' | 'partial offload' | 'CPU only';

export interface GpuShare {
  percent: number;
  label: GpuSplit;
}

export function gpuShare(size: number, sizeVram: number): GpuShare {
  const percent = size > 0 ? Math.min(100, Math.round((sizeVram / size) * 100)) : 0;
  if (percent >= 100) return { percent, label: '100% GPU' };
  return { percent, label: percent <= 0 ? 'CPU only' : 'partial offload' };
}
