import { ChevronDown, Pencil, RotateCw, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { commandLine, stateLabel } from '../../lib/mcpForm.js';
import type { McpServerJson, McpServerStatus, McpState } from '../../lib/mcpApi.js';
import { Badge, Button, Card, CardActions, CardBody, CardHeader, StatusDot, Switch, Tooltip, cn, type Tone } from '../../ui/index.js';

const STATE_TONE: Record<McpState, Tone> = { connected: 'success', connecting: 'warning', error: 'danger', disabled: 'neutral' };

interface Props {
  name: string;
  server: McpServerJson;
  status: McpServerStatus | undefined;
  onEnabled: (enabled: boolean) => void;
  onToolEnabled: (tool: string, enabled: boolean) => void;
  onRestart: () => void;
  onEdit: () => void;
  onDelete: () => void;
}

export function ServerCard({ name, server, status, onEnabled, onToolEnabled, onRestart, onEdit, onDelete }: Props) {
  const [open, setOpen] = useState(false);
  const state = status?.state ?? 'disabled';
  const tools = status?.tools ?? [];
  const enabled = server.enabled !== false;
  const detailsId = `mcp-details-${name.replace(/\W+/g, '-')}`;

  return (
    <Card>
      <CardHeader className="items-center">
        <StatusDot tone={STATE_TONE[state]} pulse={state === 'connecting'} label={stateLabel(status)} />
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-[15px] font-semibold leading-6 tracking-[-0.01em]">{name}</h3>
          <p className="flex flex-wrap items-center gap-x-2 text-[12px] text-muted">
            <span>{stateLabel(status)}</span>
            <span aria-hidden="true">·</span>
            <span>{tools.length} {tools.length === 1 ? 'tool' : 'tools'}</span>
          </p>
        </div>
        <Switch checked={enabled} onCheckedChange={onEnabled} aria-label={`Enable ${name}`} />
      </CardHeader>
      <CardBody className="flex flex-col gap-3 pt-3 md:pt-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge>{server.url !== undefined ? 'http' : 'stdio'}</Badge>
        </div>
        <p className="truncate rounded-sm bg-surface-2 px-2.5 py-1.5 font-mono text-[12px] text-muted" title={commandLine(server)}>{commandLine(server)}</p>
        {status?.error && <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-[12.5px] leading-snug text-danger [overflow-wrap:anywhere]">{status.error}</p>}
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="sm" aria-expanded={open} aria-controls={detailsId} onClick={() => setOpen(!open)} className="-ml-2 pointer-coarse:h-11">
            <ChevronDown size={15} aria-hidden="true" className={cn('transition-transform duration-150', open && 'rotate-180')} />
            Tools and log
          </Button>
          <CardActions className="ml-auto gap-1">
            <Tooltip label="Restart">
              <Button variant="ghost" size="icon-lg" className="md:size-9" aria-label={`Restart ${name}`} disabled={!enabled} onClick={onRestart}><RotateCw size={16} aria-hidden="true" /></Button>
            </Tooltip>
            <Tooltip label="Edit">
              <Button variant="ghost" size="icon-lg" className="md:size-9" aria-label={`Edit ${name}`} onClick={onEdit}><Pencil size={16} aria-hidden="true" /></Button>
            </Tooltip>
            <Tooltip label="Delete">
              <Button variant="danger" size="icon-lg" className="md:size-9" aria-label={`Delete ${name}`} onClick={onDelete}><Trash2 size={16} aria-hidden="true" /></Button>
            </Tooltip>
          </CardActions>
        </div>
        {open && (
          <div id={detailsId} className="flex flex-col gap-3 border-t border-line pt-3">
            {tools.length === 0 && <p className="text-[12.5px] text-subtle">No tools yet. The server must be connected.</p>}
            {tools.length > 0 && (
              <ul className="flex flex-col" aria-label={`Tools of ${name}`}>
                {tools.map((tool) => (
                  <li key={tool.name}>
                    <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-md px-2 py-1 hover:bg-surface-2 md:min-h-9">
                      <span className="min-w-0">
                        <span className="block truncate font-mono text-[12.5px] text-fg">{tool.name}</span>
                        {tool.description && <span className="block truncate text-[11.5px] text-subtle" title={tool.description}>{tool.description}</span>}
                      </span>
                      <Switch checked={tool.enabled} onCheckedChange={(on) => onToolEnabled(tool.name, on)} aria-label={`Use tool ${tool.name}`} />
                    </label>
                  </li>
                ))}
              </ul>
            )}
            <div>
              <p className="mb-1 label-caps text-subtle">Server log (stderr)</p>
              {(status?.stderrTail.length ?? 0) === 0
                ? <p className="text-[12.5px] text-subtle">The server wrote nothing.</p>
                : <pre className="scroll-soft max-h-48 overflow-auto rounded-sm bg-surface-2 p-2.5 font-mono text-[11.5px] leading-snug text-muted">{status?.stderrTail.join('\n')}</pre>}
            </div>
          </div>
        )}
      </CardBody>
    </Card>
  );
}
