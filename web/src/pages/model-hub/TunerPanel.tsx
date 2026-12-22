import { Check, Play, Square } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { apiFetch, apiJson, isAbort, jsonInit } from '../../lib/api.js';
import { errorText, formatNumber } from '../../lib/format.js';
import type { ModelInsight } from '../../lib/insight.js';
import type { PresetMap } from '../../lib/types.js';
import { configToOptions, contextChoices, MAX_RUNS, nextCandidate, pickBest, type TuneConfig, type TuneResult } from '../../lib/tuner.js';
import { runBenchmark } from '../../lib/tunerRun.js';
import { Badge, Button, DataTable, Field, Progress, Select, Sheet, useToast, type Column } from '../../ui/index.js';
import { ErrorNotice } from './ErrorNotice.js';

interface Props {
  model: string;
  insight: ModelInsight;
  isMoe: boolean;
  onClose: () => void;
}

const TUNED_KEYS = ['num_ctx', 'num_thread', 'num_batch', 'num_gpu'];

function describe(config: TuneConfig): string {
  return [
    `ctx ${config.num_ctx}`,
    `threads ${config.num_thread ?? 'auto'}`,
    `batch ${config.num_batch ?? 'auto'}`,
    `gpu layers ${config.num_gpu ?? 'auto'}`,
  ].join(' · ');
}

export function TunerPanel({ model, insight, isMoe, onClose }: Props) {
  const choices = contextChoices(insight.contextLength);
  const [minContext, setMinContext] = useState(choices.includes(8192) ? 8192 : (choices[0] as number));
  const [results, setResults] = useState<TuneResult[]>([]);
  const [running, setRunning] = useState<TuneConfig | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [applied, setApplied] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const { toast } = useToast();

  // Closing the sheet must stop the benchmark. Each run reloads the model.
  useEffect(() => () => controller.current?.abort(), []);

  const best = pickBest(results);
  const sorted = [...results].sort((a, b) => (b.genTps ?? -1) - (a.genTps ?? -1));

  const start = async (): Promise<void> => {
    const abort = new AbortController();
    controller.current = abort;
    const collected: TuneResult[] = [];
    setResults([]);
    setError(null);
    setApplied(false);
    try {
      for (;;) {
        const config = nextCandidate({ minContext, modelContext: insight.contextLength, blockCount: insight.blockCount }, collected);
        if (!config) break;
        setRunning(config);
        collected.push(await runBenchmark(model, config, abort.signal));
        setResults([...collected]);
      }
      if (collected[0]?.error) setError(`The baseline run failed: ${collected[0].error}`);
    } catch (reason) {
      if (!isAbort(reason)) setError(errorText(reason));
    } finally {
      setRunning(null);
    }
  };

  const apply = async (): Promise<void> => {
    if (!best) return;
    try {
      setError(null);
      const presets = await apiJson<PresetMap>('/admin/presets');
      const existing = presets[model] ?? {};
      const kept = Object.fromEntries(Object.entries(existing.options ?? {}).filter(([key]) => !TUNED_KEYS.includes(key)));
      const preset = { ...existing, options: { ...kept, ...configToOptions(best.config) } };
      await apiFetch(`/admin/presets/${encodeURIComponent(model)}`, jsonInit('PUT', preset));
      setApplied(true);
      toast({ title: 'Saved to the model defaults', description: JSON.stringify(configToOptions(best.config)), variant: 'success' });
    } catch (reason) {
      setError(errorText(reason));
    }
  };

  const columns: Column<TuneResult>[] = [
    { key: 'config', header: 'Config', cell: (r) => <span className="text-xs">{describe(r.config)}</span> },
    { key: 'gen', header: 'Gen tok/s', align: 'right', sortValue: (r) => r.genTps, cell: (r) => formatNumber(r.genTps) },
    { key: 'prompt', header: 'Prompt tok/s', align: 'right', cell: (r) => formatNumber(r.promptTps, 0) },
    { key: 'load', header: 'Load ms', align: 'right', hideOnMobile: true, cell: (r) => formatNumber(r.loadMs, 0) },
    { key: 'gpu', header: 'GPU %', align: 'right', cell: (r) => formatNumber(r.gpuPercent, 0) },
    {
      key: 'result',
      header: 'Result',
      cell: (r) =>
        r.error ? <Badge tone="danger" title={r.error}>Dropped</Badge> : r === best ? <Badge tone="success" dot>Best</Badge> : null,
    },
  ];

  return (
    <Sheet
      open
      onOpenChange={(open) => !open && onClose()}
      size="lg"
      title="Optimize"
      description={model}
      footer={
        <>
          {best && !running && (
            <Button variant="secondary" onClick={() => void apply()} disabled={applied}>
              {applied ? <><Check size={15} aria-hidden="true" />Saved</> : 'Apply best to this model'}
            </Button>
          )}
          {running ? (
            <Button variant="danger" onClick={() => controller.current?.abort()}><Square size={14} aria-hidden="true" />Cancel</Button>
          ) : (
            <Button variant="primary" onClick={() => void start()}><Play size={14} aria-hidden="true" />{results.length > 0 ? 'Run again' : 'Start'}</Button>
          )}
        </>
      }
    >
      <div className="ux flex flex-col gap-5">
        <p className="text-[13px] leading-5 text-muted">
          Fixed benchmark: about 300 token prompt, 128 tokens out, temperature 0, seed 42. At most {MAX_RUNS} runs. The model reloads for every run.
          {insight.blockCount === null && ' The layer count is unknown, so explicit num_gpu values are skipped.'}
        </p>
        {isMoe && (
          <p className="rounded-md bg-warn/10 p-3 text-[13px] leading-5 text-warn shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--warn)_30%,transparent)]">
            MoE model: the first run uses automatic GPU placement (num_gpu unset). An explicit num_gpu can stop Ollama from placing experts
            automatically. It is kept only when it is faster.
          </p>
        )}
        <Field label="Minimum context">
          <Select
            value={String(minContext)}
            onValueChange={(value) => setMinContext(Number(value))}
            disabled={running !== null}
            options={choices.map((value) => ({ value: String(value), label: String(value) }))}
          />
        </Field>
        {running && (
          <div className="flex flex-col gap-2 rounded-lg bg-surface-2 p-3 shadow-[inset_0_0_0_1px_var(--border)]" role="status">
            <div className="flex items-baseline justify-between gap-3 text-[13px]">
              <span className="font-medium text-fg">Run {results.length + 1} of up to {MAX_RUNS}</span>
              <span className="tabular-nums text-subtle">{results.length} done</span>
            </div>
            <Progress value={(results.length / MAX_RUNS) * 100} aria-label="Optimize progress" />
            <p className="text-xs text-muted">{describe(running)}</p>
            <p className="text-xs text-subtle">The first run loads the model and may take a while.</p>
          </div>
        )}
        <ErrorNotice message={error} />
        {sorted.length > 0 && <DataTable caption="Benchmark results" rows={sorted} columns={columns} rowKey={(r) => describe(r.config)} />}
      </div>
    </Sheet>
  );
}
