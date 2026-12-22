import { useEffect, useRef, useState } from 'react';
import { Check, Play, Square } from 'lucide-react';
import { Badge, Button, DataTable, Progress, Sheet, useToast, type Column } from '../../ui/index.js';
import { ErrorNotice } from './ErrorNotice.js';
import { tunerSteps } from './turboView.js';
import { ApiError, isAbort } from '../../lib/api.js';
import { chatWithoutThinking, modelCanThink, tokensPerSecond } from '../../lib/chat.js';
import { errorText, formatNumber } from '../../lib/format.js';
import { BENCHMARK_PROMPT } from '../../lib/tunerRun.js';
import { deleteTurboProfile, saveTurboProfile, startTurbo, stopTurbo, TUNER_ALIAS, type TurboProfile } from '../../lib/turboApi.js';
import { bestTurboRun, MAX_TURBO_RUNS, nextTurboRun, type TurboCandidate, type TurboRun } from '../../lib/turboTuner.js';

interface Props {
  alias: string;
  profile: TurboProfile;
  blockCount: number | null;
  onSaved: () => void;
  onClose: () => void;
}

const BENCHMARK_OPTIONS = { num_predict: 128, temperature: 0, seed: 42 };

function candidateProfile(base: TurboProfile, candidate: TurboCandidate): TurboProfile {
  const next: TurboProfile = { ...base, nCpuMoe: candidate.nCpuMoe };
  delete next.cpuMoe;
  if (candidate.threads !== undefined) next.threads = candidate.threads;
  return next;
}

/** Starts the temporary profile and measures it. A start failure (out of memory) is a failed run, not an error. */
async function measure(base: TurboProfile, candidate: TurboCandidate, signal: AbortSignal): Promise<TurboRun> {
  const failed = (error: string): TurboRun => ({ ...candidate, ok: false, genTps: null, promptTps: null, error });
  await saveTurboProfile(TUNER_ALIAS, candidateProfile(base, candidate));
  await stopTurbo();
  try {
    await startTurbo(TUNER_ALIAS, signal);
    const result = await chatWithoutThinking(
      { model: `turbo/${TUNER_ALIAS}`, stream: true, options: BENCHMARK_OPTIONS, messages: [{ role: 'user', content: BENCHMARK_PROMPT }] },
      signal,
      undefined,
      { priority: 'background', thinking: await modelCanThink(`turbo/${TUNER_ALIAS}`, signal) },
    );
    return {
      ...candidate,
      ok: true,
      genTps: tokensPerSecond(result.stats.evalCount, result.stats.evalDuration),
      promptTps: tokensPerSecond(result.stats.promptEvalCount, result.stats.promptEvalDuration),
    };
  } catch (error) {
    if (signal.aborted || !(error instanceof ApiError)) throw error;
    return failed(error.message);
  }
}

