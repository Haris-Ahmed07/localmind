import { useEffect, useState } from 'react';
import { Markdown } from '../chat/Markdown.js';
import { ThinkingBlock } from '../chat/ThinkingBlock.js';
import { formatDate } from '../lib/format.js';
import { isAbort } from '../lib/api.js';
import { loadSharedChat, type SharedChat, type SharedMessage } from './shareApi.js';

type View = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; chat: SharedChat };

function Message({ message }: { message: SharedMessage }) {
  if (message.role === 'user') {
    return (
      <div className="flex justify-end">
        <div className="max-w-[85%] rounded-[20px] rounded-br-md bg-surface-2 px-4 py-2.5 shadow-[inset_0_0_0_1px_var(--border)]">
          <Markdown source={message.content} className="md-user" />
        </div>
      </div>
    );
  }
  return (
    <div className="min-w-0">
      {message.thinking && <ThinkingBlock text={message.thinking} seconds={message.thinkingSeconds ?? null} active={false} />}
      <Markdown source={message.content} />
    </div>
  );
}

/** The public page of a share link at /s/<id>. It loads one snapshot, needs no API key and shows nothing else of the server. */
export function SharedChatPage({ id }: { id: string }) {
  const [view, setView] = useState<View>({ status: 'loading' });

  useEffect(() => {
    const controller = new AbortController();
    loadSharedChat(id, controller.signal).then(
      (chat) => {
        document.title = chat.title;
        setView({ status: 'ready', chat });
      },
      (reason: unknown) => {
        if (!isAbort(reason)) setView({ status: 'error', message: reason instanceof Error ? reason.message : 'The page could not load.' });
      },
    );
    return () => controller.abort();
  }, [id]);

  return (
    <main className="ux shell-bg min-h-dvh text-fg">
      <div className="mx-auto flex w-full max-w-[var(--content-w)] flex-col gap-8 px-4 pb-16 pt-8 md:px-6">
        {view.status === 'loading' && <p className="text-sm text-subtle" role="status">Loading…</p>}
        {view.status === 'error' && <p className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger" role="alert">{view.message}</p>}
        {view.status === 'ready' && (
          <>
            <header>
              <h1 className="text-xl font-semibold tracking-[-0.02em] md:text-2xl">{view.chat.title}</h1>
              <p className="mt-1 text-[13px] text-subtle">Read-only copy · {view.chat.model} · shared {formatDate(view.chat.sharedAt)}</p>
            </header>
            {view.chat.messages.map((message, index) => <Message key={`${message.createdAt}-${index}`} message={message} />)}
          </>
        )}
      </div>
    </main>
  );
}
