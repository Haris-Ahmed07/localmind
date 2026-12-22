import { ChevronDown, Ellipsis, PanelLeftClose, Plus, Search, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { moveChat } from '../lib/projectApi.js';
import type { ChatSummary } from '../lib/chatApi.js';
import { MoveToProjectDialog } from '../projects/MoveToProjectDialog.js';
import { SidebarProjects } from '../projects/SidebarProjects.js';
import type { ProjectsState } from '../projects/useProjects.js';
import { ChatList } from '../chat/ChatList.js';
import type { ChatsState } from '../chat/useChats.js';
import type { ServerInfo } from '../lib/types.js';
import type { ThemePreference } from '../theme.js';
import { cn } from '../ui/cn.js';
import { Menu, MenuContent, MenuItem, MenuTrigger } from '../ui/Menu.js';
import { Mark } from './Mark.js';
import { TOOL_GROUPS, type Route, type ToolId } from './routes.js';
import { StatusPill } from './StatusPill.js';
import { ThemeToggle } from './ThemeToggle.js';

const STUDIO_KEY = 'aiServer.studioOpen';

interface Props {
  route: Route;
  chatId: string | null;
  chats: ChatsState;
  projects: ProjectsState;
  info: ServerInfo | null;
  open: boolean;
  onClose: () => void;
  onNewChat: () => void;
  onOpenChat: (id: string) => void;
  onDeleted: (id: string) => void;
  onOpenProject: (id: string) => void;
  onNewProject: () => void;
  /** A chat was moved into a project, or out with null. */
  onMoved: (chatId: string, projectId: string | null) => void;
  onTool: (tool: ToolId) => void;
  theme: ThemePreference;
  onTheme: (value: ThemePreference) => void;
  searchRef: React.RefObject<HTMLInputElement | null>;
}

function Studio({ route, onTool }: Pick<Props, 'route' | 'onTool'>) {
  const toolId = route.page === 'tool' ? route.tool : null;
  const [open, setOpen] = useState(() => toolId !== null || localStorage.getItem(STUDIO_KEY) === '1');
  // Opening a different tool page expands the list once; the user can still collapse it.
  const [lastTool, setLastTool] = useState(toolId);
  if (toolId !== lastTool) {
    setLastTool(toolId);
    if (toolId !== null && !open) setOpen(true);
  }
  const toggle = (): void => {
    localStorage.setItem(STUDIO_KEY, open ? '0' : '1');
    setOpen(!open);
  };
  return (
    <section aria-label="Studio" className="border-t border-line px-2 pt-2">
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        aria-controls="studio-list"
        className="ux flex min-h-11 w-full items-center justify-between rounded-md px-3 label-caps text-subtle transition-colors hover:text-fg md:min-h-8"
      >
        Studio
        <ChevronDown size={14} aria-hidden="true" className={cn('transition-transform duration-200', !open && '-rotate-90')} />
      </button>
      <div id="studio-list" className="reveal" data-open={open}>
        <div>
          <div className="scroll-soft max-h-[34dvh] overflow-y-auto pb-2" inert={!open}>
            {TOOL_GROUPS.map((group) => (
              <div key={group.label} className="pb-1.5">
                <div className="px-3 pb-0.5 pt-1.5 label-caps text-subtle">{group.label}</div>
                {group.tools.map(({ id, label, icon: Icon }) => {
                  const active = route.page === 'tool' && route.tool === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => onTool(id)}
                      aria-current={active ? 'page' : undefined}
                      className={cn(
                        'ux relative flex min-h-11 w-full items-center gap-2.5 rounded-md px-3 text-[13px] transition-colors duration-150 md:min-h-8',
                        active ? 'bg-surface-3 text-fg' : 'text-muted hover:bg-surface-2 hover:text-fg',
                      )}
                    >
                      {active && <span className="absolute inset-y-2 left-0 w-0.5 rounded-full bg-accent" aria-hidden="true" />}
                      <Icon size={15} strokeWidth={1.75} aria-hidden="true" />
                      {label}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

export function Sidebar({ route, chatId, chats, projects, info, open, onClose, onNewChat, onOpenChat, onDeleted, onOpenProject, onNewProject, onMoved, onTool, theme, onTheme, searchRef }: Props) {
  const [listError, setListError] = useState<string | null>(null);
  const [moving, setMoving] = useState<ChatSummary | null>(null);
  const deleteChat = (id: string): void => {
    void chats.remove(id).then((ok) => { if (ok) onDeleted(id); });
  };
  const move = async (projectId: string | null): Promise<void> => {
    if (!moving) return;
    await moveChat(moving.id, projectId);
    onMoved(moving.id, projectId);
  };

  return (
    <>
      <div
        className={cn('fixed inset-0 z-30 bg-black/50 backdrop-blur-[2px] transition-opacity duration-200 md:hidden', open ? 'opacity-100' : 'pointer-events-none opacity-0')}
        onClick={onClose}
        aria-hidden="true"
      />
      <aside
        aria-label="Sidebar"
        inert={!open}
        className={cn(
          'ux fixed inset-y-0 left-0 z-40 flex w-[min(86vw,var(--sidebar-w))] flex-col border-r border-line bg-surface shadow-lg transition-transform duration-250 ease-out-ux md:static md:z-10 md:w-[var(--sidebar-w)] md:shrink-0 md:shadow-none md:transition-[margin]',
          open ? 'translate-x-0' : '-translate-x-full md:translate-x-0 md:-ml-[var(--sidebar-w)]',
        )}
      >
        <div className="flex items-center gap-2.5 px-4 pb-2 pt-3.5">
          <Mark />
          <span className="flex-1 text-[15px] font-semibold tracking-tight">LocalMind</span>
          <button type="button" onClick={onClose} aria-label="Close sidebar" className="ux grid size-11 place-items-center rounded-md text-subtle transition-colors hover:bg-surface-2 hover:text-fg md:size-9">
            <PanelLeftClose size={17} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>

        <div className="flex flex-col gap-2 px-3 pb-2">
          <button
            type="button"
            onClick={onNewChat}
            className="ux flex h-11 items-center gap-2.5 rounded-md bg-surface-2 px-3 text-sm font-medium text-fg shadow-[inset_0_0_0_1px_var(--border-strong)] transition-[background,transform] duration-150 hover:bg-surface-3 active:scale-[0.98] md:h-10"
          >
            <Plus size={16} strokeWidth={2} aria-hidden="true" />
            New chat
            <kbd className="ml-auto hidden font-sans text-[11px] text-subtle md:block">Ctrl+Shift+O</kbd>
          </button>
          <label className="relative block">
            <span className="sr-only">Search chats</span>
            <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-subtle" aria-hidden="true" />
            <input
              ref={searchRef}
              type="search"
              value={chats.query}
              onChange={(event) => chats.setQuery(event.target.value)}
              placeholder="Search chats"
              className="ux h-11 w-full rounded-md bg-transparent pl-9 pr-3 text-base text-fg shadow-[inset_0_0_0_1px_var(--border)] outline-none transition-shadow placeholder:text-subtle focus:shadow-[inset_0_0_0_1px_var(--ring)] md:h-9 md:text-[13px] [&::-webkit-search-cancel-button]:hidden"
            />
          </label>
        </div>

        <SidebarProjects
          projects={projects}
          activeProjectId={route.page === 'project' ? route.projectId : null}
          chatsVersion={chats.version}
          activeChatId={route.page === 'chat' ? chatId : null}
          onOpenProject={onOpenProject}
          onNewProject={onNewProject}
          onOpenChat={onOpenChat}
          onRename={(id, title) => void chats.rename(id, title)}
          onDelete={deleteChat}
          onMove={setMoving}
          onError={setListError}
        />

        <div className="flex items-center justify-between px-5 pb-1 pt-2">
          <div className="label-caps text-subtle">Chats</div>
          <Menu>
            <MenuTrigger asChild>
              <button type="button" aria-label="Chat history actions" className="ux grid size-11 place-items-center rounded-sm text-subtle hover:bg-surface-2 md:size-8 hover:text-fg data-[state=open]:bg-surface-2">
                <Ellipsis size={15} aria-hidden="true" />
              </button>
            </MenuTrigger>
            <MenuContent align="end">
              <MenuItem
                danger
                disabled={chats.items.length === 0}
                onSelect={() => {
                  if (window.confirm('Delete ALL chats? This cannot be undone.')) {
                    void chats.removeAll().then((ok) => { if (ok) onDeleted('*'); });
                  }
                }}
              >
                <Trash2 size={14} aria-hidden="true" />Delete all chats
              </MenuItem>
            </MenuContent>
          </Menu>
        </div>

        <nav aria-label="Chat history" className="scroll-soft min-h-0 flex-1 overflow-y-auto px-2">
          {(chats.error ?? listError) && <p className="mx-1 mb-2 rounded-md bg-danger-soft px-3 py-2 text-xs text-danger" role="alert">{chats.error ?? listError}</p>}
          <ChatList
            items={chats.items}
            activeId={route.page === 'chat' ? chatId : null}
            query={chats.query}
            onSelect={onOpenChat}
            onRename={(id, title) => void chats.rename(id, title)}
            onDelete={deleteChat}
            onMove={setMoving}
            onError={setListError}
          />
        </nav>

        <Studio route={route} onTool={onTool} />

        <div className="flex items-stretch gap-2 border-t border-line p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <StatusPill info={info} onOpen={() => onTool('monitor')} />
          <ThemeToggle value={theme} onChange={onTheme} />
        </div>
      </aside>
      <MoveToProjectDialog
        open={moving !== null}
        onOpenChange={(next) => { if (!next) setMoving(null); }}
        projects={projects.items}
        current={moving?.projectId ?? null}
        onMove={move}
      />
    </>
  );
}