export function TurboTuner({ alias, profile, blockCount, onSaved, onClose }: Props) {
  const [runs, setRuns] = useState<TurboRun[]>([]);
  const [current, setCurrent] = useState<TurboCandidate | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [applied, setApplied] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const { toast } = useToast();
  const best = bestTurboRun(runs);

  // Closing the sheet stops the run. The loop then cleans up the temporary profile.
  useEffect(() => () => controller.current?.abort(), []);

  const start = async (): Promise<void> => {
    if (blockCount === null) return;
    const abort = new AbortController();
    controller.current = abort;
    const collected: TurboRun[] = [];
    setRuns([]);
    setError(null);
    setApplied(false);
    setRunning(true);
    try {
      for (let next = nextTurboRun(blockCount, collected); next; next = nextTurboRun(blockCount, collected)) {
        setCurrent(next);
        collected.push(await measure(profile, next, abort.signal));
        setRuns([...collected]);
      }
    } catch (reason) {
      if (!isAbort(reason)) setError(errorText(reason));
    } finally {
      setRunning(false);
      setCurrent(null);
      // The temporary profile and its server must not stay behind.
      await stopTurbo().catch(() => undefined);
      await deleteTurboProfile(TUNER_ALIAS).catch(() => undefined);
    }
  };

  const apply = async (): Promise<void> => {
    if (!best) return;
    try {
      await saveTurboProfile(alias, candidateProfile(profile, best));
      setApplied(true);
      toast({ title: 'Saved to the profile', description: `turbo/${alias}`, variant: 'success' });
      onSaved();
    } catch (reason) {
      setError(errorText(reason));
    }
  };

  const steps = tunerSteps(current?.phase ?? null, runs.map((run) => run.phase));
  const columns: Column<TurboRun>[] = [
    { key: 'phase', header: 'Step', cell: (r) => <span className="capitalize">{r.phase}</span> },
    { key: 'moe', header: 'n-cpu-moe', align: 'right', cell: (r) => r.nCpuMoe },
    { key: 'threads', header: 'Threads', align: 'right', cell: (r) => r.threads ?? 'auto' },
    { key: 'gen', header: 'Gen tok/s', align: 'right', cell: (r) => formatNumber(r.genTps) },
    { key: 'prompt', header: 'Prompt tok/s', align: 'right', hideOnMobile: true, cell: (r) => formatNumber(r.promptTps, 0) },
    {
      key: 'result',
      header: 'Result',
      cell: (r) => (r.ok ? (r === best ? <Badge tone="success" dot>Best</Badge> : <Badge>OK</Badge>) : <Badge tone="danger" title={r.error}>Failed to load</Badge>),
    },
  ];

  return (
    <Sheet
      open
      onOpenChange={(open) => !open && onClose()}
      size="lg"
      title="Turbo tuner"
      description={`turbo/${alias}`}
      footer={
        <>
          {best && !running && (
            <Button variant="secondary" onClick={() => void apply()} disabled={applied}>
              {applied ? <><Check size={15} aria-hidden="true" />Saved</> : 'Apply best to this profile'}
            </Button>
          )}
          {running ? (
            <Button variant="danger" onClick={() => controller.current?.abort()}><Square size={14} aria-hidden="true" />Cancel</Button>
          ) : (
            <Button variant="primary" disabled={blockCount === null} onClick={() => void start()}>
              <Play size={14} aria-hidden="true" />{runs.length > 0 ? 'Run again' : 'Start'}
            </Button>
          )}
        </>
      }
    >
      <div className="ux flex flex-col gap-5">
        <p className="text-[13px] leading-5 text-muted">
          At most {MAX_TURBO_RUNS} runs. Every run restarts llama-server. Ollama models are unloaded.
        </p>
        {blockCount === null && (
          <p className="rounded-md bg-warn/10 p-3 text-[13px] leading-5 text-warn shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--warn)_30%,transparent)]">
            The layer count is unknown. Save the profile with a valid Ollama model first.
          </p>
        )}
        <ol className="m-0 grid list-none grid-cols-1 gap-2 p-0 sm:grid-cols-3" aria-label="Tuner steps">
          {steps.map((step, index) => (
            <li
              key={step.phase}
              aria-current={step.status === 'active' ? 'step' : undefined}
              className={`flex items-center gap-3 rounded-lg p-3 shadow-[inset_0_0_0_1px_var(--border)] ${step.status === 'active' ? 'bg-accent-soft shadow-[inset_0_0_0_1px_var(--accent)]' : 'bg-surface-2'}`}
            >
              <span className={`grid size-6 shrink-0 place-items-center rounded-full text-xs font-semibold tabular-nums ${step.status === 'pending' ? 'bg-surface-3 text-subtle' : 'bg-accent text-accent-fg'}`}>
                {step.status === 'done' ? <Check size={13} strokeWidth={3} aria-hidden="true" /> : index + 1}
              </span>
              <span className="min-w-0">
                <span className="block text-[13px] font-medium text-fg">{step.label}</span>
                <span className="block text-xs text-muted">{step.hint}</span>
              </span>
              <span className="sr-only">{step.status}</span>
            </li>
          ))}
        </ol>
        {running && (
          <div className="flex flex-col gap-2" role="status">
            <div className="flex items-baseline justify-between gap-3 text-[13px]">
              <span className="font-medium text-fg">Run {runs.length + 1} of up to {MAX_TURBO_RUNS}</span>
              {current && <span className="tabular-nums text-subtle">n-cpu-moe {current.nCpuMoe}{current.threads ? ` · ${current.threads} threads` : ''}</span>}
            </div>
            <Progress value={(runs.length / MAX_TURBO_RUNS) * 100} aria-label="Tuner progress" />
          </div>
        )}
        <ErrorNotice message={error} />
        {runs.length > 0 && <DataTable caption="Tuner runs" rows={runs} columns={columns} rowKey={(r) => `${r.nCpuMoe}-${r.threads ?? 'auto'}`} />}
      </div>
    </Sheet>
  );
}
