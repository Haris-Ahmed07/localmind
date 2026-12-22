import { useCallback, useEffect, useState } from 'react';
import { hashFor, parseHash, type Route } from './routes.js';

interface RouteState {
  route: Route;
  /** The chat that the Chat page shows. It stays when a tool page opens, so a running reply is not lost. */
  chatId: string | null;
}

function read(): RouteState {
  const route = parseHash(window.location.hash);
  return { route, chatId: route.page === 'chat' ? route.chatId : null };
}

/** Hash routing: #/chat/<id>, #/models and so on. The old #/history opens the chat page. */
export function useRoute(): RouteState & { navigate: (route: Route) => void } {
  const [state, setState] = useState<RouteState>(read);

  useEffect(() => {
    const onChange = (): void => {
      const route = parseHash(window.location.hash);
      setState((old) => ({ route, chatId: route.page === 'chat' ? route.chatId : old.chatId }));
    };
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);

  // Setting the hash fires hashchange, which updates the state. Same hash: nothing to do.
  const navigate = useCallback((route: Route): void => {
    const hash = hashFor(route);
    if (window.location.hash !== hash) window.location.hash = hash;
  }, []);

  return { ...state, navigate };
}
