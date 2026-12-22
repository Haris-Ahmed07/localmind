import { FolderOpen, Library, MessagesSquare, Plus, Trash2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { createCollection, deleteCollection, type CollectionInfo } from '../../lib/harnessApi.js';
import { errorText } from '../../lib/format.js';
import { Badge, Button, ConfirmDialog, EmptyState, Input, Skeleton, cn, useToast } from '../../ui/index.js';
import { CHAT_UPLOADS } from './api.js';

interface Props {
  collections: CollectionInfo[] | null;
  selected: string | null;
  onSelect: (name: string | null) => void;
  onChanged: () => void;
}

export function CollectionCards({ collections, selected, onSelect, onChanged }: Props) {
  const { toast } = useToast();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);

  const create = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    setBusy(true);
    try {
      const created = await createCollection(name.trim());
      setName('');
      onSelect(created.name);
      onChanged();
      toast({ title: `Collection "${created.name}" created`, variant: 'success' });
    } catch (reason) {
      toast({ title: 'Could not create the collection', description: errorText(reason), variant: 'error' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <form className="flex flex-wrap items-center gap-2" onSubmit={(event) => void create(event)}>
        <Input
          aria-label="New collection name"
          placeholder="New collection name"
          value={name}
          maxLength={64}
          onChange={(event) => setName(event.target.value)}
          className="w-full sm:w-72"
        />
        <Button type="submit" variant="primary" disabled={busy || name.trim() === ''}>
          <Plus size={15} aria-hidden="true" />Create
        </Button>
      </form>

      {collections === null && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {[0, 1, 2].map((key) => <Skeleton key={key} className="h-24 rounded-lg" />)}
        </div>
      )}
      {collections?.length === 0 && (
        <div className="rounded-lg bg-surface shadow-[inset_0_0_0_1px_var(--border)]">
          <EmptyState icon={Library} title="No collections yet" text="A collection is a group of documents. Create one above, then upload files into it." />
        </div>
      )}
      {collections && collections.length > 0 && (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-label="Collections">
          {collections.map((collection) => {
            const active = collection.name === selected;
            const fromChats = collection.name === CHAT_UPLOADS;
            const Icon = fromChats ? MessagesSquare : FolderOpen;
            return (
              <li key={collection.name} className="relative">
                <button
                  type="button"
                  aria-pressed={active}
                  onClick={() => onSelect(active ? null : collection.name)}
                  className={cn(
                    'ux flex min-h-24 w-full flex-col items-start gap-3 rounded-lg bg-surface p-4 pr-14 text-left shadow-[inset_0_0_0_1px_var(--border)] transition-[box-shadow,background] duration-150 hover:bg-surface-2',
                    active && 'bg-accent-soft shadow-[inset_0_0_0_1px_var(--accent)]',
                  )}
                >
                  <span className="flex min-w-0 max-w-full items-center gap-2.5">
                    <Icon size={17} strokeWidth={1.75} aria-hidden="true" className={active ? 'text-accent' : 'text-muted'} />
                    <span className="truncate text-[14.5px] font-semibold">{collection.name}</span>
                  </span>
                  <span className="flex flex-wrap items-center gap-1.5">
                    <Badge>{collection.documents} {collection.documents === 1 ? 'doc' : 'docs'}</Badge>
                    <Badge>{collection.chunks} chunks</Badge>
                    {fromChats && <Badge tone="accent">From chats</Badge>}
                  </span>
                </button>
                <button
                  type="button"
                  aria-label={`Delete collection ${collection.name}`}
                  onClick={() => setRemoving(collection.name)}
                  className="ux absolute right-2 top-2 grid size-11 place-items-center rounded-md text-subtle transition-colors hover:bg-danger-soft hover:text-danger md:size-9"
                >
                  <Trash2 size={15} aria-hidden="true" />
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(open) => { if (!open) setRemoving(null); }}
        title={`Delete "${removing ?? ''}"?`}
        description="The collection and all its documents are removed. This cannot be undone."
        confirmLabel="Delete collection"
        destructive
        onConfirm={async () => {
          if (removing === null) return;
          await deleteCollection(removing);
          if (selected === removing) onSelect(null);
          onChanged();
          toast({ title: `Collection "${removing}" deleted`, variant: 'success' });
        }}
      />
    </div>
  );
}

