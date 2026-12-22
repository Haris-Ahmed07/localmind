import { Brain, Pencil, Plus, Search, Sparkles, Trash2, User } from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import { errorText } from '../../lib/format.js';
import { addMemory, deleteMemory, filterMemories, MAX_MEMORY_CHARS, updateMemory, type PublicMemory } from '../../lib/harnessApi.js';
import { shortDate } from './logic.js';
import { Badge, Button, Card, CardBody, CardHeader, CardHeading, ConfirmDialog, EmptyState, Input, Textarea, useToast } from '../../ui/index.js';

function MemoryRow({ memory, onChanged }: { memory: PublicMemory; onChanged: () => void }) {
  const { toast } = useToast();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(memory.text);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const edited = memory.updatedAt !== memory.createdAt;
  const auto = memory.source === 'auto';

  const save = async (): Promise<void> => {
    setBusy(true);
    try {
      await updateMemory(memory.id, text);
      setEditing(false);
      onChanged();
      toast({ title: 'Memory updated', variant: 'success' });
    } catch (reason) {
      toast({ title: 'Could not save the memory', description: errorText(reason), variant: 'error' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <li className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0">
      {editing ? (
        <>
          <Textarea aria-label="Memory text" autoFocus value={text} maxLength={MAX_MEMORY_CHARS} onChange={(event) => setText(event.target.value)} />
          <div className="flex items-center gap-2">
            <span className="mr-auto text-[12px] tabular-nums text-subtle">{text.length} / {MAX_MEMORY_CHARS}</span>
            <Button variant="ghost" onClick={() => { setText(memory.text); setEditing(false); }}>Cancel</Button>
            <Button variant="primary" disabled={busy || text.trim() === ''} onClick={() => void save()}>Save</Button>
          </div>
        </>
      ) : (
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <p className="whitespace-pre-wrap break-words text-[14px] leading-relaxed">{memory.text}</p>
            <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-subtle">
              <Badge tone={auto ? 'accent' : 'neutral'}>{auto ? <Sparkles size={11} aria-hidden="true" /> : <User size={11} aria-hidden="true" />}{auto ? 'Auto' : 'Manual'}</Badge>
              {memory.projectId && <Badge tone="neutral">Project</Badge>}
              {memory.sessionId && <a href={`#/chat/${memory.sessionId}`} className="text-accent underline-offset-2 hover:underline">From a chat</a>}
              <span>{edited ? `Edited ${shortDate(memory.updatedAt)}` : `Added ${shortDate(memory.createdAt)}`}</span>
            </p>
          </div>
          <div className="flex shrink-0 items-center">
            <button type="button" aria-label="Edit memory" onClick={() => setEditing(true)} className="ux grid size-11 place-items-center rounded-md text-subtle transition-colors hover:bg-surface-2 hover:text-fg md:size-9">
              <Pencil size={15} aria-hidden="true" />
            </button>
            <button type="button" aria-label="Delete memory" onClick={() => setConfirming(true)} className="ux grid size-11 place-items-center rounded-md text-subtle transition-colors hover:bg-danger-soft hover:text-danger md:size-9">
              <Trash2 size={15} aria-hidden="true" />
            </button>
          </div>
        </div>
      )}
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title="Delete this memory?"
        description="The model will no longer see it."
        confirmLabel="Delete"
        destructive
        onConfirm={async () => {
          await deleteMemory(memory.id);
          onChanged();
          toast({ title: 'Memory deleted', variant: 'success' });
        }}
      />
    </li>
  );
}

function AddMemory({ onAdded }: { onAdded: () => void }) {
  const { toast } = useToast();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);

  const add = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    setBusy(true);
    try {
      await addMemory(text);
      setText('');
      onAdded();
      toast({ title: 'Memory added', variant: 'success' });
    } catch (reason) {
      toast({ title: 'Could not add the memory', description: errorText(reason), variant: 'error' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="flex flex-col gap-2" onSubmit={(event) => void add(event)}>
      <Textarea aria-label="New memory" rows={2} placeholder="A fact to remember, for example: I live in Berlin." value={text} maxLength={MAX_MEMORY_CHARS} onChange={(event) => setText(event.target.value)} />
      <div className="flex items-center gap-2">
        <span className="mr-auto text-[12px] tabular-nums text-subtle">{text.length} / {MAX_MEMORY_CHARS}</span>
        <Button type="submit" variant="primary" disabled={busy || text.trim() === ''}><Plus size={15} aria-hidden="true" />Add memory</Button>
      </div>
    </form>
  );
}

export function MemoryList({ memories, onChanged }: { memories: PublicMemory[]; onChanged: () => void }) {
  const [query, setQuery] = useState('');
  const shown = useMemo(() => filterMemories(memories, query), [memories, query]);

  return (
    <Card>
      <CardHeader><CardHeading title={`Memories (${memories.length})`} description="Short facts the model can use in any chat. It may also save some by itself." /></CardHeader>
      <CardBody className="flex flex-col gap-5">
        <AddMemory onAdded={onChanged} />
        {memories.length > 0 && (
          <div className="relative">
            <Search size={15} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-subtle" />
            <Input aria-label="Search memories" placeholder="Search memories" value={query} onChange={(event) => setQuery(event.target.value)} className="pl-9" />
          </div>
        )}
        {memories.length === 0 && <EmptyState icon={Brain} title="No memories yet" text="Add one above. Chats can also add memories when auto memory is on." className="py-8" />}
        {memories.length > 0 && shown.length === 0 && <EmptyState title="No memory matches" text="Try other words." className="py-8" />}
        {shown.length > 0 && (
          <ul className="divide-y divide-line border-t border-line pt-4">
            {shown.map((memory) => <MemoryRow key={`${memory.id}-${memory.updatedAt}`} memory={memory} onChanged={onChanged} />)}
          </ul>
        )}
      </CardBody>
    </Card>
  );
}
