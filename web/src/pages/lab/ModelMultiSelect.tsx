import { Boxes } from 'lucide-react';
import { formatBytes } from '../../lib/format.js';
import type { TagModel } from '../../lib/types.js';
import { Button, Checkbox, EmptyState, Skeleton } from '../../ui/index.js';

interface Props {
  models: TagModel[] | null;
  loading: boolean;
  error: string | null;
  selected: string[];
  onChange: (next: string[]) => void;
  disabled: boolean;
}

export function ModelMultiSelect({ models, loading, error, selected, onChange, disabled }: Props) {
  if (error) return <p role="alert" className="rounded-lg bg-danger-soft px-4 py-3 text-sm text-danger">{error}</p>;
  if (loading && !models) {
    return <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-14 rounded-lg" />)}</div>;
  }
  if (!models || models.length === 0) {
    return <div className="rounded-lg bg-surface shadow-[inset_0_0_0_1px_var(--border)]"><EmptyState icon={Boxes} title="No models installed" text="Pull a model first, then come back to test it." /></div>;
  }
  const toggle = (name: string, on: boolean): void => onChange(on ? [...selected, name] : selected.filter((item) => item !== name));
  const all = selected.length === models.length;
  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex items-center justify-between gap-3 text-[13px] text-muted">
        <span aria-live="polite">{selected.length} of {models.length} selected</span>
        <Button size="sm" variant="ghost" disabled={disabled} onClick={() => onChange(all ? [] : models.map((m) => m.name))}>{all ? 'Clear selection' : 'Select all'}</Button>
      </div>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {models.map((model) => {
          const on = selected.includes(model.name);
          return (
            <div
              key={model.name}
              className={`flex items-center rounded-lg bg-surface px-3.5 py-2.5 shadow-[inset_0_0_0_1px_var(--border)] transition-shadow ${on ? 'shadow-[inset_0_0_0_1px_var(--accent)]' : ''}`}
            >
              <Checkbox
                className="min-w-0 flex-1"
                disabled={disabled}
                checked={on}
                onCheckedChange={(value) => toggle(model.name, value === true)}
                label={<span className="break-all font-mono text-[13px]">{model.name}</span>}
                description={[model.details?.parameter_size, model.details?.quantization_level, formatBytes(model.size)].filter(Boolean).join(' · ')}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}
