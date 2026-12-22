import { RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { errorText } from '../../lib/format.js';
import { Button, Progress, useToast } from '../../ui/index.js';
import { loadJobs, reindexAll, type JobsResponse } from './api.js';
import { jobView } from './logic.js';

const POLL_MS = 1500;

interface Props {
  /** Called when a job ends, so the document list shows the new state. */
  onFinished: () => void;
}

/** The "Re-embed all" button with the progress of the background job. */
export function ReindexBar({ onFinished }: Props) {
  const { toast } = useToast();
  const [jobs, setJobs] = useState<JobsResponse | null>(null);
  const [starting, setStarting] = useState(false);
  const view = jobView(jobs);
  const running = view?.running ?? false;

  const refresh = useCallback(async (signal?: AbortSignal): Promise<JobsResponse | null> => {
    try {
      const next = await loadJobs(signal);
      setJobs(next);
      return next;
    } catch {
      return null; // The next poll tries again.
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void refresh(controller.signal);
    return () => controller.abort();
  }, [refresh]);

  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => {
      void refresh().then((next) => {
        if (next && jobView(next)?.running === false) onFinished();
      });
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [running, refresh, onFinished]);

  const start = async (onlyUnembedded: boolean): Promise<void> => {
    setStarting(true);
    try {
      await reindexAll(onlyUnembedded);
      await refresh();
    } catch (reason) {
      toast({ title: 'Could not start the re-embed', description: errorText(reason), variant: 'error' });
    } finally {
      setStarting(false);
    }
  };

  const unembedded = jobs?.unembedded ?? 0;
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        {unembedded > 0 && (
          <Button variant="secondary" disabled={running || starting} onClick={() => void start(true)}>
            Embed {unembedded} waiting {unembedded === 1 ? 'file' : 'files'}
          </Button>
        )}
        <Button variant="secondary" disabled={running || starting} onClick={() => void start(false)}>
          <RefreshCw size={15} aria-hidden="true" className={running ? 'animate-spin' : undefined} />Re-embed all
        </Button>
      </div>
      {view && (running || view.failed > 0) && (
        <div className="flex flex-col gap-2 rounded-md bg-surface-2 px-3 py-2.5 shadow-[inset_0_0_0_1px_var(--border)]" role="status">
          <p className="text-[12.5px] text-muted">
            {running ? 'Re-embedding' : 'Last re-embed finished'}: {view.done + view.failed} of {view.total}
            {view.failed > 0 && <span className="text-danger"> · {view.failed} failed</span>}
          </p>
          {running && <Progress aria-label="Re-embed progress" value={view.percent} />}
          {!running && view.errors.slice(0, 3).map((item) => (
            <p key={`${item.name}-${item.message}`} className="text-[12px] text-danger">{item.name}: {item.message}</p>
          ))}
        </div>
      )}
    </div>
  );
}
