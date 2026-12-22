import { SlidersHorizontal } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/Popover.js';
import type { ChatSettingsForm } from './settings.js';

interface Props {
  settings: ChatSettingsForm;
  onSettings: (settings: ChatSettingsForm) => void;
  onReset: () => void;
}

const FIELD = 'ux h-11 w-full rounded-md bg-surface-3 px-3 text-base text-fg shadow-[inset_0_0_0_1px_var(--border)] outline-none transition-shadow placeholder:text-subtle focus:shadow-[inset_0_0_0_1px_var(--ring)] md:h-9 md:text-[13px]';

export function SettingsPopover({ settings, onSettings, onReset }: Props) {
  const set = (key: keyof ChatSettingsForm, value: string): void => onSettings({ ...settings, [key]: value });
  const field = (key: Exclude<keyof ChatSettingsForm, 'system'>, label: string, placeholder: string, mode: 'decimal' | 'numeric' | 'text') => (
    <label className="block space-y-1">
      <span className="text-[11.5px] text-subtle">{label}</span>
      <input className={FIELD} value={settings[key]} placeholder={placeholder} inputMode={mode} onChange={(event) => set(key, event.target.value)} />
    </label>
  );
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" aria-label="Chat settings" className="ux grid size-11 place-items-center rounded-md text-muted transition-colors hover:bg-surface-2 hover:text-fg data-[state=open]:bg-surface-2 data-[state=open]:text-fg md:size-9">
          <SlidersHorizontal size={17} strokeWidth={1.75} aria-hidden="true" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[min(92vw,24rem)] space-y-3 p-4">
        <label className="block space-y-1">
          <span className="text-[11.5px] text-subtle">System prompt / custom instructions</span>
          <textarea
            rows={4}
            value={settings.system}
            onChange={(event) => set('system', event.target.value)}
            className="ux w-full resize-y rounded-md bg-surface-3 px-3 py-2 text-base leading-relaxed text-fg shadow-[inset_0_0_0_1px_var(--border)] outline-none placeholder:text-subtle focus:shadow-[inset_0_0_0_1px_var(--ring)] md:text-[13px]"
          />
        </label>
        <div className="grid grid-cols-2 gap-3">
          {field('temperature', 'Temperature', 'default', 'decimal')}
          {field('numCtx', 'Context (num_ctx)', 'default', 'numeric')}
          {field('numPredict', 'Max tokens', 'default', 'numeric')}
          {field('keepAlive', 'Keep alive', '5m, 1h, 0, -1', 'text')}
        </div>
        <div className="flex items-center justify-between gap-3">
          <p className="text-[11.5px] leading-snug text-subtle">Saved with this chat. Blank fields use the model defaults.</p>
          <button type="button" onClick={onReset} className="ux h-11 shrink-0 rounded-md px-3 text-[13px] text-muted hover:bg-surface-3 hover:text-fg md:h-8">Reset</button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
