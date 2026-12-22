import { Brain, Columns2, Lock, Paperclip, Plus, SlidersHorizontal, Wrench } from 'lucide-react';
import { useRef, type Ref } from 'react';
import { ALWAYS_THINKS_HINT, type ThinkingMode } from '../lib/thinkingMode.js';
import { cn } from '../ui/cn.js';
import { Menu, MenuCheckboxItem, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from '../ui/Menu.js';
import { Tooltip } from '../ui/Tooltip.js';

interface Props {
  ref?: Ref<HTMLButtonElement>;
  onAttach: () => void;
  toolsOn: boolean;
  toolsSupported: boolean;
  onToolsOn: (on: boolean) => void;
  onToolSettings: () => void;
  thinkingMode: ThinkingMode;
  think: boolean;
  onThink: (on: boolean) => void;
  compareAvailable: boolean;
  onCompare: () => void;
  /** Something is on. Phones hide the chips, so the + button shows a dot instead. */
  anyActive: boolean;
}

/** The + button: attach files and switch on the extras. The state of each extra shows as a chip next to it. */
export function ComposerMenu({ ref, onAttach, toolsOn, toolsSupported, onToolsOn, onToolSettings, thinkingMode, think, onThink, compareAvailable, onCompare, anyActive }: Props) {
  // A popover opened from a menu item must keep the focus. The menu would give it back to the + button.
  const keepFocus = useRef(false);
  const openAfterClose = (open: () => void) => (): void => {
    keepFocus.current = true;
    open();
  };

  return (
    <Menu>
      <Tooltip label="Attach files, tools and more">
        <MenuTrigger asChild>
          <button
            ref={ref}
            type="button"
            aria-label="Attach files, tools and more"
            className="ux relative grid size-11 shrink-0 place-items-center rounded-sm text-muted transition-colors hover:bg-surface-3 hover:text-fg data-[state=open]:bg-surface-3 data-[state=open]:text-fg md:size-9"
          >
            <Plus size={19} aria-hidden="true" />
            <span aria-hidden="true" className={cn('absolute right-2 top-2 size-1.5 rounded-full bg-accent sm:hidden', !anyActive && 'hidden')} />
          </button>
        </MenuTrigger>
      </Tooltip>
      <MenuContent
        side="top"
        align="start"
        className="w-[min(calc(100vw-1.5rem),16rem)]"
        onCloseAutoFocus={(event) => {
          if (!keepFocus.current) return;
          keepFocus.current = false;
          event.preventDefault();
        }}
      >
        <MenuItem className="min-h-11 sm:min-h-9" onSelect={onAttach}>
          <Paperclip size={16} aria-hidden="true" />
          Attach files
        </MenuItem>
        <MenuSeparator />
        <MenuCheckboxItem className="min-h-11 sm:min-h-9" checked={toolsOn && toolsSupported} disabled={!toolsSupported} onCheckedChange={onToolsOn}>
          <Wrench size={16} aria-hidden="true" />
          Tools
        </MenuCheckboxItem>
        <MenuItem className="min-h-11 sm:min-h-9" onSelect={openAfterClose(onToolSettings)}>
          <SlidersHorizontal size={16} aria-hidden="true" />
          Tool settings
        </MenuItem>
        {thinkingMode === 'optional' && (
          <MenuCheckboxItem className="min-h-11 sm:min-h-9" checked={think} onCheckedChange={onThink}>
            <Brain size={16} aria-hidden="true" />
            Thinks
          </MenuCheckboxItem>
        )}
        {thinkingMode === 'always' && (
          <MenuCheckboxItem className="min-h-11 py-2 sm:min-h-9" checked disabled>
            <Brain size={16} aria-hidden="true" className="self-start mt-0.5" />
            <span className="min-w-0">
              <span className="flex items-center gap-1.5">Thinks<Lock size={12} aria-hidden="true" className="text-subtle" /></span>
              {/* The chip with this hint is hidden on phones, so the menu carries it. */}
              <span className="mt-0.5 block text-[11.5px] leading-snug text-subtle">{ALWAYS_THINKS_HINT}</span>
            </span>
          </MenuCheckboxItem>
        )}
        <MenuSeparator />
        <MenuItem className="min-h-11 sm:min-h-9" disabled={!compareAvailable} onSelect={openAfterClose(onCompare)}>
          <Columns2 size={16} aria-hidden="true" />
          Compare models
        </MenuItem>
      </MenuContent>
    </Menu>
  );
}
