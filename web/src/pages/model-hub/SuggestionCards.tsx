import { Badge } from '../../ui/index.js';
import { SUGGESTIONS } from './suggestions.js';

interface Props {
  disabled: boolean;
  onPick: (name: string) => void;
}

export function SuggestionCards({ disabled, onPick }: Props) {
  return (
    <ul className="m-0 grid list-none grid-cols-1 gap-3 p-0 sm:grid-cols-2 lg:grid-cols-3">
      {SUGGESTIONS.map((item) => (
        <li key={item.name} className="min-w-0">
          <button
            type="button"
            disabled={disabled}
            onClick={() => onPick(item.name)}
            className="ctl flex min-h-11 w-full flex-col items-start gap-1 rounded-lg bg-surface p-4 text-left shadow-[inset_0_0_0_1px_var(--border)] transition-[box-shadow,background-color,transform] duration-150 hover:bg-surface-2 hover:shadow-[inset_0_0_0_1px_var(--border-strong)] active:scale-[0.99] disabled:opacity-50"
          >
            <span className="font-mono text-sm font-medium text-fg">{item.name}</span>
            <span className="text-[13px] text-muted">{item.role}</span>
            <span className="mt-1.5">
              {item.note ? <Badge tone="warning" dot>{item.note}</Badge> : <Badge tone="success" dot>Fits in 8 GB</Badge>}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}
