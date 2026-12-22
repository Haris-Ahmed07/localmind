import { ChevronDown, LayoutTemplate } from 'lucide-react';
import { useCallback, useState } from 'react';
import { useLoad } from '../hooks.js';
import { errorText } from '../lib/format.js';
import { createProject, listTemplates, MAX_SYSTEM_PROMPT_CHARS, updateProject, type Project } from '../lib/projectApi.js';
import { applyTemplate, countTone, EMPTY_FORM, formFromProject, formToInput, isDirty, MEMORY_SCOPE_OPTIONS, type ProjectForm as FormState, type ThinkChoice } from '../lib/projectForm.js';
import type { ModelEntry } from '../chat/useModels.js';
import {
  Button, Card, CardBody, CardDescription, CardHeader, CardHeading, cn, Field, Input, Menu, MenuContent, MenuItem, MenuTrigger, NumberInput, RadioGroup, Segmented, Select, Textarea, useToast,
  type SelectOption,
} from '../ui/index.js';
import { PROJECT_ICON_NAMES, ProjectIcon } from './ProjectIcon.js';

const DEFAULT_MODEL = 'default';
const THINK_OPTIONS: Array<{ value: ThinkChoice; label: string }> = [
  { value: 'default', label: 'Model default' },
  { value: 'on', label: 'On' },
  { value: 'off', label: 'Off' },
];
const COUNT_TONE = { normal: 'text-subtle', warn: 'text-warn', danger: 'text-danger' } as const;

interface Props {
  /** The project to edit. Null makes a new one. */
  project: Project | null;
  models: ModelEntry[];
  onSaved: (project: Project) => void;
}

