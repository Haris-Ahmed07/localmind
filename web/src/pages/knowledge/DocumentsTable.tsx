import { Download, FileCode2, FileJson, FileText, Globe, MessageSquare, RefreshCw, Trash2, type LucideIcon } from 'lucide-react';
import { useState } from 'react';
import { errorText } from '../../lib/format.js';
import { deleteDocument } from '../../lib/harnessApi.js';
import { Badge, ConfirmDialog, DataTable, EmptyState, useToast, type Column, type RowAction } from '../../ui/index.js';
import { openDocFile, reindexDoc, type KnowledgeDoc } from './api.js';
import { chatHash, docKind, extensionOf, formatSize, shortDate, type DocKind } from './logic.js';

const ICONS: Record<DocKind, LucideIcon> = { pdf: FileText, document: FileText, web: Globe, data: FileJson, code: FileCode2, text: FileText };

interface Props {
  collection: string;
  docs: KnowledgeDoc[] | null;
  loading: boolean;
  onChanged: () => void;
}

export function DocumentsTable({ collection, docs, loading, onChanged }: Props) {
  const { toast } = useToast();
  const [removing, setRemoving] = useState<KnowledgeDoc | null>(null);

  const fail = (title: string, reason: unknown): void => toast({ title, description: errorText(reason), variant: 'error' });

  const columns: Column<KnowledgeDoc>[] = [
    {
      key: 'name',
      header: 'Name',
      sortValue: (doc) => doc.name.toLowerCase(),
      cell: (doc) => {
        const Icon = ICONS[docKind(doc.name)];
        const chat = chatHash(collection, doc);
        return (
          <span className="flex min-w-0 items-center gap-2.5">
            <Icon size={16} strokeWidth={1.6} aria-hidden="true" className="shrink-0 text-muted" />
            <span className="min-w-0 truncate">{doc.name}</span>
            {chat && (
              <a href={chat} className="inline-flex shrink-0 items-center gap-1 text-[12px] text-accent underline-offset-2 hover:underline" onClick={(event) => event.stopPropagation()}>
                <MessageSquare size={12} aria-hidden="true" />Chat
              </a>
            )}
          </span>
        );
      },
    },
    { key: 'type', header: 'Type', cell: (doc) => <Badge>{extensionOf(doc.name) || 'file'}</Badge>, sortValue: (doc) => extensionOf(doc.name) },
    { key: 'size', header: 'Size', align: 'right', cell: (doc) => formatSize(doc.size ?? doc.chars), sortValue: (doc) => doc.size ?? doc.chars },
    { key: 'chunks', header: 'Chunks', align: 'right', sortValue: (doc) => doc.chunks },
    {
      key: 'embedded',
      header: 'Embedded',
      cell: (doc) => (doc.embedded ? <Badge tone="success" dot>Embedded</Badge> : <Badge tone="warning" dot>Waiting</Badge>),
      sortValue: (doc) => (doc.embedded ? 1 : 0),
    },
    { key: 'createdAt', header: 'Added', cell: (doc) => shortDate(doc.createdAt), sortValue: (doc) => doc.createdAt },
  ];

  const actions: RowAction<KnowledgeDoc>[] = [
    {
      label: 'Open or download',
      icon: <Download size={15} aria-hidden="true" />,
      disabled: (doc) => !doc.hasFile,
      onSelect: (doc) => void openDocFile(collection, doc).then(
        (blocked) => { if (blocked) toast({ title: 'The browser blocked the new tab', description: 'The file was downloaded instead.', variant: 'info' }); },
        (reason: unknown) => fail('Could not open the file', reason),
      ),
    },
    {
      label: 'Re-embed',
      icon: <RefreshCw size={15} aria-hidden="true" />,
      onSelect: (doc) => {
        void reindexDoc(collection, doc.id).then(
          () => {
            toast({ title: `Re-embedded ${doc.name}`, variant: 'success' });
            onChanged();
          },
          (reason: unknown) => fail('Could not re-embed', reason),
        );
      },
    },
    { label: 'Delete', icon: <Trash2 size={15} aria-hidden="true" />, danger: true, onSelect: setRemoving },
  ];

  return (
    <>
      <DataTable
        caption={`Documents in ${collection}`}
        rows={docs ?? []}
        columns={columns}
        rowKey={(doc) => doc.id}
        actions={actions}
        loading={loading && docs === null}
        defaultSort={{ key: 'createdAt', direction: 'desc' }}
        empty={<EmptyState icon={FileText} title="No documents yet" text="Drop files above to add them to this collection." />}
      />
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(open) => { if (!open) setRemoving(null); }}
        title={`Delete "${removing?.name ?? ''}"?`}
        description="The document and its chunks are removed from this collection."
        confirmLabel="Delete"
        destructive
        onConfirm={async () => {
          if (!removing) return;
          await deleteDocument(collection, removing.id);
          toast({ title: `Deleted ${removing.name}`, variant: 'success' });
          onChanged();
        }}
      />
    </>
  );
}
