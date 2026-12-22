import { Brain, Code2, Zap, type LucideIcon } from 'lucide-react';
import type { TestSelection } from '../../lib/testRunner.js';
import { cn, Switch } from '../../ui/index.js';

interface Suite {
  key: keyof TestSelection;
  title: string;
  text: string;
  icon: LucideIcon;
}

const SUITES: readonly Suite[] = [
  { key: 'speed', title: 'Speed', text: 'Tokens per second, time to first token and prompt speed.', icon: Zap },
  { key: 'iq', title: 'Intelligence', text: 'Short reasoning questions with exact answers.', icon: Brain },
  { key: 'code', title: 'Coding', text: 'Write functions. The unit tests run in a sandbox.', icon: Code2 },
];

interface Props {
  selection: TestSelection;
  onChange: (next: TestSelection) => void;
  disabled: boolean;
}

export function SuiteCards({ selection, onChange, disabled }: Props) {
  return (
    <div className="grid gap-3 md:grid-cols-3">
      {SUITES.map(({ key, title, text, icon: Icon }) => (
        <div key={key} className={cn('flex flex-col gap-3 rounded-lg bg-surface p-4 shadow-[inset_0_0_0_1px_var(--border)] transition-shadow md:p-5', selection[key] && 'shadow-[inset_0_0_0_1px_var(--accent)]')}>
          <div className="flex items-center gap-3">
            <span className="grid size-9 shrink-0 place-items-center rounded-md bg-surface-2 text-muted shadow-[inset_0_0_0_1px_var(--border)]"><Icon size={18} strokeWidth={1.7} aria-hidden="true" /></span>
            <h3 className="min-w-0 flex-1 text-[15px] font-semibold text-fg">{title}</h3>
            <Switch checked={selection[key]} disabled={disabled} aria-label={`Run the ${title} suite`} onCheckedChange={(on) => onChange({ ...selection, [key]: on })} />
          </div>
          <p className="text-[13px] leading-5 text-muted">{text}</p>
        </div>
      ))}
    </div>
  );
}
