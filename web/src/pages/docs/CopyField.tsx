import { Check, Copy } from 'lucide-react';
import { useState } from 'react';
import { Button, useToast } from '../../ui/index.js';
import { copyWithToast } from './copy.js';

/** A value in a mono box with a Copy button. */
export function CopyField({ label, value }: { label: string; value: string }) {
  const { toast } = useToast();
  const [done, setDone] = useState(false);
  const copy = async (): Promise<void> => {
    await copyWithToast(value, label, toast);
    setDone(true);
    window.setTimeout(() => setDone(false), 1400);
  };
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <p className="text-[13px] font-medium text-muted">{label}</p>
      <div className="flex min-w-0 items-center gap-2 rounded-md bg-surface-2 py-1 pl-3 pr-1 shadow-[inset_0_0_0_1px_var(--border)]">
        <code className="min-w-0 flex-1 select-all truncate text-[13px] text-fg" title={value}>{value}</code>
        <Button size="sm" variant="ghost" onClick={() => void copy()} aria-label={`Copy ${label}`} className="pointer-coarse:h-11">
          {done ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
          {done ? 'Copied' : 'Copy'}
        </Button>
      </div>
    </div>
  );
}
