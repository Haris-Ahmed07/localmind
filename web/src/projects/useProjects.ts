import { useCallback, useEffect, useState } from 'react';
import { isAbort } from '../lib/api.js';
import { errorText } from '../lib/format.js';
import { listProjects, type Project } from '../lib/projectApi.js';

export interface ProjectsState {
  items: Project[];
  /** False until the first answer arrives. */
  loaded: boolean;
  error: string | null;
  reload: () => void;
}

/** The project list for the sidebar and the pages. Call reload() after a change. */
export function useProjects(): ProjectsState {
  const [items, setItems] = useState<Project[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    listProjects(controller.signal).then(
      (list) => {
        setItems(list);
        setError(null);
        setLoaded(true);
      },
      (reason: unknown) => {
        if (!isAbort(reason)) setError(errorText(reason));
      },
    );
    return () => controller.abort();
  }, [version]);

  const reload = useCallback(() => setVersion((v) => v + 1), []);
  return { items, loaded, error, reload };
}
