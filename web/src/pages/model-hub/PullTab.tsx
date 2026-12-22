import { ExternalLink, Search, X } from 'lucide-react';
import { useRef, useState, type FormEvent } from 'react';
import { isAbort, streamNdjson } from '../../lib/api.js';
import { errorText } from '../../lib/format.js';
import { checkPullName, repoOf } from '../../lib/hf.js';
import { Badge, Button, Card, Input, useToast } from '../../ui/index.js';
import { ErrorNotice } from './ErrorNotice.js';
import { Group } from './Group.js';
import { HfQuants } from './HfQuants.js';
import { PullProgressCard, type PullProgress } from './PullProgressCard.js';
import { nextSpeed, type SpeedState } from './pullStats.js';
import { SuggestionCards } from './SuggestionCards.js';

const LIBRARY_URL = 'https://ollama.com/library';

function toProgress(value: unknown): PullProgress | null {
  if (typeof value !== 'object' || value === null) return null;
  const line = value as Record<string, unknown>;
  if (typeof line.error === 'string') throw new Error(line.error);
  return {
    status: typeof line.status === 'string' ? line.status : '',
    completed: typeof line.completed === 'number' ? line.completed : 0,
    total: typeof line.total === 'number' ? line.total : 0,
  };
}

export function PullTab({ onPulled }: { onPulled: () => void }) {
  const [name, setName] = useState('');
  const [progress, setProgress] = useState<PullProgress | null>(null);
  const [speed, setSpeed] = useState<SpeedState | null>(null);
  const [pulling, setPulling] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [browsing, setBrowsing] = useState(false);
  const [target, setTarget] = useState('');
  const controller = useRef<AbortController | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const { toast } = useToast();
  const check = checkPullName(name);
  const repo = check.kind === 'hf' ? repoOf(check.name) : null;

  const choose = (value: string): void => {
    setName(value);
    setBrowsing(false);
    input.current?.focus();
  };

  const pull = async (): Promise<void> => {
    if (check.kind === 'invalid') {
      setError(check.reason);
      return;
    }
    const model = check.kind === 'hf' ? check.name : name.trim();
    setName(model);
    setTarget(model);
    const abort = new AbortController();
    controller.current = abort;
    setPulling(true);
    setError(null);
    setSpeed(null);
    setProgress({ status: 'Starting…', completed: 0, total: 0 });
    let succeeded = false;
    try {
      await streamNdjson('/api/pull', { model }, abort.signal, (value) => {
        const next = toProgress(value);
        if (!next) return;
        setProgress(next);
        if (next.total > 0) setSpeed((old) => nextSpeed(old, { key: `${next.status}|${next.total}`, completed: next.completed, at: Date.now() }));
        succeeded = next.status === 'success';
      });
      if (succeeded) toast({ title: 'Model ready', description: model, variant: 'success' });
    } catch (reason) {
      if (isAbort(reason)) toast({ title: 'Pull cancelled', description: model });
      else {
        const message = errorText(reason);
        setError(message);
        toast({ title: 'Pull failed', description: message, variant: 'error' });
      }
    } finally {
      setPulling(false);
      if (succeeded) onPulled();
    }
  };

  const submit = (event: FormEvent): void => {
    event.preventDefault();
    if (!pulling && name.trim() !== '') void pull();
  };

  return (
    <div className="ux flex flex-col gap-8">
      <Card className="flex flex-col gap-3 p-4 md:p-5">
        <form onSubmit={submit} className="flex flex-col gap-3 sm:flex-row">
          <div className="relative min-w-0 flex-1">
            <Search size={18} aria-hidden="true" className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-subtle" />
            <Input
              ref={input}
              aria-label="Model name"
              value={name}
              placeholder="qwen3:8b or hf.co/user/repo:Q4_K_M"
              disabled={pulling}
              autoComplete="off"
              spellCheck={false}
              className="h-14 rounded-xl pl-11 pointer-coarse:h-14"
              onChange={(e) => { setName(e.target.value); setBrowsing(false); }}
            />
          </div>
          {pulling ? (
            <Button variant="secondary" className="h-14 rounded-xl px-6 pointer-coarse:h-14" onClick={() => controller.current?.abort()}>
              <X size={16} aria-hidden="true" />Cancel
            </Button>
          ) : (
            <Button type="submit" variant="primary" className="h-14 rounded-xl px-8 pointer-coarse:h-14" disabled={name.trim() === ''}>Pull</Button>
          )}
        </form>
        {check.kind === 'invalid' && <p className="text-[13px] text-warn">{check.reason}</p>}
        {check.kind === 'hf' && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-[13px] text-muted">
            <Badge tone="accent">Hugging Face</Badge>
            <code className="min-w-0 flex-1 break-all font-mono text-xs text-fg">{check.name}</code>
            <Button size="sm" variant="secondary" className="pointer-coarse:h-11" disabled={pulling || repo === null || browsing} onClick={() => setBrowsing(true)}>Browse quants</Button>
          </div>
        )}
        {check.kind === 'plain' && !pulling && <p className="text-xs text-subtle">An Ollama name, or a Hugging Face link. Add :quant to pick a file.</p>}
      </Card>
      <ErrorNotice message={error} />
      {progress && <PullProgressCard model={target} progress={progress} pulling={pulling} bytesPerSec={speed?.bytesPerSec ?? null} />}
      {browsing && repo && (
        <Group title="Quants" description={repo}>
          <HfQuants repo={repo} disabled={pulling} onChoose={choose} />
        </Group>
      )}
      <Group title="Suggested for 8 GB VRAM" description="Click a card to fill the box above.">
        <SuggestionCards disabled={pulling} onPick={choose} />
      </Group>
      <Group title="Hugging Face GGUF tips">
        <Card className="flex flex-col gap-3 p-4 text-[13px] leading-5 text-muted md:p-5">
          <ul className="m-0 flex list-disc flex-col gap-1.5 pl-5">
            <li>Paste <code className="font-mono text-xs text-fg">hf.co/&lt;user&gt;/&lt;repo&gt;</code> or a huggingface.co link. Add <code className="font-mono text-xs text-fg">:&lt;quant&gt;</code> to pick a file.</li>
            <li><code className="font-mono text-xs text-fg">IQ4_XS</code> and <code className="font-mono text-xs text-fg">Q4_K_M</code> are the best balance on 8 GB.</li>
            <li>Unsloth "UD" dynamic quants are often smarter at the same size.</li>
          </ul>
          <a href={LIBRARY_URL} target="_blank" rel="noreferrer noopener" className="inline-flex w-fit items-center gap-1.5 text-accent hover:underline">
            Browse all models on ollama.com/library<ExternalLink size={13} aria-hidden="true" />
          </a>
        </Card>
      </Group>
    </div>
  );
}
