import { ChevronRight, Plus } from 'lucide-react';
import { useState } from 'react';
import { ChatRow } from '../chat/ChatList.js';
import type { ChatSummary } from '../lib/chatApi.js';
import type { Project } from '../lib/projectApi.js';
import { cn } from '../ui/cn.js';
import { ProjectIcon } from './ProjectIcon.js';
import { useProjectChats } from './useProjectChats.js';
import type { ProjectsState } from './useProjects.js';

interface ChatHandlers {
  activeChatId: string | null;
  onOpenChat: (id: string) => void;
  onRename: (id: string, title: string) => void;
  onDelete: (id: string) => void;
  onMove: (item: ChatSummary) => void;
  onError: (message: string) => void;
}

interface Props extends ChatHandlers {
  projects: ProjectsState;
  /** The id of the project page that is open. */
  activeProjectId: string | null;
  /** Changes when the chat list changes, so the open projects load their chats again. */
  chatsVersion: number;
  onOpenProject: (id: string) => void;
  onNewProject: () => void;
}

function NestedChats({ projectId, chatsVersion, activeChatId, onOpenChat, ...handlers }: ChatHandlers & { projectId: string; chatsVersion: number }) {
  const items = useProjectChats(projectId, chatsVersion).items ?? [];
  if (items.length === 0) return <p className="py-1.5 pl-3 text-xs text-subtle">No chats yet.</p>;
  return (
    <div className="flex flex-col gap-px">
      {items.map((item) => <ChatRow key={item.id} item={item} active={item.id === activeChatId} onSelect={onOpenChat} {...handlers} />)}
    </div>
  );
}

function ProjectRow({ project, active, open, onToggle, onOpen }: { project: Project; active: boolean; open: boolean; onToggle: () => void; onOpen: () => void }) {
  return (
    <div className={cn('flex min-h-11 items-center rounded-md transition-colors duration-150 md:min-h-9', active ? 'bg-surface-3 text-fg' : 'text-muted hover:bg-surface-2 hover:text-fg')}>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        aria-label={`${open ? 'Hide' : 'Show'} chats of ${project.name}`}
        disabled={project.chatCount === 0}
        className="ux grid size-11 shrink-0 place-items-center rounded-sm text-subtle hover:text-fg disabled:opacity-30 md:size-9"
      >
        <ChevronRight size={14} aria-hidden="true" className={cn('transition-transform duration-200', open && 'rotate-90')} />
      </button>
      <button type="button" onClick={onOpen} aria-current={active ? 'page' : undefined} className="ux flex h-full min-h-11 min-w-0 flex-1 items-center gap-2 rounded-md pr-3 text-left text-[13px] md:min-h-9">
        <ProjectIcon icon={project.icon} size={15} />
        <span className="min-w-0 flex-1 truncate">{project.name}</span>
        {project.chatCount > 0 && <span className="text-[11px] tabular-nums text-subtle">{project.chatCount}</span>}
      </button>
    </div>
  );
}

/** The projects above the chat history. A project opens its page. Its chats are nested below it. */
export function SidebarProjects({ projects, activeProjectId, chatsVersion, onOpenProject, onNewProject, ...chat }: Props) {
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const toggle = (id: string): void => setOpen((old) => {
    const next = new Set(old);
    if (!next.delete(id)) next.add(id);
    return next;
  });

  return (
    <section aria-label="Projects" className="px-2 pb-1">
      <div className="flex items-center justify-between px-3 pt-2">
        <div className="label-caps text-subtle">Projects</div>
        <button type="button" onClick={onNewProject} aria-label="New project" className="ux grid size-11 place-items-center rounded-sm text-subtle hover:bg-surface-2 hover:text-fg md:size-8">
          <Plus size={15} aria-hidden="true" />
        </button>
      </div>
      {projects.error && <p className="mx-1 mb-1 rounded-md bg-danger-soft px-3 py-2 text-xs text-danger" role="alert">{projects.error}</p>}
      <div className="scroll-soft max-h-[30dvh] overflow-y-auto">
        {projects.loaded && projects.items.length === 0 && (
          <button type="button" onClick={onNewProject} className="ux min-h-11 w-full rounded-md px-3 text-left text-xs leading-5 text-subtle transition-colors hover:bg-surface-2 hover:text-fg">
            Give your chats a role, like a doctor or a teacher. New project
          </button>
        )}
        {projects.items.map((project) => (
          <div key={project.id}>
            <ProjectRow project={project} active={project.id === activeProjectId} open={open.has(project.id)} onToggle={() => toggle(project.id)} onOpen={() => onOpenProject(project.id)} />
            {open.has(project.id) && project.chatCount > 0 && (
              <div className="ml-5 border-l border-line pl-1">
                <NestedChats projectId={project.id} chatsVersion={chatsVersion} {...chat} />
              </div>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
