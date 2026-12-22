import { useCallback, useState, type Dispatch, type SetStateAction } from 'react';
import { useLoad } from '../../hooks.js';
import { apiFetch, apiJson, jsonInit } from '../../lib/api.js';
import { errorText } from '../../lib/format.js';
import { EMPTY_PRESET_FORM, formToPreset, presetToForm, type PresetForm } from '../../lib/presetForm.js';
import { GLOBAL_PRESET_KEY, type PresetMap } from '../../lib/types.js';
import { useModelThinkingMode } from '../../lib/useThinking.js';
import { OptionFields } from '../../OptionFields.js';
import { Button, CodeBlock, ConfirmDialog, Field, Sheet, Skeleton, Textarea, useToast } from '../../ui/index.js';
import { ErrorNotice } from './ErrorNotice.js';

interface Props {
  model: string;
  onClose: () => void;
}

const presetUrl = (model: string): string => `/admin/presets/${encodeURIComponent(model)}`;

function safePreview(form: PresetForm): string {
  try {
    return JSON.stringify(formToPreset(form), null, 2);
  } catch (reason) {
    return errorText(reason);
  }
}

export function PresetEditor({ model, onClose }: Props) {
  const load = useCallback((signal: AbortSignal) => apiJson<PresetMap>('/admin/presets', undefined, signal), []);
  const { data, error: loadError, loading, reload } = useLoad(load);
  const { toast } = useToast();
  const [form, setForm] = useState<PresetForm | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  // The global preset has no single model. It stays editable. The server skips think for models that cannot think.
  const thinkingMode = useModelThinkingMode(model === GLOBAL_PRESET_KEY ? null : model);
  const thinkEditable = thinkingMode === null || thinkingMode === 'optional';
  const isGlobal = model === GLOBAL_PRESET_KEY;

  const current = form ?? (data ? presetToForm(data[model]) : EMPTY_PRESET_FORM);
  const setCurrent: Dispatch<SetStateAction<PresetForm>> = (update) => {
    setForm(typeof update === 'function' ? update(current) : update);
  };

  const save = async (): Promise<void> => {
    setSaving(true);
    try {
      setError(null);
      await apiFetch(presetUrl(model), jsonInit('PUT', formToPreset(thinkEditable ? current : { ...current, think: 'default' })));
      toast({ title: 'Defaults saved', description: isGlobal ? 'Applies to all models.' : model, variant: 'success' });
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setSaving(false);
    }
  };

  const remove = async (): Promise<void> => {
    await apiFetch(presetUrl(model), { method: 'DELETE' });
    setForm(EMPTY_PRESET_FORM);
    toast({ title: 'Defaults removed', variant: 'success' });
  };

  return (
    <>
      <Sheet
        open
        onOpenChange={(open) => !open && onClose()}
        size="lg"
        title={isGlobal ? 'Global defaults' : 'Defaults'}
        description={isGlobal ? 'Used for every model.' : model}
        footer={
          <>
            <Button variant="danger" onClick={() => setConfirmRemove(true)} disabled={loading}>Remove defaults</Button>
            <Button variant="primary" onClick={() => void save()} disabled={loading || saving}>{saving ? 'Saving…' : 'Save'}</Button>
          </>
        }
      >
        <div className="ux flex flex-col gap-5">
          <ErrorNotice message={loadError} onRetry={reload} />
          <ErrorNotice message={error} />
          <p className="text-[13px] leading-5 text-muted">
            Client values always win. Order: client request, then this model, then global defaults. Blank fields are not saved.
          </p>
          {loading && !data ? (
            <div className="grid gap-4 sm:grid-cols-2" aria-busy="true">
              {Array.from({ length: 6 }, (_, index) => <Skeleton key={index} className="h-14" />)}
            </div>
          ) : (
            <>
              <OptionFields form={current} onChange={setCurrent} thinkingMode={thinkingMode} />
              <Field label="System prompt" hint={isGlobal ? undefined : 'Added when the request has no system message.'}>
                <Textarea rows={3} value={current.system} onChange={(e) => setCurrent((old) => ({ ...old, system: e.target.value }))} />
              </Field>
              <Field label="Extra options" hint={<>Raw JSON, for example <code className="font-mono">{'{"num_thread": 6}'}</code>.</>}>
                <Textarea rows={3} className="font-mono text-xs" value={current.extraOptions} onChange={(e) => setCurrent((old) => ({ ...old, extraOptions: e.target.value }))} />
              </Field>
              <details className="group">
                <summary className="cursor-pointer select-none text-[13px] font-medium text-muted hover:text-fg">Preview JSON</summary>
                <div className="mt-2"><CodeBlock code={safePreview(current)} language="json" /></div>
              </details>
            </>
          )}
        </div>
      </Sheet>
      <ConfirmDialog
        open={confirmRemove}
        onOpenChange={setConfirmRemove}
        title="Remove defaults?"
        description={isGlobal ? 'The global defaults are cleared.' : `The saved defaults of ${model} are cleared.`}
        confirmLabel="Remove"
        destructive
        onConfirm={remove}
      />
    </>
  );
}
