import { Boxes, RefreshCw, SlidersHorizontal } from 'lucide-react';
import { useState } from 'react';
import { apiFetch, jsonInit, postJson } from '../../lib/api.js';
import { errorText } from '../../lib/format.js';
import { GLOBAL_PRESET_KEY } from '../../lib/types.js';
import { Button, Card, ConfirmDialog, EmptyState, Skeleton, Toolbar, ToolbarSpacer, useToast } from '../../ui/index.js';
import { DetailsSheet } from './DetailsSheet.js';
import { ErrorNotice } from './ErrorNotice.js';
import { Group } from './Group.js';
import type { ModelRow } from './modelRows.js';
import { ModelListHeader, ModelRowItem, type RowAction } from './ModelRowItem.js';
import { ModelsDirCard } from './ModelsDirCard.js';
import { PresetEditor } from './PresetEditor.js';
import { TunerPanel } from './TunerPanel.js';
import { useModelCatalog } from './useModelCatalog.js';
import { VirtualModels } from './VirtualModels.js';

type Panel =
  | { kind: 'details'; row: ModelRow; virtual: boolean }
  | { kind: 'defaults'; model: string }
  | { kind: 'optimize'; row: ModelRow };

const SKELETON_ROWS = 4;

function ListSkeleton() {
  return (
    <Card aria-busy="true">
      <div className="divide-y divide-line">
        {Array.from({ length: SKELETON_ROWS }, (_, index) => (
          <div key={index} className="flex flex-col gap-2.5 px-4 py-4 md:px-5">
            <Skeleton className="h-4 w-48 max-w-full" />
            <Skeleton className="h-3.5 w-72 max-w-full" />
          </div>
        ))}
      </div>
    </Card>
  );
}

export function ModelsTab() {
  const catalog = useModelCatalog();
  const { toast } = useToast();
  const [panel, setPanel] = useState<Panel | null>(null);
  const [deleting, setDeleting] = useState<ModelRow | null>(null);

  const unload = async (row: ModelRow): Promise<void> => {
    try {
      await postJson('/api/generate', { model: row.name, keep_alive: 0 });
      toast({ title: 'Model unloaded', description: row.name, variant: 'success' });
      catalog.reload();
    } catch (reason) {
      toast({ title: 'Could not unload', description: errorText(reason), variant: 'error' });
    }
  };

  const remove = async (row: ModelRow): Promise<void> => {
    await apiFetch('/api/delete', jsonInit('DELETE', { model: row.name }));
    toast({ title: 'Model deleted', description: row.name, variant: 'success' });
    catalog.reload();
  };

  const onAction = (action: RowAction, row: ModelRow): void => {
    if (action === 'details') setPanel({ kind: 'details', row, virtual: false });
    else if (action === 'defaults') setPanel({ kind: 'defaults', model: row.name });
    else if (action === 'optimize') setPanel({ kind: 'optimize', row });
    else if (action === 'unload') void unload(row);
    else setDeleting(row);
  };

  const closePanel = (): void => setPanel(null);
  const empty = !catalog.loading && !catalog.error && catalog.real.length === 0;

  return (
    <div className="ux flex flex-col gap-8">
      <Toolbar>
        <ModelsCount count={catalog.real.length} loading={catalog.loading} />
        <ToolbarSpacer />
        <Button variant="secondary" onClick={catalog.reload}><RefreshCw size={15} aria-hidden="true" />Refresh</Button>
        <Button variant="primary" onClick={() => setPanel({ kind: 'defaults', model: GLOBAL_PRESET_KEY })}>
          <SlidersHorizontal size={15} aria-hidden="true" />Global defaults
        </Button>
      </Toolbar>
      <ErrorNotice message={catalog.error} onRetry={catalog.reload} />
      <ModelsDirCard />
      <Group title="Installed" description="Models that live on this machine.">
        {catalog.loading ? (
          <ListSkeleton />
        ) : empty ? (
          <Card>
            <EmptyState
              icon={Boxes}
              title="No models installed"
              text="Pull a model from Ollama or Hugging Face to get started."
              action={<Button variant="primary" onClick={() => { window.location.hash = '#/pull'; }}>Pull a model</Button>}
            />
          </Card>
        ) : (
          catalog.real.length > 0 && (
            <Card className="overflow-hidden">
              <ModelListHeader />
              <ul className="m-0 divide-y divide-line p-0">
                {catalog.real.map((row) => <ModelRowItem key={row.name} row={row} onAction={onAction} />)}
              </ul>
            </Card>
          )
        )}
      </Group>
      {catalog.virtual.length > 0 && (
        <Group title="Virtual" description="Made by the server. They have no files of their own.">
          <VirtualModels rows={catalog.virtual} onDetails={(row) => setPanel({ kind: 'details', row, virtual: true })} />
        </Group>
      )}
      {panel?.kind === 'details' && <DetailsSheet row={panel.row} virtual={panel.virtual} onClose={closePanel} />}
      {panel?.kind === 'defaults' && <PresetEditor model={panel.model} onClose={closePanel} />}
      {panel?.kind === 'optimize' && (
        <TunerPanel
          model={panel.row.name}
          insight={panel.row.insight}
          isMoe={panel.row.moe !== null}
          onClose={() => {
            closePanel();
            catalog.reload();
          }}
        />
      )}
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title="Delete this model?"
        description={deleting ? `${deleting.name} is removed from the disk. This cannot be undone.` : ''}
        confirmLabel="Delete"
        destructive
        onConfirm={() => (deleting ? remove(deleting) : undefined)}
      />
    </div>
  );
}

function ModelsCount({ count, loading }: { count: number; loading: boolean }) {
  if (loading) return <Skeleton className="h-4 w-24" />;
  return <p className="basis-full text-[13px] text-muted sm:basis-auto"><span className="tabular-nums text-fg">{count}</span> installed {count === 1 ? 'model' : 'models'}</p>;
}
