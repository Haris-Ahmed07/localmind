import type { Dispatch, SetStateAction } from 'react';
import { ALWAYS_THINKS_HINT, type ThinkingMode } from './lib/thinkingMode.js';
import { NUMBER_FIELDS, type OptionForm, type ThinkChoice } from './lib/presetForm.js';
import { Badge, Field, Input, Select, Textarea, Tooltip } from './ui/index.js';

interface Props<T extends OptionForm> {
  form: T;
  onChange: Dispatch<SetStateAction<T>>;
  /** none hides the think control, always locks it. Null (unknown) shows the normal control. */
  thinkingMode?: ThinkingMode | null;
}

const THINK_OPTIONS = [
  { value: 'default', label: 'Default' },
  { value: 'true', label: 'On' },
  { value: 'false', label: 'Off' },
];

/** Shared by the preset editor and the Playground. Blank fields are not sent. */
export function OptionFields<T extends OptionForm>({ form, onChange, thinkingMode = null }: Props<T>) {
  const set = <K extends keyof OptionForm>(key: K, value: OptionForm[K]): void => onChange((old) => ({ ...old, [key]: value }));
  return (
    <div className="ux grid gap-4 sm:grid-cols-2">
      {NUMBER_FIELDS.map(({ key, label }) => (
        <Field key={key} label={<span className="font-mono text-xs">{label}</span>}>
          <Input value={form[key]} inputMode="decimal" placeholder="Default" onChange={(e) => set(key, e.target.value)} />
        </Field>
      ))}
      <Field label={<span className="font-mono text-xs">keep_alive</span>} hint="For example 5m, 1h, 0 or -1.">
        <Input value={form.keep_alive} placeholder="Default" onChange={(e) => set('keep_alive', e.target.value)} />
      </Field>
      {thinkingMode === 'always' && (
        <div className="flex min-w-0 flex-col gap-1.5">
          <span className="font-mono text-xs font-medium text-fg">think</span>
          <Tooltip label={ALWAYS_THINKS_HINT}>
            <span tabIndex={0} className="inline-flex h-10 items-center"><Badge tone="accent">Thinks (locked)</Badge></span>
          </Tooltip>
        </div>
      )}
      {thinkingMode !== 'none' && thinkingMode !== 'always' && (
        <Field label={<span className="font-mono text-xs">think</span>}>
          <Select value={form.think} onValueChange={(value) => set('think', value as ThinkChoice)} options={THINK_OPTIONS} />
        </Field>
      )}
      <Field label={<span className="font-mono text-xs">stop</span>} hint="One stop text per line." className="sm:col-span-2">
        <Textarea rows={2} value={form.stop} onChange={(e) => set('stop', e.target.value)} />
      </Field>
    </div>
  );
}
