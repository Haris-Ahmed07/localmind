import { RotateCcw, RefreshCw } from 'lucide-react';
import { useCallback, useState } from 'react';
import { useLoad } from '../../../hooks.js';
import { apiJson } from '../../../lib/api.js';
import { errorText } from '../../../lib/format.js';
import { loadDefaults, loadHarness, saveHarness, validateSettingsForm, type HarnessResponse, type HarnessSettings, type ToolStatus } from '../../../lib/harnessApi.js';
import type { TagModel } from '../../../lib/types.js';
import { Button, ConfirmDialog, EmptyState, Skeleton, Toolbar, ToolbarSpacer, useToast } from '../../../ui/index.js';
import { SaveBar } from './SaveBar.js';
import { isDirty, patchSection } from './form.js';
import { CacheSection, ContextSection, KnowledgeSection, MemorySection, PinnedSection, QueueSection, RouterSection, ToolsSection, WebSearchSection } from './sections.js';
import { AlertTriangle } from 'lucide-react';

interface Page {
  harness: HarnessResponse;
  tags: TagModel[];
  /** A new value for each load. The form restarts on it. */
  token: number;
}

async function loadPage(signal: AbortSignal): Promise<Page> {
  const [harness, tags] = await Promise.all([loadHarness(signal), apiJson<{ models: TagModel[] }>('/api/tags', undefined, signal)]);
  return { harness, tags: tags.models ?? [], token: Date.now() };
}

function HarnessForm({ page, onReload }: { page: Page; onReload: () => void }) {
  const { toast } = useToast();
  const [saved, setSaved] = useState<HarnessSettings>(page.harness.settings);
  const [draft, setDraft] = useState<HarnessSettings>(page.harness.settings);
  const [tools, setTools] = useState<ToolStatus[]>(page.harness.tools);
  const [problems, setProblems] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const models = page.tags.map((tag) => tag.name);
  const dirty = isDirty(saved, draft);

  const patch = useCallback(<K extends keyof HarnessSettings>(key: K, change: Partial<HarnessSettings[K]>): void => {
    setDraft((old) => patchSection(old, key, change));
  }, []);

  const submit = async (settings: HarnessSettings): Promise<boolean> => {
    const found = validateSettingsForm(settings);
    setProblems(found);
    if (found.length > 0) return false;
    setSaving(true);
    try {
      const result = await saveHarness(settings);
      setSaved(result.settings);
      setDraft(result.settings);
      setTools(result.tools);
      toast({ title: 'Settings saved', variant: 'success' });
      return true;
    } catch (reason) {
      setProblems([errorText(reason)]);
      return false;
    } finally {
      setSaving(false);
    }
  };

  const resetToDefaults = async (): Promise<void> => {
    const defaults = await loadDefaults();
    const ok = await submit(defaults);
    if (!ok) throw new Error('The defaults could not be saved.');
  };

  const sections = { draft, models, patch };
  return (
    <div className="flex flex-col gap-8">
      <Toolbar>
        <ToolbarSpacer />
        <Button variant="secondary" onClick={onReload} disabled={dirty}><RefreshCw size={15} aria-hidden="true" />Refresh</Button>
        <Button variant="secondary" onClick={() => setResetOpen(true)} disabled={saving}><RotateCcw size={15} aria-hidden="true" />Reset to defaults</Button>
      </Toolbar>
      <QueueSection {...sections} />
      <PinnedSection draft={draft} models={models} setPinned={(pinnedModel) => setDraft((old) => ({ ...old, pinnedModel }))} />
      <CacheSection {...sections} />
      <RouterSection {...sections} />
      <ToolsSection draft={draft} tools={tools} patch={patch} />
      <WebSearchSection draft={draft} patch={patch} />
      <ContextSection {...sections} tags={page.tags} />
      <KnowledgeSection {...sections} installed={models} />
      <MemorySection {...sections} />
      {dirty && <SaveBar problems={problems} saving={saving} onSave={() => void submit(draft)} onDiscard={() => { setDraft(saved); setProblems([]); }} />}
      {!dirty && problems.length > 0 && <p className="text-xs text-danger" role="alert">{problems.join(' ')}</p>}
      <ConfirmDialog
        open={resetOpen}
        onOpenChange={setResetOpen}
        title="Reset all settings?"
        description="Every harness setting goes back to its default and is saved now."
        confirmLabel="Reset"
        destructive
        onConfirm={resetToDefaults}
      />
    </div>
  );
}

function PageSkeleton() {
  return (
    <div className="flex flex-col gap-8" aria-busy="true" aria-label="Loading settings">
      {[0, 1, 2].map((key) => <Skeleton key={key} className="h-44 w-full rounded-lg" />)}
    </div>
  );
}

export function HarnessPage() {
  const { data, error, loading, reload } = useLoad(loadPage);
  return (
    <div className="ux">
      {data ? <HarnessForm key={data.token} page={data} onReload={reload} /> : loading ? <PageSkeleton /> : (
        <EmptyState icon={AlertTriangle} title="Cannot load the settings" text={error ?? 'The server did not answer.'} action={<Button variant="primary" onClick={reload}>Try again</Button>} />
      )}
    </div>
  );
}
