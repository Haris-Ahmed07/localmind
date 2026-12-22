import { useState, type FormEvent } from 'react';
import { errorText } from '../lib/format.js';
import { Button } from '../ui/Button.js';
import { Dialog } from '../ui/Dialog.js';
import { Field } from '../ui/Field.js';
import { Input, Textarea } from '../ui/Input.js';
import { createPrompt, MAX_PROMPT_NAME, MAX_PROMPT_TEXT, updatePrompt, type PromptInput, type SavedPrompt } from './promptApi.js';

interface Props {
  /** The prompt to edit, or null for a new one. */
  prompt: SavedPrompt | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
}

const parseTags = (raw: string): string[] => raw.split(',').map((tag) => tag.trim()).filter(Boolean);

function PromptForm({ prompt, onDone, onSaved }: { prompt: SavedPrompt | null; onDone: () => void; onSaved: () => void }) {
  const [name, setName] = useState(prompt?.name ?? '');
  const [command, setCommand] = useState(prompt?.command ?? '/');
  const [text, setText] = useState(prompt?.text ?? '');
  const [tags, setTags] = useState(prompt?.tags.join(', ') ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const input: PromptInput = { name, command, text, tags: parseTags(tags) };
    try {
      if (prompt) await updatePrompt(prompt.id, input);
      else await createPrompt(input);
      onSaved();
      onDone();
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form id="prompt-form" className="flex flex-col gap-4" onSubmit={(event) => void submit(event)}>
      <Field label="Name"><Input value={name} maxLength={MAX_PROMPT_NAME} onChange={(event) => setName(event.target.value)} /></Field>
      <Field label="Slash command" hint="Type it in the chat to use the prompt. Example: /summarize"><Input value={command} maxLength={33} onChange={(event) => setCommand(event.target.value)} /></Field>
      <Field label="Prompt text" hint="{{selection}} becomes the text you selected on the page. The cursor goes to {{input}}.">
        <Textarea rows={6} value={text} maxLength={MAX_PROMPT_TEXT} onChange={(event) => setText(event.target.value)} />
      </Field>
      <Field label="Tags" optional hint="Separate with commas."><Input value={tags} onChange={(event) => setTags(event.target.value)} /></Field>
      {error && <p className="rounded-md bg-danger-soft px-3 py-2 text-[13px] text-danger" role="alert">{error}</p>}
      <button type="submit" hidden disabled={busy} />
    </form>
  );
}

/** Adds or edits one saved prompt. */
export function PromptDialog({ prompt, open, onOpenChange, onSaved }: Props) {
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={prompt ? 'Edit prompt' : 'Add prompt'}
      footer={(
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button variant="primary" type="submit" form="prompt-form">Save</Button>
        </>
      )}
    >
      {/* The key resets the form for each prompt that opens. */}
      {open && <PromptForm key={prompt?.id ?? 'new'} prompt={prompt} onDone={() => onOpenChange(false)} onSaved={onSaved} />}
    </Dialog>
  );
}
