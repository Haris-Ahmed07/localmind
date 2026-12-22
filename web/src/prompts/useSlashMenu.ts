import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { isAbort } from '../lib/api.js';
import { listPrompts, type SavedPrompt } from './promptApi.js';
import { buildSlashItems, filterSlashItems, insertPrompt, slashQuery, type Inserted, type SlashItem } from './slash.js';

const MAX_SELECTION_CHARS = 8000;

/** Remembers the last text that the user selected on the page. Clicking the composer clears the selection, so {{selection}} needs this copy. */
function useLastSelection(): { take: () => string } {
  const last = useRef('');
  useEffect(() => {
    const onChange = (): void => {
      const text = document.getSelection()?.toString().trim() ?? '';
      if (text !== '') last.current = text.slice(0, MAX_SELECTION_CHARS);
    };
    document.addEventListener('selectionchange', onChange);
    return () => document.removeEventListener('selectionchange', onChange);
  }, []);
  return {
    take: () => {
      const text = last.current;
      last.current = '';
      return text;
    },
  };
}

interface Params {
  text: string;
  caret: number;
  /** A saved prompt was picked. The composer shows the new text and moves the cursor. */
  onInsert: (inserted: Inserted) => void;
  /** A built-in command was picked. It runs at once. */
  onBuiltIn: (command: string) => void;
}

export interface SlashMenu {
  open: boolean;
  items: SlashItem[];
  active: number;
  setActive: (index: number) => void;
  pick: (item: SlashItem) => void;
  /** Handles the arrows, Enter, Tab and Escape while the menu is open. Returns true when it used the key. */
  onKeyDown: (event: KeyboardEvent) => boolean;
}

/** The "/" menu of the composer: filtered by what the user types, with the keyboard and with taps. */
export function useSlashMenu({ text, caret, onInsert, onBuiltIn }: Params): SlashMenu {
  const [prompts, setPrompts] = useState<SavedPrompt[]>([]);
  const [active, setActive] = useState(0);
  const [dismissed, setDismissed] = useState(false);
  const selection = useLastSelection();
  const query = slashQuery(text, caret);
  const items = useMemo(() => (query === null ? [] : filterSlashItems(buildSlashItems(prompts), query)), [prompts, query]);
  const open = query !== null && !dismissed && items.length > 0;
  const typing = query !== null;

  // The prompts load when the user types the "/", so a change on the Prompts page shows up at once.
  useEffect(() => {
    if (!typing) {
      setDismissed(false);
      return;
    }
    const controller = new AbortController();
    listPrompts(controller.signal).then(setPrompts, (reason: unknown) => {
      // Without the list, the menu still offers the built-in commands.
      if (!isAbort(reason)) setPrompts([]);
    });
    return () => controller.abort();
  }, [typing]);

  useEffect(() => setActive(0), [query]);

  const pick = (item: SlashItem): void => {
    if (item.kind === 'builtin') onBuiltIn(item.command);
    else onInsert(insertPrompt(item.text ?? '', selection.take()));
  };

  const onKeyDown = (event: KeyboardEvent): boolean => {
    if (!open || event.nativeEvent.isComposing) return false;
    const chosen = items[active];
    if (event.key === 'ArrowDown') setActive((index) => (index + 1) % items.length);
    else if (event.key === 'ArrowUp') setActive((index) => (index - 1 + items.length) % items.length);
    else if (event.key === 'Escape') setDismissed(true);
    else if ((event.key === 'Enter' && !event.shiftKey) || event.key === 'Tab') {
      if (chosen) pick(chosen);
    } else return false;
    event.preventDefault();
    return true;
  };

  return { open, items, active, setActive, pick, onKeyDown };
}
