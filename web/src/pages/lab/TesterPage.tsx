import { Download, Play, Square, TestTubeDiagonal, Trash2 } from 'lucide-react';
import { useCallback, useRef, useState } from 'react';
import { useLoad } from '../../hooks.js';
import { apiJson, isAbort } from '../../lib/api.js';
import { errorText } from '../../lib/format.js';
import { runModelTests, type TestSelection } from '../../lib/testRunner.js';
import { loadRecords, mergeRecord, saveRecords, type ModelRecord } from '../../lib/testStore.js';
import type { TagModel } from '../../lib/types.js';
import { Button, Card, CardBody, ConfirmDialog, Progress, Section, Toolbar, useToast } from '../../ui/index.js';
import { DetailSheet } from './DetailSheet.js';
import { Leaderboard } from './Leaderboard.js';
import { ModelMultiSelect } from './ModelMultiSelect.js';
import { SuiteCards } from './SuiteCards.js';

interface RunProgress {
  done: number;
  total: number;
  text: string;
}

export function TesterPage() {
  const load = useCallback((signal: AbortSignal) => apiJson<{ models: TagModel[] }>('/api/tags', undefined, signal).then((d) => d.models ?? []), []);
  const { data: models, error: modelsError, loading: modelsLoading } = useLoad(load);
  const { toast } = useToast();
  const [selected, setSelected] = useState<string[]>([]);
  const [selection, setSelection] = useState<TestSelection>({ speed: true, iq: true, code: true });
  const [records, setRecords] = useState<ModelRecord[]>(loadRecords);
  const [progress, setProgress] = useState<RunProgress | null>(null);
  const [detail, setDetail] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const controller = useRef<AbortController | null>(null);

  const running = progress !== null;
  const nothingSelected = !selection.speed && !selection.iq && !selection.code;

  const run = async (): Promise<void> => {
    const abort = new AbortController();
    controller.current = abort;
    setProgress({ done: 0, total: selected.length, text: 'Starting' });
    let current = records;
    try {
      for (const [index, model] of selected.entries()) {
        const record = await runModelTests(model, selection, abort.signal, (text) =>
          setProgress({ done: index, total: selected.length, text: `${model}: ${text}` }),
        );
        current = mergeRecord(current, record);
        saveRecords(current);
        setRecords(current);
      }
      toast({ title: 'Tests finished', description: `${selected.length} model${selected.length === 1 ? '' : 's'} tested.`, variant: 'success' });
    } catch (reason) {
      if (isAbort(reason)) toast({ title: 'Tests cancelled', variant: 'info' });
      else toast({ title: 'Tests failed', description: errorText(reason), variant: 'error' });
    } finally {
      setProgress(null);
    }
  };

  const exportJson = (): void => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(records, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'localmind-test-results.json';
    link.click();
    URL.revokeObjectURL(url);
  };

  const clear = (): void => {
    saveRecords([]);
    setRecords([]);
    setDetail(null);
    toast({ title: 'Results deleted', variant: 'success' });
  };

  const detailRecord = records.find((record) => record.model === detail) ?? null;

  return (
    <div className="ux flex flex-col gap-8">
      <Toolbar>
        <p className="min-w-0 basis-full text-[13px] text-muted sm:flex-1 sm:basis-0">Models run one at a time. Other loaded models are unloaded first. Code runs in a sandboxed iframe with no network.</p>
        {running ? (
          <Button variant="secondary" className="max-sm:w-full" onClick={() => controller.current?.abort()}><Square size={15} aria-hidden="true" />Cancel</Button>
        ) : (
          <Button variant="primary" className="max-sm:w-full" disabled={selected.length === 0 || nothingSelected} onClick={() => void run()}>
            <Play size={15} aria-hidden="true" />Run tests
          </Button>
        )}
      </Toolbar>

      <Section title="Models" description="Pick the models to test.">
        <ModelMultiSelect models={models} loading={modelsLoading} error={modelsError} selected={selected} onChange={setSelected} disabled={running} />
      </Section>

      <Section title="Test suites" description="Pick what to measure.">
        <SuiteCards selection={selection} onChange={setSelection} disabled={running} />
        {progress && (
          <Card className="mt-3">
            <CardBody className="flex flex-col gap-2.5" aria-live="polite">
              <div className="flex items-baseline justify-between gap-3 text-[13px]">
                <span className="min-w-0 truncate text-fg">{progress.text}</span>
                <span className="shrink-0 tabular-nums text-muted">Model {Math.min(progress.done + 1, progress.total)} of {progress.total}</span>
              </div>
              <Progress value={(progress.done / Math.max(1, progress.total)) * 100} aria-label="Test progress" />
            </CardBody>
          </Card>
        )}
      </Section>

      <Section
        title="Leaderboard"
        description="Best values are highlighted. Select a row for the details."
        actions={
          <>
            <Button size="sm" disabled={records.length === 0} onClick={exportJson}><Download size={14} aria-hidden="true" />Export JSON</Button>
            <Button size="sm" variant="danger" disabled={records.length === 0 || running} onClick={() => setConfirmClear(true)}><Trash2 size={14} aria-hidden="true" />Clear</Button>
          </>
        }
      >
        <Leaderboard records={records} onOpen={setDetail} icon={TestTubeDiagonal} />
      </Section>

      <DetailSheet record={detailRecord} onClose={() => setDetail(null)} />
      <ConfirmDialog
        open={confirmClear}
        onOpenChange={setConfirmClear}
        title="Delete all test results?"
        description="The saved results of every model are removed from this browser."
        confirmLabel="Delete"
        destructive
        onConfirm={clear}
      />
    </div>
  );
}
