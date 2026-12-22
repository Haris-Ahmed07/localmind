import { Monitor, Moon, Sun } from 'lucide-react';
import { cn } from '../ui/cn.js';
import type { ThemePreference } from '../theme.js';

const OPTIONS: Array<{ value: ThemePreference; label: string; icon: typeof Sun }> = [
  { value: 'system', label: 'System theme', icon: Monitor },
  { value: 'light', label: 'Light theme', icon: Sun },
  { value: 'dark', label: 'Dark theme', icon: Moon },
];

export function ThemeToggle({ value, onChange }: { value: ThemePreference; onChange: (value: ThemePreference) => void }) {
  return (
    <div role="radiogroup" aria-label="Theme" className="ux flex rounded-md bg-surface-2 p-0.5 shadow-[inset_0_0_0_1px_var(--border)]">
      {OPTIONS.map(({ value: option, label, icon: Icon }) => (
        <button
          key={option}
          type="button"
          role="radio"
          aria-checked={value === option}
          aria-label={label}
          title={label}
          onClick={() => onChange(option)}
          className={cn(
            'grid size-11 place-items-center rounded-[7px] md:size-8 text-subtle transition-colors duration-150 hover:text-fg',
            value === option && 'bg-surface-3 text-fg',
          )}
        >
          <Icon size={15} strokeWidth={1.75} aria-hidden="true" />
        </button>
      ))}
    </div>
  );
}
