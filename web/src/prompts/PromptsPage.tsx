import { MessageSquareText, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useLoad } from '../hooks.js';
import { SharedLinks } from '../share/SharedLinks.js';
import { Badge, Button, Card, CardBody, CardHeader, CardHeading, ConfirmDialog, EmptyState, Skeleton, useToast } from '../ui/index.js';
import { PromptDialog } from './PromptDialog.js';
import { deletePrompt, listPrompts, type SavedPrompt } from './promptApi.js';

/** The Prompts page: saved prompts for the slash menu, and the shared chat links. */
export function PromptsPage() {
  const { data, error, reload } = useLoad(listPrompts);
  const { toast } = useToast();
  const [editing, setEditing] = useState<SavedPrompt | null>(null);
  const [adding, setAdding] = useState(false);
  const [deleting, setDeleting] = useState<SavedPrompt | null>(null);

  return (
    <div className="ux flex flex-col gap-8">
      <Card>
        <CardHeader>
          <CardHeading title="Saved prompts" description="Type / in the chat to pick one. The text goes into the message box." />
          <Button variant="primary" onClick={() => setAdding(true)}><Plus size={15} aria-hidden="true" />Add prompt</Button>
        </CardHeader>
        <CardBody>
          {error && <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-[13px] text-danger">{error}</p>}
          {!data && !error && <Skeleton className="h-32 rounded-lg" />}
          {data?.length === 0 && <EmptyState icon={MessageSquareText} title="No saved prompts" text="Add a prompt and give it a slash command." />}
          {data && data.length > 0 && (
            <ul className="divide-y divide-line">
              {data.map((prompt) => (
                <li key={prompt.id} className="flex items-start gap-2 py-4 first:pt-0 last:pb-0">
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-2 text-[14px] font-medium">
                      {prompt.name}
                      <span className="font-mono text-[12.5px] text-accent">{prompt.command}</span>
                    </p>
                    <p className="mt-1 line-clamp-2 whitespace-pre-wrap break-words text-[13px] text-muted">{prompt.text}</p>
                    {prompt.tags.length > 0 && <p className="mt-2 flex flex-wrap gap-1.5">{prompt.tags.map((tag) => <Badge key={tag}>{tag}</Badge>)}</p>}
                  </div>
                  <button type="button" aria-label={`Edit ${prompt.name}`} onClick={() => setEditing(prompt)} className="ux grid size-11 shrink-0 place-items-center rounded-md text-subtle transition-colors hover:bg-surface-2 hover:text-fg md:size-9">
                    <Pencil size={15} aria-hidden="true" />
                  </button>
                  <button type="button" aria-label={`Delete ${prompt.name}`} onClick={() => setDeleting(prompt)} className="ux grid size-11 shrink-0 place-items-center rounded-md text-subtle transition-colors hover:bg-danger-soft hover:text-danger md:size-9">
                    <Trash2 size={15} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </CardBody>
      </Card>

      <SharedLinks />

      <PromptDialog prompt={null} open={adding} onOpenChange={setAdding} onSaved={reload} />
      <PromptDialog prompt={editing} open={editing !== null} onOpenChange={(next) => { if (!next) setEditing(null); }} onSaved={reload} />
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(next) => { if (!next) setDeleting(null); }}
        title="Delete this prompt?"
        description="The slash command stops working."
        confirmLabel="Delete"
        destructive
        onConfirm={async () => {
          if (!deleting) return;
          await deletePrompt(deleting.id);
          reload();
          toast({ title: 'Prompt deleted', variant: 'success' });
        }}
      />
    </div>
  );
}
