import { Download, Ellipsis, FileJson, FileText, FolderInput, Link2, Pencil, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { downloadChat, getChat, groupChats, type ChatSummary } from '../lib/chatApi.js';
import { errorText } from '../lib/format.js';
import { cn } from '../ui/cn.js';
import { printChat } from '../share/printChat.js';
import { ShareDialog } from '../share/ShareDialog.js';
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from '../ui/Menu.js';

interface Props {
  items: ChatSummary[];
  activeId: string | null;
  query: string;
  onSelect: (id: string) => void;
  onRename: (id: string, title: string) => void;
  onDelete: (id: string) => void;
  onMove: (item: ChatSummary) => void;
  onError: (message: string) => void;
}

function RenameInput({ initial, onDone }: { initial: string; onDone: (title: string | null) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => ref.current?.select(), []);
  return (
    <input
      ref={ref}
      defaultValue={initial}
      aria-label="Chat title"
      maxLength={120}
      className="ux h-8 min-w-0 flex-1 rounded-sm bg-surface-3 px-2 text-[13px] text-fg shadow-[inset_0_0_0_1px_var(--ring)] outline-none"
      onClick={(event) => event.stopPropagation()}
      onBlur={(event) => onDone(event.currentTarget.value.trim() || null)}
      onKeyDown={(event) => {
        if (event.key === 'Enter') onDone(event.currentTarget.value.trim() || null);
        if (event.key === 'Escape') onDone(null);
      }}
    />
  );
}

/** One chat of the history, with its menu. */
export function ChatRow({ item, active, onSelect, onRename, onDelete, onMove, onError }: Omit<Props, 'items' | 'activeId' | 'query'> & { item: ChatSummary; active: boolean }) {
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [sharing, setSharing] = useState(false);
  const run = (action: () => Promise<void>): void => void action().catch((reason: unknown) => onError(errorText(reason)));

  if (confirming) {
    return (
      <div className="flex min-h-11 items-center gap-1 rounded-md bg-danger-soft pl-3 pr-1 text-[13px]" role="alertdialog" aria-label={`Delete ${item.title}?`}>
        <span className="min-w-0 flex-1 truncate text-danger">Delete this chat?</span>
        <button type="button" className="ux h-9 rounded-sm px-2.5 text-danger hover:bg-danger-soft" onClick={() => onDelete(item.id)}>Delete</button>
        <button type="button" className="ux h-9 rounded-sm px-2.5 text-muted hover:bg-surface-3" onClick={() => setConfirming(false)}>Cancel</button>
      </div>
    );
  }

  return (
    <div
      className={cn(
        'group relative flex min-h-11 items-center rounded-md transition-colors duration-150 md:min-h-9',
        active ? 'bg-surface-3 text-fg' : 'text-muted hover:bg-surface-2 hover:text-fg',
      )}
    >
      {editing ? (
        <div className="flex flex-1 items-center px-1">
          <RenameInput
            initial={item.title}
            onDone={(title) => {
              setEditing(false);
              if (title && title !== item.title) onRename(item.id, title);
            }}
          />
        </div>
      ) : (
        <button type="button" onClick={() => onSelect(item.id)} aria-current={active ? 'page' : undefined} className="ux flex h-full min-h-11 min-w-0 flex-1 items-center rounded-md px-3 text-[13px] md:min-h-9" title={`${item.title}\n${item.model} · ${new Date(item.updatedAt).toLocaleString()}`}>
          <span className="truncate">{item.title}</span>
        </button>
      )}
      {!editing && (
        <Menu>
          <MenuTrigger asChild>
            <button
              type="button"
              aria-label={`Actions for ${item.title}`}
              className="ux mr-1 grid size-11 shrink-0 md:size-9 place-items-center rounded-sm text-subtle opacity-0 transition-opacity duration-150 hover:text-fg focus-visible:opacity-100 group-hover:opacity-100 data-[state=open]:opacity-100 [@media(hover:none)]:opacity-100"
            >
              <Ellipsis size={16} aria-hidden="true" />
            </button>
          </MenuTrigger>
          <MenuContent align="start">
            <MenuItem onSelect={() => setEditing(true)}><Pencil size={14} aria-hidden="true" />Rename</MenuItem>
            <MenuItem onSelect={() => onMove(item)}><FolderInput size={14} aria-hidden="true" />Move to project…</MenuItem>
            <MenuItem onSelect={() => run(() => downloadChat(item.id, 'md'))}><Download size={14} aria-hidden="true" />Export as Markdown</MenuItem>
            <MenuItem onSelect={() => run(async () => printChat(await getChat(item.id)))}><FileText size={14} aria-hidden="true" />Export as PDF</MenuItem>
            <MenuItem onSelect={() => run(() => downloadChat(item.id, 'json'))}><FileJson size={14} aria-hidden="true" />Export as JSON</MenuItem>
            <MenuItem onSelect={() => setSharing(true)}><Link2 size={14} aria-hidden="true" />Share link…</MenuItem>
            <MenuSeparator />
            <MenuItem danger onSelect={() => setConfirming(true)}><Trash2 size={14} aria-hidden="true" />Delete</MenuItem>
          </MenuContent>
        </Menu>
      )}
      <ShareDialog chatId={item.id} title={item.title} open={sharing} onOpenChange={setSharing} />
    </div>
  );
}

/** Chats grouped by Today, Yesterday, Previous 7 days and Older. */
export function ChatList({ items, activeId, query, ...handlers }: Props) {
  if (items.length === 0) {
    return <p className="px-3 py-6 text-center text-[13px] text-subtle">{query ? 'No chat matches your search.' : 'Your chats will show up here.'}</p>;
  }
  return (
    <div className="flex flex-col gap-4 pb-3">
      {groupChats(items).map((group) => (
        <section key={group.name} aria-label={group.name}>
          <div className="px-3 pb-1 label-caps text-subtle">{group.name}</div>
          <div className="flex flex-col gap-px">
            {group.items.map((item) => (
              <ChatRow key={item.id} item={item} active={item.id === activeId} {...handlers} />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
