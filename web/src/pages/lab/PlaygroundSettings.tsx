import type { Dispatch, SetStateAction } from 'react';
import { ALWAYS_THINKS_HINT, type ThinkingMode } from '../../lib/thinkingMode.js';
import { EMPTY_OPTION_FORM, type OptionForm, type ThinkChoice } from '../../lib/presetForm.js';
import type { TagModel } from '../../lib/types.js';
import { Badge, Button, Field, Input, Segmented, Select, Slider, Switch, Textarea, Tooltip } from '../../ui/index.js';

const DEFAULT_TEMPERATURE = 0.8;
const DEFAULT_TOP_P = 0.9;

const THINK_OPTIONS = [
  { value: 'default', label: 'Default' },
  { value: 'true', label: 'On' },
  { value: 'false', label: 'Off' },
];

interface Props {
  models: TagModel[];
  model: string;
  onModel: (name: string) => void;
  system: string;
  onSystem: (text: string) => void;
  form: OptionForm;
  onForm: Dispatch<SetStateAction<OptionForm>>;
  thinkingMode: ThinkingMode | null;
  jsonFormat: boolean;
  onJsonFormat: (on: boolean) => void;
  stream: boolean;
  onStream: (on: boolean) => void;
}

type NumericKey = 'num_ctx' | 'num_predict' | 'top_k' | 'min_p' | 'repeat_penalty' | 'seed';

const NUMBER_INPUTS: ReadonlyArray<{ key: NumericKey; label: string; hint: string }> = [
  { key: 'num_ctx', label: 'Context window', hint: 'num_ctx, in tokens.' },
  { key: 'num_predict', label: 'Max tokens', hint: 'num_predict. -1 means no limit.' },
  { key: 'top_k', label: 'Top K', hint: 'top_k' },
  { key: 'min_p', label: 'Min P', hint: 'min_p' },
  { key: 'repeat_penalty', label: 'Repeat penalty', hint: 'repeat_penalty' },
  { key: 'seed', label: 'Seed', hint: 'Same seed and temperature 0 repeat the answer.' },
];

/** The settings of one request: a rail on desktop, the body of a Sheet on phones. */
export function PlaygroundSettings({ models, model, onModel, system, onSystem, form, onForm, thinkingMode, jsonFormat, onJsonFormat, stream, onStream }: Props) {
  const set = <K extends keyof OptionForm>(key: K, value: OptionForm[K]): void => onForm((old) => ({ ...old, [key]: value }));
  const slider = (key: 'temperature' | 'top_p', fallback: number): number => (form[key] === '' || Number.isNaN(Number(form[key])) ? fallback : Number(form[key]));
  return (
    <div className="flex flex-col gap-5">
      <Field label="Model">
        <Select value={model || undefined} onValueChange={onModel} options={models.map((m) => ({ value: m.name, label: m.name }))} placeholder="No models" disabled={models.length === 0} />
      </Field>
      <Field label="System prompt" optional>
        <Textarea rows={3} maxRows={8} value={system} onChange={(e) => onSystem(e.target.value)} placeholder="You are a helpful assistant." />
      </Field>
      <Field label="Temperature" hint={form.temperature === '' ? 'Model default. Move the slider to override.' : undefined}>
        <Slider min={0} max={2} step={0.05} value={slider('temperature', DEFAULT_TEMPERATURE)} onValueChange={(v) => set('temperature', String(v))} format={(v) => v.toFixed(2)} />
      </Field>
      <Field label="Top P" hint={form.top_p === '' ? 'Model default. Move the slider to override.' : undefined}>
        <Slider min={0} max={1} step={0.05} value={slider('top_p', DEFAULT_TOP_P)} onValueChange={(v) => set('top_p', String(v))} format={(v) => v.toFixed(2)} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        {NUMBER_INPUTS.map(({ key, label, hint }) => (
          <Field key={key} label={label} hint={key === 'seed' ? hint : undefined}>
            <Input value={form[key]} inputMode="decimal" placeholder="default" title={hint} onChange={(e) => set(key, e.target.value)} />
          </Field>
        ))}
      </div>
      <Field label="Keep alive" hint="For example 5m, 1h, 0 (unload now) or -1 (forever).">
        <Input value={form.keep_alive} placeholder="default" onChange={(e) => set('keep_alive', e.target.value)} />
      </Field>
      <Field label="Stop sequences" hint="One per line." optional>
        <Textarea rows={2} maxRows={6} value={form.stop} onChange={(e) => set('stop', e.target.value)} />
      </Field>
      {thinkingMode !== 'none' && (
        <Field label="Thinking">
          {thinkingMode === 'always' ? (
            <Tooltip label={ALWAYS_THINKS_HINT}><span className="w-fit"><Badge tone="accent" tabIndex={0}>Always thinks</Badge></span></Tooltip>
          ) : (
            <Segmented aria-label="Thinking" value={form.think} onValueChange={(v) => set('think', v as ThinkChoice)} options={THINK_OPTIONS} fill />
          )}
        </Field>
      )}
      <div className="flex flex-col gap-3 border-t border-line pt-4">
        <label className="flex min-h-9 items-center justify-between gap-3 text-sm text-fg pointer-coarse:min-h-11">
          Stream the reply
          <Switch checked={stream} onCheckedChange={onStream} />
        </label>
        <label className="flex min-h-9 items-center justify-between gap-3 text-sm text-fg pointer-coarse:min-h-11">
          JSON format
          <Switch checked={jsonFormat} onCheckedChange={onJsonFormat} />
        </label>
        <Button variant="ghost" size="sm" className="self-start" onClick={() => onForm(EMPTY_OPTION_FORM)}>Reset options</Button>
      </div>
    </div>
  );
}
