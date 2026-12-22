import { useEffect, useState } from 'react';
import { isAbort } from '../lib/api.js';
import { listChats, type ChatSummary } from '../lib/chatApi.js';
import { errorText } from '../lib/format.js';

export interface ProjectChatsState {
  /** Newest first. Null until the first answer arrives. */
  items: ChatSummary[] | null;
  error: string | null;
}

/** The chats of one project. They load again when `version` changes. The old list stays on screen while that happens. */
export function useProjectChats(projectId: string, version: number): ProjectChatsState {
  const [state, setState] = useState<ProjectChatsState>({ items: null, error: null });

  useEffect(() => {
    const controller = new AbortController();
    listChats('', controller.signal, projectId).then(
      (page) => setState({ items: page.items, error: null }),
      (reason: unknown) => {
        if (!isAbort(reason)) setState((old) => ({ ...old, error: errorText(reason) }));
      },
    );
    return () => controller.abort();
  }, [projectId, version]);

  return state;
}
