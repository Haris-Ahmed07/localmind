import { Download, Plug, Plus } from 'lucide-react';
import { useState } from 'react';
import { useLoad, usePolling } from '../../hooks.js';
import { errorText } from '../../lib/format.js';
import { importMcpJson, loadMcpConfig, loadMcpStatus, restartMcpServer, saveMcpServers, type McpServerJson, type McpServers } from '../../lib/mcpApi.js';
import { toggledTool, withoutServer, withServer } from '../../lib/mcpForm.js';
import { Button, ConfirmDialog, EmptyState, Skeleton, Toolbar, ToolbarSpacer, useToast } from '../../ui/index.js';
import { AddServerDialog } from './AddServerDialog.js';
import { ImportDialog } from './ImportDialog.js';
import { ServerCard } from './ServerCard.js';
import { ServerSheet } from './ServerSheet.js';

const STATUS_POLL_MS = 3000;
/** The name of the sheet target. A string edits that server. `new` adds one. Null is closed. */
type Editing = string | { create: true } | null;

export function McpPage() {
  const { toast } = useToast();
  const config = useLoad(loadMcpConfig);
  const polled = usePolling(loadMcpStatus, STATUS_POLL_MS);
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(false);
  const [editing, setEditing] = useState<Editing>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const servers: McpServers = config.data?.mcpServers ?? {};
  const names = Object.keys(servers);
  const statusOf = (name: string) => polled.data?.find((item) => item.name === name);
  const editName = typeof editing === 'string' ? editing : null;

  // The server returns the masked config. A masked value that comes back keeps the stored secret.
  const save = async (next: McpServers): Promise<void> => {
    await saveMcpServers(next);
    config.reload();
  };

  const attempt = async (title: string, work: () => Promise<void>): Promise<void> => {
    try {
      await work();
    } catch (reason) {
      toast({ title, description: errorText(reason), variant: 'error' });
    }
  };

  const updateServer = (name: string, server: McpServerJson): Promise<void> => attempt('Could not save', () => save(withServer(servers, name, server)));

  return (
    <div className="ux flex flex-col gap-6">
      <Toolbar>
        <Button variant="primary" onClick={() => setAdding(true)} disabled={!config.data}><Plus size={15} aria-hidden="true" />Add a server</Button>
        <Button onClick={() => setImporting(true)}><Download size={15} aria-hidden="true" />Import JSON</Button>
        <ToolbarSpacer />
        <p className="text-[12.5px] text-subtle">Config file: data/mcp.json</p>
      </Toolbar>

      {config.error && <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-[13px] text-danger">{config.error}</p>}
      {!config.data && !config.error && (
        <div className="grid gap-4 md:grid-cols-2" role="status" aria-label="Loading MCP servers">
          <Skeleton className="h-44 rounded-lg" />
          <Skeleton className="h-44 rounded-lg" />
        </div>
      )}
      {config.data && names.length === 0 && (
        <div className="rounded-lg bg-surface shadow-[inset_0_0_0_1px_var(--border)]">
          <EmptyState
            icon={Plug}
            title="No MCP servers yet"
            text="An MCP server gives the model more tools, such as files or web pages. Add a free one, or import your Claude Desktop config."
            action={<Button variant="primary" onClick={() => setAdding(true)}>Add a server</Button>}
          />
        </div>
      )}
      {names.length > 0 && (
        <ul className="grid gap-4 md:grid-cols-2" aria-label="MCP servers">
          {names.map((name) => {
            const server = servers[name];
            if (!server) return null;
            return (
              <li key={name} className="min-w-0">
                <ServerCard
                  name={name}
                  server={server}
                  status={statusOf(name)}
                  onEnabled={(enabled) => void updateServer(name, { ...server, enabled })}
                  onToolEnabled={(tool, enabled) => void updateServer(name, toggledTool(server, tool, enabled))}
                  onRestart={() => void attempt('Could not restart', async () => { await restartMcpServer(name); toast({ title: `Restarting ${name}`, variant: 'info' }); })}
                  onEdit={() => setEditing(name)}
                  onDelete={() => setRemoving(name)}
                />
              </li>
            );
          })}
        </ul>
      )}

      <AddServerDialog
        open={adding}
        onOpenChange={setAdding}
        presets={config.data?.presets ?? []}
        existingNames={names}
        onAdd={async (name, server) => {
          await save(withServer(servers, name, server));
          toast({ title: `${name} added`, variant: 'success' });
        }}
        onCustom={() => {
          setAdding(false);
          setEditing({ create: true });
        }}
      />
      <ImportDialog
        open={importing}
        onOpenChange={setImporting}
        onImport={async (json) => {
          const result = await importMcpJson(json);
          config.reload();
          toast({ title: `Imported ${result.imported.length} ${result.imported.length === 1 ? 'server' : 'servers'}`, description: result.imported.join(', '), variant: 'success' });
        }}
      />
      <ServerSheet
        open={editing !== null}
        onOpenChange={(open) => !open && setEditing(null)}
        name={editName}
        initial={editName === null ? null : (servers[editName] ?? null)}
        existingNames={names}
        onSave={(name, server) => save(withServer(servers, name, server))}
      />
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(open) => !open && setRemoving(null)}
        title={`Delete ${removing ?? ''}?`}
        description="The server stops and its settings are removed from data/mcp.json."
        confirmLabel="Delete"
        destructive
        onConfirm={async () => {
          if (removing === null) return;
          await save(withoutServer(servers, removing));
          toast({ title: `${removing} deleted`, variant: 'success' });
        }}
      />
    </div>
  );
}
