import { useEffect, useState } from 'react';
import { isAbort } from '../../lib/api.js';
import { errorText, formatBytes } from '../../lib/format.js';
import { FIT_LABEL, loadQuants, type Fit, type Quant } from '../../lib/hf.js';
import { Badge, DataTable, EmptyState, type Column, type RowAction, type Tone } from '../../ui/index.js';
import { ErrorNotice } from './ErrorNotice.js';

const FIT_TONE: Record<Fit, Tone> = { fits: 'success', partial: 'warning', 'too-big': 'danger' };
const FIT_SHORT: Record<Fit, string> = { fits: 'Fits', partial: 'Partial offload', 'too-big': 'Too big' };

const COLUMNS: Column<Quant>[] = [
  { key: 'tag', header: 'Quant', sortValue: (q) => q.tag, cell: (q) => <span className="font-mono text-xs font-medium">{q.tag}</span> },
  {
    key: 'size',
    header: 'Size',
    align: 'right',
    sortValue: (q) => q.sizeBytes,
    cell: (q) => `${formatBytes(q.sizeBytes)}${q.files > 1 ? ` · ${q.files} files` : ''}`,
  },
  {
    key: 'fit',
    header: '8 GB VRAM',
    sortValue: (q) => q.fit,
    cell: (q) => <Badge tone={FIT_TONE[q.fit]} dot title={FIT_LABEL[q.fit]}>{FIT_SHORT[q.fit]}</Badge>,
  },
];

interface Props {
  repo: string;
  disabled: boolean;
  onChoose: (pullName: string) => void;
}

/** The quants of one Hugging Face repo, with a flag for 8 GB VRAM. "Use" puts the name in the pull box. */
export function HfQuants({ repo, disabled, onChoose }: Props) {
  const [quants, setQuants] = useState<Quant[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setQuants(null);
    setError(null);
    loadQuants(repo, controller.signal).then((result) => setQuants(result.quants), (reason: unknown) => {
      if (!isAbort(reason)) setError(errorText(reason));
    });
    return () => controller.abort();
  }, [repo, attempt]);

  const actions: RowAction<Quant>[] = [
    { label: 'Use', onSelect: (quant) => onChoose(quant.pullName), disabled: (quant) => disabled || quant.fit === 'too-big' },
  ];

  if (error) return <ErrorNotice message={error} onRetry={() => setAttempt((n) => n + 1)} />;
  return (
    <DataTable
      caption={`Quants of ${repo}`}
      rows={quants ?? []}
      columns={COLUMNS}
      rowKey={(quant) => quant.tag}
      actions={actions}
      loading={quants === null}
      empty={<EmptyState title="No quants found" text="This repo has no GGUF files with a quant tag." />}
    />
  );
}
