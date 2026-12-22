import { Route, Rocket } from 'lucide-react';
import { Badge, Button, Card } from '../../ui/index.js';
import type { ModelRow } from './modelRows.js';
import { virtualInfo } from './modelRows.js';

interface Props {
  rows: ModelRow[];
  onDetails: (row: ModelRow) => void;
}

/** Virtual models are made by the server. They cannot be deleted, unloaded or tuned here. */
export function VirtualModels({ rows, onDetails }: Props) {
  return (
    <Card>
      <ul className="m-0 divide-y divide-line p-0">
        {rows.map((row) => {
          const info = virtualInfo(row.name);
          const Icon = row.name.startsWith('turbo/') ? Rocket : Route;
          return (
            <li key={row.name} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3.5 md:px-5">
              <span className="grid size-9 shrink-0 place-items-center rounded-md bg-surface-2 text-muted shadow-[inset_0_0_0_1px_var(--border)]">
                <Icon size={16} aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1 basis-48">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="break-all text-sm font-medium text-fg">{row.name}</p>
                  <Badge tone="accent">Virtual</Badge>
                </div>
                <p className="mt-0.5 text-[13px] leading-5 text-muted">{info.description}</p>
              </div>
              <Button variant="secondary" size="sm" className="pointer-coarse:h-11" onClick={() => onDetails(row)}>Details</Button>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
