import { useEffect, useState } from 'react';
import { apiJson, postJson } from '../../lib/api.js';
import { errorText } from '../../lib/format.js';
import { moeLabel, parseModelInsight, type ModelInsight } from '../../lib/insight.js';
import type { ShowResponse, TagModel } from '../../lib/types.js';
import { ALIAS_PATTERN, CACHE_TYPES, DEFAULT_PROFILE, saveTurboProfile, type TurboProfile } from '../../lib/turboApi.js';
import { Badge, Button, Checkbox, Field, Input, NumberInput, Select, Sheet, Slider, useToast } from '../../ui/index.js';
import { ErrorNotice } from './ErrorNotice.js';

interface Props {
  alias: string | null;
  profile: TurboProfile | null;
  onClose: () => void;
  onSaved: () => void;
}

const CACHE_OPTIONS = CACHE_TYPES.map((type) => ({ value: type, label: type }));

export function TurboEditor({ alias: initialAlias, profile: initial, onClose, onSaved }: Props) {
  const [alias, setAlias] = useState(initialAlias ?? '');
  const [profile, setProfile] = useState<TurboProfile>(initial ?? DEFAULT_PROFILE);
  const [models, setModels] = useState<TagModel[]>([]);
  const [insight, setInsight] = useState<ModelInsight | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const { toast } = useToast();
  const set = <K extends keyof TurboProfile>(key: K, value: TurboProfile[K] | undefined): void =>
    setProfile((old) => {
      const next = { ...old, [key]: value };
      if (value === undefined) delete next[key];
      return next;
    });

  useEffect(() => {
    apiJson<{ models: TagModel[] }>('/api/tags').then(
      (data) => setModels((data.models ?? []).filter((m) => m.details?.family !== 'turbo' && m.details?.family !== 'router')),
      (reason: unknown) => setError(errorText(reason)),
    );
  }, []);

  useEffect(() => {
    if (!profile.ollamaModel) return;
    const controller = new AbortController();
    postJson<ShowResponse>('/api/show', { model: profile.ollamaModel }, controller.signal).then(
      (show) => setInsight(parseModelInsight(show.model_info)),
      () => setInsight(null),
    );
    return () => controller.abort();
  }, [profile.ollamaModel]);

  const blocks = insight?.blockCount ?? 99;
  const moe = insight ? moeLabel(insight) : null;

  const save = async (): Promise<void> => {
    setSaving(true);
    try {
      setError(null);
      if (!ALIAS_PATTERN.test(alias)) throw new Error('Alias: use lowercase letters, digits, dot, dash or underscore (up to 64).');
      if (!profile.ollamaModel) throw new Error('Pick a model.');
      await saveTurboProfile(alias, profile);
      toast({ title: 'Profile saved', description: `turbo/${alias}`, variant: 'success' });
      onSaved();
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setSaving(false);
    }
  };

  const modelOptions = models.map((m) => ({ value: m.name, label: m.name }));
  // A saved profile can point at a model that is gone. Keep it visible instead of an empty box.
  if (profile.ollamaModel && !modelOptions.some((o) => o.value === profile.ollamaModel)) {
    modelOptions.unshift({ value: profile.ollamaModel, label: profile.ollamaModel });
  }

  return (
    <Sheet
      open
      onOpenChange={(open) => !open && onClose()}
      size="lg"
      title={initialAlias ? 'Edit profile' : 'New profile'}
      description={initialAlias ? `turbo/${initialAlias}` : 'Settings for one llama.cpp server.'}
      footer={<Button variant="primary" disabled={saving} onClick={() => void save()}>{saving ? 'Saving…' : 'Save profile'}</Button>}
    >
      <div className="ux flex flex-col gap-6">
        <ErrorNotice message={error} />
        <div className="grid gap-4">
          <Field label="Alias" hint={`The model name is turbo/${alias || '…'}.`}>
            <Input value={alias} disabled={initialAlias !== null} autoComplete="off" spellCheck={false} onChange={(e) => setAlias(e.target.value.toLowerCase())} />
          </Field>
          <Field label="Ollama model" hint="Its GGUF file is reused. There is no second download.">
            <Select value={profile.ollamaModel || undefined} onValueChange={(value) => set('ollamaModel', value)} options={modelOptions} placeholder="Select a model" />
          </Field>
          {insight && (
            <p className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[13px] text-muted">
              <span>Layers <span className="tabular-nums text-fg">{insight.blockCount ?? 'unknown'}</span></span>
              <span>Context <span className="tabular-nums text-fg">{insight.contextLength ?? 'unknown'}</span></span>
              {moe ? <Badge tone="warning">MoE: {moe}</Badge> : <span>Dense model (n-cpu-moe has no effect)</span>}
            </p>
          )}
        </div>

        <fieldset className="m-0 flex min-w-0 flex-col gap-4 border-0 p-0">
          <legend className="mb-3 p-0 text-[13px] font-semibold text-fg">Memory placement</legend>
          <Field label="n-cpu-moe" hint="Keeps the expert weights of the first N layers in RAM. Raise it until the model fits in VRAM. Lower is faster.">
            <Slider
              min={0}
              max={blocks}
              value={profile.nCpuMoe ?? 0}
              disabled={profile.cpuMoe === true}
              format={(value) => (profile.nCpuMoe === undefined ? 'off' : String(value))}
              onValueChange={(value) => set('nCpuMoe', value)}
            />
          </Field>
          <div className="grid gap-x-4 gap-y-1 sm:grid-cols-2">
            <Checkbox label="cpu-moe" description="All experts in RAM." checked={profile.cpuMoe === true} onCheckedChange={(checked) => set('cpuMoe', checked === true ? true : undefined)} />
            <Checkbox label="Flash attention" checked={profile.flashAttn} onCheckedChange={(checked) => set('flashAttn', checked === true)} />
            <Checkbox label="mlock" checked={profile.mlock === true} onCheckedChange={(checked) => set('mlock', checked === true ? true : undefined)} />
            <Checkbox label="no-mmap" checked={profile.noMmap === true} onCheckedChange={(checked) => set('noMmap', checked === true ? true : undefined)} />
          </div>
        </fieldset>

        <fieldset className="m-0 flex min-w-0 flex-col gap-4 border-0 p-0">
          <legend className="mb-3 p-0 text-[13px] font-semibold text-fg">Performance</legend>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="ngl (GPU layers)" hint="99 puts every layer on the GPU.">
              <NumberInput value={profile.nGpuLayers} min={0} max={999} step={1} onChange={(value) => set('nGpuLayers', value ?? 0)} />
            </Field>
            <Field label="ctx (context size)" hint="Larger context uses more VRAM.">
              <NumberInput value={profile.ctxSize} min={512} max={1048576} step={256} onChange={(value) => set('ctxSize', value ?? DEFAULT_PROFILE.ctxSize)} />
            </Field>
            <Field label="threads" hint="CPU threads. 6 or 5 is good for a 6 core CPU.">
              <NumberInput value={profile.threads ?? null} min={1} max={256} step={1} placeholder="Auto" onChange={(value) => set('threads', value ?? undefined)} />
            </Field>
            <Field label="batch" hint="Prompt batch size.">
              <NumberInput value={profile.batch ?? null} min={1} step={1} placeholder="Default" onChange={(value) => set('batch', value ?? undefined)} />
            </Field>
            <Field label="ubatch" hint="Physical batch size.">
              <NumberInput value={profile.ubatch ?? null} min={1} step={1} placeholder="Default" onChange={(value) => set('ubatch', value ?? undefined)} />
            </Field>
            <span className="hidden sm:block" />
            <Field label="KV cache K">
              <Select value={profile.cacheTypeK} onValueChange={(value) => set('cacheTypeK', value)} options={CACHE_OPTIONS} />
            </Field>
            <Field label="KV cache V" hint="A quantized V cache needs flash attention.">
              <Select value={profile.cacheTypeV} onValueChange={(value) => set('cacheTypeV', value)} options={CACHE_OPTIONS} />
            </Field>
          </div>
        </fieldset>
      </div>
    </Sheet>
  );
}
