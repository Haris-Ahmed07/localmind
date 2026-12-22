import { useState } from 'react';
import { errorText } from '../../lib/format.js';
import { Button, Dialog, Field, Textarea } from '../../ui/index.js';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onImport: (json: string) => Promise<void>;
}

const PLACEHOLDER = '{\n  "mcpServers": {\n    "memory": { "command": "npx", "args": ["-y", "@modelcontextprotocol/server-memory"] }\n  }\n}';

function ImportBody({ onImport, onDone }: { onImport: Props['onImport']; onDone: () => void }) {
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      await onImport(text);
      onDone();
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <Field label="JSON" hint="Paste the mcpServers block of claude_desktop_config.json, or the whole file. A server with the same name is replaced.">
        <Textarea value={text} onChange={(event) => setText(event.target.value)} rows={10} maxRows={18} spellCheck={false} placeholder={PLACEHOLDER} className="font-mono text-[12.5px]" />
      </Field>
      {error && <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-[13px] text-danger [overflow-wrap:anywhere]">{error}</p>}
      <div className="flex justify-end">
        <Button variant="primary" disabled={busy || text.trim() === ''} onClick={() => void run()}>{busy ? 'Importing…' : 'Import'}</Button>
      </div>
    </div>
  );
}

export function ImportDialog({ open, onOpenChange, onImport }: Props) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange} size="lg" title="Import JSON" description="Servers start as soon as you import them.">
      {open && <ImportBody onImport={onImport} onDone={() => onOpenChange(false)} />}
    </Dialog>
  );
}
