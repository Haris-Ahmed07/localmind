import { useCallback } from 'react';
import { useLoad } from '../../hooks.js';
import { postJson } from '../../lib/api.js';
import { formatBytes, formatDate } from '../../lib/format.js';
import { moeLabel, parseModelInsight } from '../../lib/insight.js';
import type { ShowResponse } from '../../lib/types.js';
import { CodeBlock, KeyValue, Sheet, Skeleton } from '../../ui/index.js';
import { ErrorNotice } from './ErrorNotice.js';
import { virtualInfo, type ModelRow } from './modelRows.js';

interface Props {
  row: ModelRow;
  virtual: boolean;
  onClose: () => void;
}

const orUnknown = (value: string | number | null): string => (value === null ? 'Unknown' : String(value));

function RealDetails({ row }: { row: ModelRow }) {
  const model = row.name;
  const load = useCallback((signal: AbortSignal) => postJson<ShowResponse>('/api/show', { model }, signal), [model]);
  const { data, error, loading, reload } = useLoad(load);
  const insight = parseModelInsight(data?.model_info);
  const moe = moeLabel(insight);
  return (
    <div className="ux flex flex-col gap-5">
      <KeyValue
        items={[
          { label: 'Size', value: formatBytes(row.size) },
          { label: 'Family', value: orUnknown(row.family) },
          { label: 'Parameters', value: orUnknown(row.params) },
          { label: 'Quantization', value: orUnknown(row.quant) },
          { label: 'Modified', value: formatDate(row.modified) },
          ...(data
            ? [
                { label: 'Context length', value: orUnknown(insight.contextLength) },
                { label: 'Layers', value: orUnknown(insight.blockCount) },
                ...(moe ? [{ label: 'MoE', value: moe }] : []),
              ]
            : []),
        ]}
      />
      <ErrorNotice message={error} onRetry={reload} />
      {loading && !data && (
        <div className="flex flex-col gap-3" aria-busy="true">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-20 w-full" />
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-28 w-full" />
        </div>
      )}
      {data && (
        <>
          <Block title="Parameters" code={data.parameters} />
          <Block title="Template" code={data.template} />
          <Block title="Modelfile" code={data.modelfile} />
        </>
      )}
    </div>
  );
}

function Block({ title, code }: { title: string; code: string | undefined }) {
  return (
    <section className="flex flex-col gap-2">
      <h4 className="text-[13px] font-medium text-muted">{title}</h4>
      <CodeBlock code={code?.trim() || '(none)'} />
    </section>
  );
}

export function DetailsSheet({ row, virtual, onClose }: Props) {
  const info = virtual ? virtualInfo(row.name) : null;
  return (
    <Sheet open onOpenChange={(open) => !open && onClose()} title={row.name} description={info ? info.kind : 'Model details'} size="lg">
      {info ? (
        <KeyValue items={[{ label: 'Kind', value: info.kind }, { label: 'Name', value: row.name, mono: true }, { label: 'About', value: info.description }]} />
      ) : (
        <RealDetails row={row} />
      )}
    </Sheet>
  );
}
