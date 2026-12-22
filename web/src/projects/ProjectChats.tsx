import { MessageSquare, Plus } from 'lucide-react';
import { formatDate } from '../lib/format.js';
import type { Project } from '../lib/projectApi.js';
import { Button, Card, CardBody, CardHeader, CardHeading, EmptyState } from '../ui/index.js';
import { useProjectChats } from './useProjectChats.js';

interface Props {
  project: Project;
  onNewChat: () => void;
  onOpenChat: (id: string) => void;
}

/** The chats of one project, newest first. */
export function ProjectChats({ project, onNewChat, onOpenChat }: Props) {
  // A new chat changes the count, so the list loads again.
  const { items: loaded, error } = useProjectChats(project.id, project.chatCount);
  const items = loaded ?? [];

  return (
    <Card>
      <CardHeader>
        <CardHeading title="Chats" description="Chats that use the role of this project." />
        <Button variant="primary" size="sm" onClick={onNewChat}><Plus size={14} aria-hidden="true" />New chat in project</Button>
      </CardHeader>
      <CardBody>
        {error && <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-[13px] text-danger">{error}</p>}
        {loaded !== null && items.length === 0 && !error && <EmptyState icon={MessageSquare} title="No chats yet" text="Start a chat. It uses the role and the defaults of this project." className="py-8" />}
        {items.length > 0 && (
          <ul className="flex flex-col gap-px" aria-label="Chats in this project">
            {items.map((chat) => (
              <li key={chat.id}>
                <button type="button" onClick={() => onOpenChat(chat.id)} className="ux flex min-h-11 w-full min-w-0 items-center gap-3 rounded-md px-3 text-left text-[13.5px] text-fg transition-colors hover:bg-surface-2">
                  <span className="min-w-0 flex-1 truncate">{chat.title}</span>
                  <span className="hidden shrink-0 text-xs text-subtle sm:block">{formatDate(chat.updatedAt)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </CardBody>
    </Card>
  );
}