/** Name, icon, role, defaults and memory scope of one project. Files and chats are on the page next to it. */
export function ProjectForm({ project, models, onSaved }: Props) {
  const { toast } = useToast();
  const saved = project ? formFromProject(project) : EMPTY_FORM;
  const [form, setForm] = useState<FormState>(saved);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const templates = useLoad(useCallback((signal: AbortSignal) => listTemplates(signal), []));
  const set = (change: Partial<FormState>): void => setForm((old) => ({ ...old, ...change }));
  const dirty = project === null ? form.name.trim() !== '' || form.systemPrompt !== '' : isDirty(form, saved);
  const tone = countTone(form.systemPrompt.length);

  const modelOptions: SelectOption[] = [
    { value: DEFAULT_MODEL, label: 'Chat default' },
    ...models.map((model) => ({ value: model.name, label: model.name })),
    // A model that is not installed any more stays visible, so the user sees what is saved.
    ...(form.model !== '' && !models.some((model) => model.name === form.model) ? [{ value: form.model, label: `${form.model} (not installed)` }] : []),
  ];

  const save = async (): Promise<void> => {
    const result = formToInput(form);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const next = project ? await updateProject(project.id, result.input) : await createProject(result.input);
      toast({ title: project ? 'Project saved' : 'Project created', variant: 'success' });
      onSaved(next);
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <Card>
        <CardHeader><CardHeading title="Details" description="How the project looks in the sidebar." /></CardHeader>
        <CardBody className="flex flex-col gap-4">
          <Field label="Name"><Input value={form.name} maxLength={80} onChange={(event) => set({ name: event.target.value })} placeholder="Doctor" autoComplete="off" /></Field>
          <Field label="Icon" hint="Type an emoji, or pick an icon.">
            <div className="flex items-center gap-2">
              <span className="grid size-10 shrink-0 place-items-center rounded-md bg-surface-2 text-fg shadow-[inset_0_0_0_1px_var(--border)] pointer-coarse:size-11"><ProjectIcon icon={form.icon.trim() || 'Folder'} size={18} /></span>
              <Input value={form.icon} maxLength={40} onChange={(event) => set({ icon: event.target.value })} aria-label="Icon name or emoji" autoComplete="off" />
            </div>
            <div className="flex flex-wrap gap-1" role="group" aria-label="Icons">
              {PROJECT_ICON_NAMES.map((name) => (
                <button
                  key={name}
                  type="button"
                  onClick={() => set({ icon: name })}
                  aria-label={name}
                  aria-pressed={form.icon === name}
                  className={cn('ux grid size-11 place-items-center rounded-md text-muted transition-colors hover:bg-surface-2 hover:text-fg md:size-9', form.icon === name && 'bg-surface-3 text-fg')}
                >
                  <ProjectIcon icon={name} size={16} />
                </button>
              ))}
            </div>
          </Field>
          <Field label="Description" optional><Input value={form.description} maxLength={500} onChange={(event) => set({ description: event.target.value })} placeholder="What this project is for" autoComplete="off" /></Field>
        </CardBody>
      </Card>

      <Card>
        <CardHeader>
          <CardHeading title="Role (system prompt)" description="Every chat in this project starts with this text. It tells the model who it is and how to answer." />
          <Menu>
            <MenuTrigger asChild>
              <Button size="sm"><LayoutTemplate size={14} aria-hidden="true" />Start from template<ChevronDown size={14} aria-hidden="true" /></Button>
            </MenuTrigger>
            <MenuContent align="end">
              {templates.data === null && <MenuItem disabled>{templates.error ?? 'Loading…'}</MenuItem>}
              {templates.data?.map((template) => (
                <MenuItem
                  key={template.id}
                  onSelect={() => {
                    set(applyTemplate(form, template));
                    toast({ title: `${template.name} template applied`, description: 'Edit it if you like, then save.' });
                  }}
                >
                  <ProjectIcon icon={template.icon} size={15} className="text-muted" />{template.name}
                </MenuItem>
              ))}
            </MenuContent>
          </Menu>
        </CardHeader>
        <CardBody>
          <Field
            label="System prompt"
            hint={<span className={cn('tabular-nums', COUNT_TONE[tone])}>{form.systemPrompt.length.toLocaleString()} / {MAX_SYSTEM_PROMPT_CHARS.toLocaleString()} characters</span>}
            error={tone === 'danger' ? 'The prompt is too long.' : undefined}
          >
            <Textarea
              value={form.systemPrompt}
              onChange={(event) => set({ systemPrompt: event.target.value })}
              rows={12}
              maxRows={28}
              placeholder="You are a friendly English teacher. Explain mistakes in simple words."
              spellCheck
            />
          </Field>
        </CardBody>
      </Card>

      <Card>
        <CardHeader><CardHeading title="Defaults for new chats" description="A chat in this project uses these unless you change them in the chat." /></CardHeader>
        <CardBody className="grid gap-4 sm:grid-cols-2">
          <Field label="Model" className="sm:col-span-2">
            <Select value={form.model === '' ? DEFAULT_MODEL : form.model} onValueChange={(value) => set({ model: value === DEFAULT_MODEL ? '' : value })} options={modelOptions} />
          </Field>
          <div className="flex flex-col gap-1.5 sm:col-span-2">
            <span className="text-[13px] font-medium text-fg">Thinking</span>
            <Segmented aria-label="Thinking" value={form.think} onValueChange={(value) => set({ think: THINK_OPTIONS.find((o) => o.value === value)?.value ?? 'default' })} options={THINK_OPTIONS} />
            <p className="text-xs leading-5 text-subtle">Only models that can think use this.</p>
          </div>
          <Field label="Temperature" optional hint="0 to 2. Lower is more exact."><NumberInput value={form.temperature} onChange={(value) => set({ temperature: value })} min={0} max={2} step={0.1} /></Field>
          <Field label="Context window" optional hint="Tokens (num_ctx)."><NumberInput value={form.numCtx} onChange={(value) => set({ numCtx: value })} min={512} max={1_048_576} step={256} /></Field>
        </CardBody>
      </Card>

      <Card>
        <CardHeader><CardHeading title="Memory" description="Which long-term memories the chats of this project can use." /></CardHeader>
        <CardBody>
          <RadioGroup aria-label="Memory scope" value={form.memoryScope} onValueChange={(value) => set({ memoryScope: MEMORY_SCOPE_OPTIONS.find((o) => o.value === value)?.value ?? 'global' })} options={MEMORY_SCOPE_OPTIONS} />
        </CardBody>
      </Card>

      <div className="ux sticky bottom-3 z-10 flex flex-wrap items-center gap-3 rounded-lg bg-surface px-4 py-3 shadow-[inset_0_0_0_1px_var(--border-strong),var(--elev-md)]">
        <CardDescription className="mt-0 min-w-0 flex-1" >
          {error ? <span role="alert" className="text-danger">{error}</span> : dirty ? 'You have unsaved changes.' : 'All changes are saved.'}
        </CardDescription>
        {project && <Button variant="ghost" onClick={() => { setForm(saved); setError(null); }} disabled={!dirty || busy}>Revert</Button>}
        <Button variant="primary" onClick={() => void save()} disabled={busy || !dirty}>{busy ? 'Saving…' : project ? 'Save' : 'Create project'}</Button>
      </div>
    </div>
  );
}
