import { useCallback, useEffect, useState } from 'react';
import { isAbort } from '../lib/api.js';
import { deleteAllChats, deleteChat, listChats, NO_PROJECT, renameChat, type ChatSummary } from '../lib/chatApi.js';
import { errorText } from '../lib/format.js';

const SEARCH_DELAY_MS = 250;

export interface ChatsState {
  items: ChatSummary[];
  /** Counts up with each reload. A part that lists other chats loads again when it changes. */
  version: number;
  query: string;
  setQuery: (query: string) => void;
  error: string | null;
  reload: () => void;
  rename: (id: string, title: string) => Promise<boolean>;
  /** Resolve to true when the server did the change. The error shows in `error`. */
  remove: (id: string) => Promise<boolean>;
  removeAll: () => Promise<boolean>;
}

/** The chat list with a debounced search. Used by the Chat sidebar and the History tab. */
export function useChats(): ChatsState {
  const [items, setItems] = useState<ChatSummary[]>([]);
  const [query, setQuery] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      // The history shows the chats that are in no project. A search looks in all of them.
      listChats(query, controller.signal, query ? undefined : NO_PROJECT).then(
        (page) => {
          setItems(page.items);
          setError(null);
        },
        (reason: unknown) => {
          if (!isAbort(reason)) setError(errorText(reason));
        },
      );
    }, query ? SEARCH_DELAY_MS : 0);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, version]);

  const reload = useCallback(() => setVersion((v) => v + 1), []);
  const change = useCallback(
    async (action: () => Promise<unknown>): Promise<boolean> => {
      try {
        await action();
        reload();
        return true;
      } catch (reason) {
        setError(errorText(reason));
        return false;
      }
    },
    [reload],
  );

  return {
    items,
    version,
    query,
    setQuery,
    error,
    reload,
    rename: (id, title) => change(() => renameChat(id, title)),
    remove: (id) => change(() => deleteChat(id)),
    removeAll: () => change(deleteAllChats),
  };
}
