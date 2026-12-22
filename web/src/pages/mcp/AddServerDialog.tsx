import { Plus } from 'lucide-react';
import { useState } from 'react';
import { errorText } from '../../lib/format.js';
import { commandLine, presetToServer } from '../../lib/mcpForm.js';
import type { McpPreset, McpServerJson } from '../../lib/mcpApi.js';
import { Badge, Button, Dialog, Field, Input } from '../../ui/index.js';

const REQUIRES: Record<McpPreset['requires'], string> = { node: 'Needs Node.js (npx)', uv: 'Needs uv (uvx)' };

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  presets: McpPreset[];
  existingNames: string[];
  onAdd: (name: string, server: McpServerJson) => Promise<void>;
  onCustom: () => void;
}

function PresetRow({ preset, taken, onAdd }: { preset: McpPreset; taken: boolean; onAdd: Props['onAdd'] }) {
  const [folder, setFolder] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const server = presetToServer(preset, folder || '<folder>');

  const add = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      await onAdd(preset.id, presetToServer(preset, folder));
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setBusy(false);
    }
  };

  return (
    <li className="flex flex-col gap-2.5 rounded-lg bg-surface-2 p-3.5 shadow-[inset_0_0_0_1px_var(--border)]">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[14px] font-semibold">{preset.label}</span>
        <Badge>{REQUIRES[preset.requires]}</Badge>
        <span className="ml-auto text-[11.5px] text-subtle">{preset.package}</span>
      </div>
      <p className="text-[13px] text-muted">{preset.description}</p>
      <p className="overflow-x-auto whitespace-nowrap rounded-sm bg-surface px-2.5 py-1.5 font-mono text-[12px] text-muted">{commandLine(server)}</p>
      {preset.needsFolder && (
        <Field label="Folder the model may use" hint="A path on the PC that runs this server.">
          <Input value={folder} onChange={(event) => setFolder(event.target.value)} placeholder="D:\Projects" className="font-mono" />
        </Field>
      )}
      {error && <p role="alert" className="text-[12.5px] text-danger">{error}</p>}
      <div>
        <Button variant="primary" size="sm" className="pointer-coarse:h-11" disabled={busy || taken || (preset.needsFolder && folder.trim() === '')} onClick={() => void add()}>
          <Plus size={14} aria-hidden="true" />{taken ? 'Already added' : 'Add'}
        </Button>
      </div>
    </li>
  );
}

export function AddServerDialog({ open, onOpenChange, presets, existingNames, onAdd, onCustom }: Props) {
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      size="lg"
      title="Add a server"
      description="Free servers that need no API key. The first start can take a minute, while npx or uvx downloads the package."
      footer={<Button onClick={onCustom}>Add a custom server</Button>}
    >
      <ul className="flex flex-col gap-3" aria-label="Server presets">
        {presets.map((preset) => (
          <PresetRow key={preset.id} preset={preset} taken={existingNames.includes(preset.id)} onAdd={async (name, server) => { await onAdd(name, server); onOpenChange(false); }} />
        ))}
      </ul>
    </Dialog>
  );
}
