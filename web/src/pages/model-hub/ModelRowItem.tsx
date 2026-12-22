import { Ellipsis, Gauge, Info, PowerOff, SlidersHorizontal, Trash2 } from 'lucide-react';
import { formatBytes } from '../../lib/format.js';
import { Button, Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger, Progress, StatusDot } from '../../ui/index.js';
import { CapabilityBadges } from './CapabilityBadges.js';
import type { ModelRow } from './modelRows.js';

export type RowAction = 'details' | 'defaults' | 'optimize' | 'unload' | 'delete';

/** Shared by the header and the rows, so the columns line up. */
const ROW_GRID = 'md:grid md:grid-cols-[minmax(0,2fr)_5rem_5rem_6rem_minmax(8rem,1.2fr)_2.25rem] md:items-center md:gap-4';

function Memory({ row }: { row: ModelRow }) {
  if (!row.loaded || !row.share) {
    return <span className="inline-flex items-center gap-2 text-subtle"><StatusDot label="Not loaded" />Not loaded</span>;
  }
  return (
    <span className="flex min-w-0 flex-1 flex-col gap-1 md:flex-none">
      <span className="inline-flex items-center gap-2 text-fg">
        <StatusDot tone="success" pulse label="Loaded" />
        <span className="tabular-nums">{row.share.percent}% GPU</span>
        <span className="text-subtle">{formatBytes(row.loaded.size_vram)}</span>
      </span>
      <Progress value={row.share.percent} aria-label={`GPU share of ${row.name}`} className="h-1" />
    </span>
  );
}

interface Props {
  row: ModelRow;
  onAction: (action: RowAction, row: ModelRow) => void;
}

const dash = (value: string | null): string => value ?? '-';

export function ModelRowItem({ row, onAction }: Props) {
  return (
    <li className={`flex flex-col gap-3 px-4 py-3.5 transition-colors hover:bg-surface-2/50 md:px-5 ${ROW_GRID}`}>
      <div className="flex min-w-0 items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="break-all text-sm font-medium text-fg md:truncate">{row.name}</p>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5 empty:hidden">
            <CapabilityBadges caps={row.caps} moe={row.moe} />
          </div>
        </div>
        <div className="-mr-2 -mt-1.5 md:hidden"><RowMenu row={row} onAction={onAction} /></div>
      </div>
      <dl className="m-0 grid grid-cols-3 gap-3 text-[13px] md:contents">
        <Cell label="Size" value={formatBytes(row.size)} />
        <Cell label="Params" value={dash(row.params)} />
        <Cell label="Quant" value={dash(row.quant)} />
      </dl>
      <div className="flex min-w-0 items-center gap-3 text-[13px]">
        <span className="shrink-0 text-xs text-muted md:hidden">Memory</span>
        <Memory row={row} />
      </div>
      <div className="hidden md:block"><RowMenu row={row} onAction={onAction} /></div>
    </li>
  );
}

function Cell({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted md:hidden">{label}</dt>
      <dd className="m-0 truncate tabular-nums text-fg">{value}</dd>
    </div>
  );
}

function RowMenu({ row, onAction }: Props) {
  return (
    <Menu>
      <MenuTrigger asChild>
        <Button variant="ghost" size="icon-lg" aria-label={`Actions for ${row.name}`} className="md:size-9">
          <Ellipsis size={18} aria-hidden="true" />
        </Button>
      </MenuTrigger>
      <MenuContent align="end">
        <MenuItem onSelect={() => onAction('details', row)} className="pointer-coarse:min-h-11"><Info size={15} aria-hidden="true" />Details</MenuItem>
        <MenuItem onSelect={() => onAction('defaults', row)} className="pointer-coarse:min-h-11"><SlidersHorizontal size={15} aria-hidden="true" />Defaults</MenuItem>
        <MenuItem onSelect={() => onAction('optimize', row)} className="pointer-coarse:min-h-11"><Gauge size={15} aria-hidden="true" />Optimize</MenuItem>
        <MenuItem disabled={!row.loaded} onSelect={() => onAction('unload', row)} className="pointer-coarse:min-h-11 data-[disabled]:opacity-40"><PowerOff size={15} aria-hidden="true" />Unload</MenuItem>
        <MenuSeparator />
        <MenuItem danger onSelect={() => onAction('delete', row)} className="pointer-coarse:min-h-11"><Trash2 size={15} aria-hidden="true" />Delete</MenuItem>
      </MenuContent>
    </Menu>
  );
}

export function ModelListHeader() {
  return (
    <div aria-hidden="true" className={`hidden border-b border-line bg-surface-2 px-5 py-2.5 label-caps text-muted ${ROW_GRID}`}>
      <span>Model</span><span>Size</span><span>Params</span><span>Quant</span><span>Memory</span><span />
    </div>
  );
}
