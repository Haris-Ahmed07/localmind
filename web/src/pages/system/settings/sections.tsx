import { Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useLoad } from '../../../hooks.js';
import { clearCache, embeddingStatus, loadCacheStats, loadWebSearchInfo, TOOL_NAMES, type HarnessSettings, type ToolName, type ToolStatus } from '../../../lib/harnessApi.js';
import { errorText, formatBytes } from '../../../lib/format.js';
import { summarizerHint } from '../../../lib/summarizerHint.js';
import type { TagModel } from '../../../lib/types.js';
import { Badge, Button, Card, CardBody, CardFooter, Field, Input, NumberInput, Section, Slider, useToast } from '../../../ui/index.js';
import { ModelSelect, SwitchRow } from './controls.js';
import { collectionsText, numberOrNaN, parseCollections } from './form.js';

export interface SectionProps {
  draft: HarnessSettings;
  models: string[];
  patch: <K extends keyof HarnessSettings>(key: K, change: Partial<HarnessSettings[K]>) => void;
}

const GRID = 'grid gap-4 md:grid-cols-2';

export function QueueSection({ draft, patch }: SectionProps) {
  const { queue } = draft;
  return (
    <Section title="Queue" description="Requests above the limit wait in line.">
      <Card>
        <CardBody className={GRID}>
          <Field label="Max concurrent" hint="Requests that run at the same time. 1 to 16."><NumberInput value={queue.maxConcurrent} onChange={(n) => patch('queue', { maxConcurrent: numberOrNaN(n) })} min={1} max={16} /></Field>
          <Field label="Queue limit" hint="Waiting requests before the server says it is full."><NumberInput value={queue.maxQueue} onChange={(n) => patch('queue', { maxQueue: numberOrNaN(n) })} min={1} max={1000} /></Field>
          <Field label="Timeout (s)" hint="How long a request may wait in line."><NumberInput value={queue.timeoutS} onChange={(n) => patch('queue', { timeoutS: numberOrNaN(n) })} min={1} max={86400} /></Field>
          <Field label="Max swap delay (s)" hint="How long the queue favors the loaded model. 0 turns it off."><NumberInput value={queue.maxSwapDelayS} onChange={(n) => patch('queue', { maxSwapDelayS: numberOrNaN(n) })} min={0} max={3600} /></Field>
          <Field label="Default max tokens" hint="Used when a request sets no limit."><NumberInput value={queue.maxPredictDefault} onChange={(n) => patch('queue', { maxPredictDefault: numberOrNaN(n) })} min={1} max={1_000_000} /></Field>
        </CardBody>
      </Card>
    </Section>
  );
}

export function PinnedSection({ draft, models, setPinned }: { draft: HarnessSettings; models: string[]; setPinned: (model: string) => void }) {
  return (
    <Section title="Pinned model" description="The server keeps this model loaded.">
      <Card>
        <CardBody className="max-w-md">
          <ModelSelect label="Model" value={draft.pinnedModel} models={models} onChange={setPinned} empty="No pin" />
        </CardBody>
      </Card>
    </Section>
  );
}

