import { useState } from 'react';
import { EMPTY_FORM, formToServer, serverToForm, type McpFormState } from '../../lib/mcpForm.js';
import type { McpServerJson } from '../../lib/mcpApi.js';
import { errorText } from '../../lib/format.js';
import { Button, Field, Input, NumberInput, Segmented, Sheet, Tabs, TabsContent, TabsList, TabsTrigger, Textarea } from '../../ui/index.js';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The name of the server to edit. Null adds a new one. */
  name: string | null;
  initial: McpServerJson | null;
  existingNames: string[];
  onSave: (name: string, server: McpServerJson) => Promise<void>;
}

const NAME_HINT = 'Letters, digits, space, ".", "_" and "-". The model sees it in the tool names.';

/** The body is mounted again for each open (key), so the draft always starts from the saved server. */
function SheetBody({ name, initial, existingNames, onSave, onDone }: Omit<Props, 'open' | 'onOpenChange'> & { onDone: () => void }) {
  const [newName, setNewName] = useState(name ?? '');
  const [form, setForm] = useState<McpFormState>(initial ? serverToForm(initial) : EMPTY_FORM);
  const [json, setJson] = useState(JSON.stringify(initial ?? { command: '', args: [] }, null, 2));
  const [mode, setMode] = useState<'form' | 'json'>('form');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const patch = (next: Partial<McpFormState>): void => setForm((old) => ({ ...old, ...next }));
  const keep = { enabled: initial?.enabled, disabledTools: initial?.disabledTools };

  const parseJson = (): McpServerJson => {
    const value: unknown = JSON.parse(json);
    if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error('The JSON must be one server object.');
    return value as McpServerJson;
  };

  // Each tab edits the same server. Moving between them converts the text.
  const changeMode = (next: string): void => {
    try {
      if (next === 'json') setJson(JSON.stringify(formToServer(form, keep), null, 2));
      else setForm(serverToForm(parseJson()));
      setError(null);
      setMode(next === 'json' ? 'json' : 'form');
    } catch (reason) {
      setError(errorText(reason));
    }
  };

  const save = async (): Promise<void> => {
    const trimmed = newName.trim();
    if (name === null && existingNames.includes(trimmed)) {
      setError(`A server named "${trimmed}" exists. Edit it, or choose another name.`);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onSave(trimmed, mode === 'json' ? parseJson() : formToServer(form, keep));
      onDone();
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <Field label="Name" hint={NAME_HINT}>
        <Input value={newName} onChange={(event) => setNewName(event.target.value)} disabled={name !== null} maxLength={64} placeholder="filesystem" />
      </Field>
      <Tabs value={mode} onValueChange={changeMode}>
        <TabsList aria-label="Edit mode">
          <TabsTrigger value="form">Form</TabsTrigger>
          <TabsTrigger value="json">JSON</TabsTrigger>
        </TabsList>
        <TabsContent value="form" className="flex flex-col gap-4 pt-4">
          <Segmented
            aria-label="Transport"
            fill
            value={form.transport}
            onValueChange={(transport) => patch({ transport: transport === 'http' ? 'http' : 'stdio' })}
            options={[{ value: 'stdio', label: 'Local program (stdio)' }, { value: 'http', label: 'Web address (http)' }]}
          />
          {form.transport === 'stdio' ? (
            <>
              <Field label="Command" hint="On Windows, npx and uvx work as they are.">
                <Input value={form.command} onChange={(event) => patch({ command: event.target.value })} placeholder="npx" className="font-mono" />
              </Field>
              <Field label="Arguments" hint="One per line. A path with spaces stays on one line.">
                <Textarea value={form.args} onChange={(event) => patch({ args: event.target.value })} rows={3} className="font-mono" placeholder={'-y\n@modelcontextprotocol/server-memory'} />
              </Field>
              <Field label="Environment" hint="One NAME=value per line. Secrets show as ********. Leave them to keep the stored value." optional>
                <Textarea value={form.env} onChange={(event) => patch({ env: event.target.value })} rows={2} className="font-mono" />
              </Field>
              <Field label="Working folder" optional>
                <Input value={form.cwd} onChange={(event) => patch({ cwd: event.target.value })} className="font-mono" placeholder="D:\Projects\My Files" />
              </Field>
            </>
          ) : (
            <>
              <Field label="URL">
                <Input value={form.url} onChange={(event) => patch({ url: event.target.value })} placeholder="http://localhost:8000/mcp" className="font-mono" />
              </Field>
              <Field label="Headers" hint="One Name: value per line. Secrets show as ********. Leave them to keep the stored value." optional>
                <Textarea value={form.headers} onChange={(event) => patch({ headers: event.target.value })} rows={2} className="font-mono" />
              </Field>
            </>
          )}
          <Field label="Call timeout (seconds)" hint="Empty uses 30 seconds." optional>
            <NumberInput value={form.timeoutS} onChange={(timeoutS) => patch({ timeoutS })} min={1} max={600} step={1} />
          </Field>
        </TabsContent>
        <TabsContent value="json" className="pt-4">
          <Field label="Server JSON" hint="The same shape as one entry of mcpServers in Claude Desktop.">
            <Textarea value={json} onChange={(event) => setJson(event.target.value)} rows={12} maxRows={20} spellCheck={false} className="font-mono text-[12.5px]" />
          </Field>
        </TabsContent>
      </Tabs>
      {error && <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-[13px] text-danger [overflow-wrap:anywhere]">{error}</p>}
      <div className="flex justify-end">
        <Button variant="primary" disabled={busy || newName.trim() === ''} onClick={() => void save()}>{busy ? 'Saving…' : 'Save'}</Button>
      </div>
    </div>
  );
}

export function ServerSheet({ open, onOpenChange, ...rest }: Props) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange} title={rest.name === null ? 'Add a custom server' : `Edit ${rest.name}`} description="Saving restarts this server." size="lg">
      {open && <SheetBody key={rest.name ?? 'new'} {...rest} onDone={() => onOpenChange(false)} />}
    </Sheet>
  );
}
