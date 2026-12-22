import { useId, type ReactNode } from 'react';
import { Field, Select, Switch } from '../../../ui/index.js';
import { NONE_VALUE } from './form.js';

/** A setting with a label and help text on the left and its switch on the right. */
export function SwitchRow({ label, hint, checked, onChange, disabled, badge }: { label: string; hint?: ReactNode; checked: boolean; onChange: (on: boolean) => void; disabled?: boolean; badge?: ReactNode }) {
  const id = useId();
  return (
    <div className="ux flex min-h-11 items-start justify-between gap-4 py-1.5">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor={id} className="text-[13px] font-medium text-fg">{label}</label>
          {badge}
        </div>
        {hint && <p className="mt-0.5 text-xs leading-5 text-subtle">{hint}</p>}
      </div>
      <Switch id={id} checked={checked} onCheckedChange={onChange} disabled={disabled} className="mt-0.5" />
    </div>
  );
}

interface ModelSelectProps {
  label: string;
  value: string;
  models: string[];
  onChange: (value: string) => void;
  empty: string;
  hint?: ReactNode;
}

/** A model list. A saved model that is not installed stays selectable and is marked. */
export function ModelSelect({ label, value, models, onChange, empty, hint }: ModelSelectProps) {
  const names = value !== '' && !models.includes(value) ? [value, ...models] : models;
  const options = [
    { value: NONE_VALUE, label: empty },
    ...names.map((name) => ({ value: name, label: models.includes(name) ? name : `${name} (not installed)` })),
  ];
  return (
    <Field label={label} hint={hint}>
      <Select value={value === '' ? NONE_VALUE : value} onValueChange={(next) => onChange(next === NONE_VALUE ? '' : next)} options={options} />
    </Field>
  );
}