export function CacheSection({ draft, patch }: SectionProps) {
  const { cache } = draft;
  const { data: stats, reload } = useLoad(loadCacheStats);
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const clear = async (): Promise<void> => {
    setBusy(true);
    try {
      const { cleared } = await clearCache();
      toast({ title: `Cleared ${cleared} ${cleared === 1 ? 'entry' : 'entries'}`, variant: 'success' });
      reload();
    } catch (reason) {
      toast({ title: 'Cannot clear the cache', description: errorText(reason), variant: 'error' });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Section title="Response cache" description="Repeated identical requests get the saved answer.">
      <Card>
        <CardBody className="flex flex-col gap-4">
          <SwitchRow label="Cache enabled" checked={cache.enabled} onChange={(enabled) => patch('cache', { enabled })} />
          <div className="grid gap-4 md:grid-cols-3">
            <Field label="Max entries"><NumberInput value={cache.maxEntries} onChange={(n) => patch('cache', { maxEntries: numberOrNaN(n) })} min={1} max={100_000} /></Field>
            <Field label="Max bytes" hint={Number.isFinite(cache.maxBytes) ? formatBytes(cache.maxBytes) : undefined}><NumberInput value={cache.maxBytes} onChange={(n) => patch('cache', { maxBytes: numberOrNaN(n) })} min={1024} max={4 * 1024 ** 3} /></Field>
            <Field label="TTL (s)"><NumberInput value={cache.ttlS} onChange={(n) => patch('cache', { ttlS: numberOrNaN(n) })} min={1} max={30 * 86400} /></Field>
          </div>
        </CardBody>
        <CardFooter className="justify-between">
          <span className="text-xs text-subtle">{stats ? `${stats.entries} entries, ${stats.hits} hits, ${stats.misses} misses` : 'Loading cache stats…'}</span>
          <Button variant="secondary" size="sm" disabled={busy} onClick={() => void clear()}><Trash2 size={14} aria-hidden="true" />Clear cache</Button>
        </CardFooter>
      </Card>
    </Section>
  );
}

export function RouterSection({ draft, models, patch }: SectionProps) {
  const { router } = draft;
  return (
    <Section title="Router" description="Auto mode picks a tier model for each request.">
      <Card>
        <CardBody className="flex flex-col gap-4">
          <SwitchRow label="Use the LLM to classify" hint="Off means simple rules decide the tier." checked={router.llmClassifier} onChange={(llmClassifier) => patch('router', { llmClassifier })} />
          <div className={GRID}>
            <ModelSelect label="Fast" value={router.fast} models={models} onChange={(fast) => patch('router', { fast })} empty="None" />
            <ModelSelect label="Smart" value={router.smart} models={models} onChange={(smart) => patch('router', { smart })} empty="None" />
            <ModelSelect label="Coder" value={router.coder} models={models} onChange={(coder) => patch('router', { coder })} empty="None" />
            <ModelSelect label="Vision" value={router.vision} models={models} onChange={(vision) => patch('router', { vision })} empty="None" />
          </div>
        </CardBody>
      </Card>
    </Section>
  );
}

export function ToolsSection({ draft, tools, patch }: { draft: HarnessSettings; tools: ToolStatus[]; patch: SectionProps['patch'] }) {
  const { agent } = draft;
  const reasons = new Map(tools.map((tool) => [tool.name, tool.unavailable]));
  const setTool = (name: ToolName, on: boolean): void => patch('agent', { tools: { ...agent.tools, [name]: on } });
  return (
    <Section title="Tools" description="Tools the model may call in Chat and through the agent endpoints.">
      <Card>
        <CardBody className="flex flex-col gap-4">
          <div className="grid gap-x-8 md:grid-cols-2">
            {TOOL_NAMES.map((name) => {
              const reason = agent.tools[name] ? reasons.get(name) : null;
              return (
                <SwitchRow
                  key={name}
                  label={name}
                  checked={agent.tools[name]}
                  onChange={(on) => setTool(name, on)}
                  badge={reason ? <Badge tone="warning">Unavailable</Badge> : undefined}
                  hint={reason ?? undefined}
                />
              );
            })}
          </div>
          <div className={GRID}>
            <Field label="Tool timeout (s)"><NumberInput value={agent.toolTimeoutS} onChange={(n) => patch('agent', { toolTimeoutS: numberOrNaN(n) })} min={1} max={600} /></Field>
            <Field label="Agent total timeout (s)"><NumberInput value={agent.totalTimeoutS} onChange={(n) => patch('agent', { totalTimeoutS: numberOrNaN(n) })} min={1} max={3600} /></Field>
          </div>
        </CardBody>
      </Card>
    </Section>
  );
}

const ENGINE_NAMES: Record<string, string> = { searxng: 'SearXNG', brave: 'Brave API', duckduckgo: 'DuckDuckGo', bing: 'Bing', 'brave-web': 'Brave Search' };
const engineList = (engines: string[]): string => engines.map((engine) => ENGINE_NAMES[engine] ?? engine).join(', ');

export function WebSearchSection({ draft, patch }: Pick<SectionProps, 'draft' | 'patch'>) {
  const { data: info } = useLoad(loadWebSearchInfo);
  const { agent } = draft;
  return (
    <Section title="Web search" description="The web_search, fetch_url and deep_research tools. No key is needed.">
      <Card>
        <CardBody className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="font-medium">Browser</span>
            {info ? <Badge tone={info.browserStatus === 'installed' ? 'success' : 'warning'}>{info.browserStatus === 'installed' ? 'Installed' : 'Not installed'}</Badge> : null}
            {info?.browserStatus === 'missing' && <span className="text-xs text-muted">Run "npm run setup:browser" once. Until then, search uses HTTP only.</span>}
          </div>
          {info && (
            <dl className="grid gap-1 text-sm">
              <div className="flex gap-2"><dt className="text-muted">Engine order</dt><dd>{engineList(info.fast)}</dd></div>
              <div className="flex gap-2"><dt className="text-muted">Browser fallback</dt><dd>{info.browser.length > 0 ? engineList(info.browser) : 'Off'}</dd></div>
            </dl>
          )}
          <SwitchRow label="deep_research" checked={agent.tools.deep_research} onChange={(on) => patch('agent', { tools: { ...agent.tools, deep_research: on } })} hint="Runs several searches, reads the top pages and returns ranked passages." />
          <div className={GRID}>
            <Field label="Deep research pages" hint="Pages that deep_research reads. 1 to 8."><NumberInput value={agent.researchMaxPages} onChange={(n) => patch('agent', { researchMaxPages: numberOrNaN(n) })} min={1} max={8} /></Field>
          </div>
        </CardBody>
      </Card>
    </Section>
  );
}

export function ContextSection({ draft, models, tags, patch }: SectionProps & { tags: TagModel[] }) {
  const { context, router } = draft;
  return (
    <Section title="Context" description="How long chats are kept small.">
      <Card>
        <CardBody className="flex flex-col gap-4">
          <Field label="Compact at" hint="The server summarizes older messages when the chat fills this share of the context.">
            <Slider aria-label="Compact at" value={Number.isFinite(context.compactAtPercent) ? context.compactAtPercent : 75} min={50} max={95} step={1} format={(v) => `${v}%`} onValueChange={(compactAtPercent) => patch('context', { compactAtPercent })} />
          </Field>
          <div className={GRID}>
            <Field label="Keep recent turns" hint="These turns are never summarized."><NumberInput value={context.keepRecentTurns} onChange={(n) => patch('context', { keepRecentTurns: numberOrNaN(n) })} min={1} max={100} /></Field>
            <ModelSelect label="Summarizer model" value={context.summarizerModel} models={models} onChange={(summarizerModel) => patch('context', { summarizerModel })} empty="The chat model" hint={summarizerHint(tags, context.summarizerModel, router.fast)} />
          </div>
        </CardBody>
      </Card>
    </Section>
  );
}

function CollectionsField({ value, onChange }: { value: string[]; onChange: (names: string[]) => void }) {
  const [text, setText] = useState(collectionsText(value));
  // Follow outside changes (a reset) without fighting the user while they type a comma.
  useEffect(() => {
    setText((old) => (collectionsText(parseCollections(old)) === collectionsText(value) ? old : collectionsText(value)));
  }, [value]);
  return (
    <Field label="Collections to search" hint="Comma-separated names, or * for all. Chat uploads are always searched first.">
      <Input value={text} placeholder="chat-uploads" autoComplete="off" onChange={(event) => { setText(event.target.value); onChange(parseCollections(event.target.value)); }} />
    </Field>
  );
}

export function KnowledgeSection({ draft, models, installed, patch }: SectionProps & { installed: string[] }) {
  const { knowledge, agent } = draft;
  const status = embeddingStatus(agent.embeddingModel, installed);
  return (
    <Section title="Knowledge" description="Search your documents in Chat. Used by Knowledge and Memory search.">
      <Card>
        <CardBody className="flex flex-col gap-5">
          <SwitchRow label="Search knowledge in Chat by default" hint="The default of the Knowledge switch in Chat. A request still has to ask for it." checked={knowledge.autoKnowledge} onChange={(autoKnowledge) => patch('knowledge', { autoKnowledge })} />
          <CollectionsField value={knowledge.autoKnowledgeCollections} onChange={(autoKnowledgeCollections) => patch('knowledge', { autoKnowledgeCollections })} />
          <div className={GRID}>
            <Field label="Passages per question" hint="Best matching passages put in the prompt.">
              <Slider aria-label="Passages per question" value={Number.isFinite(knowledge.autoKnowledgeTopK) ? knowledge.autoKnowledgeTopK : 4} min={1} max={20} step={1} onValueChange={(autoKnowledgeTopK) => patch('knowledge', { autoKnowledgeTopK })} />
            </Field>
            <Field label="Minimum score" hint="Passages below this match score are left out.">
              <Slider aria-label="Minimum score" value={Number.isFinite(knowledge.autoKnowledgeMinScore) ? knowledge.autoKnowledgeMinScore : 0.35} min={0} max={1} step={0.05} format={(v) => v.toFixed(2)} onValueChange={(autoKnowledgeMinScore) => patch('knowledge', { autoKnowledgeMinScore })} />
            </Field>
            <Field label="Max characters" hint="Size limit of the knowledge block. 500 to 100000."><NumberInput value={knowledge.autoKnowledgeMaxChars} onChange={(n) => patch('knowledge', { autoKnowledgeMaxChars: numberOrNaN(n) })} min={500} max={100_000} step={100} /></Field>
          </div>
          <SwitchRow label="Add a memory note on upload" hint="Chat uploads leave a short note in Memory." checked={knowledge.memoryNoteOnUpload} onChange={(memoryNoteOnUpload) => patch('knowledge', { memoryNoteOnUpload })} />
          <div className="border-t border-line pt-5">
            <div className={GRID}>
              <ModelSelect
                label="Embedding model"
                value={agent.embeddingModel}
                models={models}
                onChange={(embeddingModel) => patch('agent', { embeddingModel })}
                empty="Not set"
                hint={status === 'ok' ? 'Installed.' : <>Pull embeddinggemma or nomic-embed-text.{' '}<a className="text-accent underline-offset-2 hover:underline" href="#/pull">Open Pull</a></>}
              />
              <div className="self-end">
                <SwitchRow label="Embed on CPU" hint="Keeps the GPU free for chat. Slower for big files." checked={agent.embedOnCpu} onChange={(embedOnCpu) => patch('agent', { embedOnCpu })} />
              </div>
            </div>
            {status !== 'ok' && (
              <p className="mt-3"><Badge tone="warning" dot>{status === 'not-set' ? 'No embedding model set' : 'Embedding model not installed'}</Badge></p>
            )}
          </div>
        </CardBody>
      </Card>
    </Section>
  );
}

export function MemorySection({ draft, patch }: SectionProps) {
  const { context } = draft;
  return (
    <Section title="Memory" description="What the server remembers between chats.">
      <Card>
        <CardBody className="flex flex-col gap-4">
          <SwitchRow label="Save memories automatically" hint="The server extracts facts from idle chats." checked={context.autoMemory} onChange={(autoMemory) => patch('context', { autoMemory })} />
          <div className={GRID}>
            <Field label="Memories per chat" hint="Top matches added to a new chat. 0 to 50.">
              <Slider aria-label="Memories per chat" value={Number.isFinite(context.topKMemories) ? context.topKMemories : 5} min={0} max={50} step={1} onValueChange={(topKMemories) => patch('context', { topKMemories })} />
            </Field>
            <Field label="Idle before extracting (s)"><NumberInput value={context.memoryIdleS} onChange={(n) => patch('context', { memoryIdleS: numberOrNaN(n) })} min={1} max={86400} /></Field>
          </div>
        </CardBody>
      </Card>
    </Section>
  );
}
