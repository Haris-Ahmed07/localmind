import { Plus, Rocket } from 'lucide-react';
import { useCallback, useState } from 'react';
import { useLoad, usePolling } from '../../hooks.js';
import { postJson } from '../../lib/api.js';
import { errorText } from '../../lib/format.js';
import { parseModelInsight, type ModelInsight } from '../../lib/insight.js';
import type { ShowResponse } from '../../lib/types.js';
import { deleteTurboProfile, startTurbo, stopTurbo, turboCheck, turboProfiles, turboStatus, type TurboProfile } from '../../lib/turboApi.js';
import { Button, Card, ConfirmDialog, EmptyState, Skeleton, Toolbar, ToolbarSpacer, useToast } from '../../ui/index.js';
import { ErrorNotice } from './ErrorNotice.js';
import { Group } from './Group.js';
import { ProfileCards } from './ProfileCards.js';
import { TurboBinaryCard } from './TurboBinaryCard.js';
import { TurboEditor } from './TurboEditor.js';
import { TurboStatusCard } from './TurboStatusCard.js';
import { TurboTuner } from './TurboTuner.js';

type Panel = { kind: 'edit'; alias: string | null } | { kind: 'tune'; alias: string; blockCount: number | null };

const STATUS_POLL_MS = 2000;

export function TurboTab() {
  const check = useLoad(turboCheck);
  const profiles = useLoad(turboProfiles);
  const status = usePolling(turboStatus, STATUS_POLL_MS);
  const { toast } = useToast();
  const [panel, setPanel] = useState<Panel | null>(null);
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState<string | null>(null);

  const act = useCallback(async (title: string, action: () => Promise<unknown>): Promise<void> => {
    setBusy(true);
    try {
      await action();
      toast({ title, variant: 'success' });
    } catch (reason) {
      toast({ title: 'Action failed', description: errorText(reason), variant: 'error' });
    } finally {
      setBusy(false);
    }
  }, [toast]);

  const openTuner = async (alias: string, profile: TurboProfile): Promise<void> => {
    let insight: ModelInsight | null = null;
    try {
      insight = parseModelInsight((await postJson<ShowResponse>('/api/show', { model: profile.ollamaModel })).model_info);
    } catch {
      // The tuner shows a warning when the layer count is unknown.
    }
    setPanel({ kind: 'tune', alias, blockCount: insight?.blockCount ?? null });
  };

  const info = check.data;
  const list = profiles.data ?? {};
  const hasProfiles = Object.keys(list).length > 0;
  const loadError = check.error ?? profiles.error ?? status.error;
  const editing = panel?.kind === 'edit' ? panel : null;
  const tuning = panel?.kind === 'tune' ? panel : null;

  return (
    <div className="ux flex flex-col gap-8">
      <Toolbar>
        <p className="min-w-0 flex-1 basis-64 text-[13px] leading-5 text-muted">
          Use the name <code className="font-mono text-xs text-fg">turbo/&lt;alias&gt;</code> in any API call. Only one of Ollama and Turbo holds the GPU at a time.
        </p>
        <ToolbarSpacer />
        <Button variant="primary" disabled={!info?.configured} onClick={() => setPanel({ kind: 'edit', alias: null })}>
          <Plus size={15} aria-hidden="true" />New profile
        </Button>
      </Toolbar>
      <ErrorNotice message={loadError} onRetry={() => { check.reload(); profiles.reload(); }} />
      <Group title="Status" description="The llama.cpp server and its live log.">
        <TurboStatusCard status={status.data} busy={busy} onStop={() => void act('Turbo stopped', stopTurbo)} />
      </Group>
      <Group title="Profiles" description="Each profile is one set of llama.cpp settings.">
        {profiles.loading && !profiles.data ? (
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3" aria-busy="true">
            <Skeleton className="h-40 rounded-lg" /><Skeleton className="h-40 rounded-lg" />
          </div>
        ) : hasProfiles ? (
          <ProfileCards
            profiles={list}
            status={status.data}
            configured={info?.configured === true}
            busy={busy}
            onStart={(alias) => void act(`turbo/${alias} started`, () => startTurbo(alias))}
            onEdit={(alias) => setPanel({ kind: 'edit', alias })}
            onTune={(alias, profile) => void openTuner(alias, profile)}
            onDelete={setDeleting}
          />
        ) : (
          <Card>
            <EmptyState
              icon={Rocket}
              title="No profiles yet"
              text="A profile picks an Ollama model and the llama.cpp settings for it."
              action={<Button variant="primary" disabled={!info?.configured} onClick={() => setPanel({ kind: 'edit', alias: null })}>New profile</Button>}
            />
          </Card>
        )}
      </Group>
      <Group title="Binary" description="The llama-server program that Turbo runs.">
        {info ? <TurboBinaryCard info={info} /> : <Skeleton className="h-32 rounded-lg" />}
      </Group>
      {editing && (
        <TurboEditor
          alias={editing.alias}
          profile={editing.alias ? (list[editing.alias] ?? null) : null}
          onClose={() => setPanel(null)}
          onSaved={() => { setPanel(null); profiles.reload(); }}
        />
      )}
      {tuning && list[tuning.alias] && (
        <TurboTuner
          alias={tuning.alias}
          profile={list[tuning.alias] as TurboProfile}
          blockCount={tuning.blockCount}
          onSaved={profiles.reload}
          onClose={() => setPanel(null)}
        />
      )}
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title="Delete this profile?"
        description={deleting ? `The profile turbo/${deleting} is removed. The model file stays.` : ''}
        confirmLabel="Delete"
        destructive
        onConfirm={async () => {
          if (!deleting) return;
          await deleteTurboProfile(deleting);
          toast({ title: 'Profile deleted', description: `turbo/${deleting}`, variant: 'success' });
          profiles.reload();
        }}
      />
    </div>
  );
}
