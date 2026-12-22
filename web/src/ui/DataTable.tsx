import { ArrowDown, ArrowUp, ChevronsUpDown, Ellipsis } from 'lucide-react';
import { useMemo, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Button } from './Button.js';
import { EmptyState } from './EmptyState.js';
import { Menu, MenuContent, MenuItem, MenuTrigger } from './Menu.js';
import { Skeleton } from './Progress.js';
import { Tooltip } from './Tooltip.js';
import { cn } from './cn.js';
import { sortRows, type SortDirection, type SortValue } from './sortRows.js';

export interface Column<T> {
  key: string;
  header: string;
  /** What the cell shows. Default: `String(row[key])`. */
  cell?: (row: T) => ReactNode;
  /** The value used for sorting. Setting it makes the column sortable. */
  sortValue?: (row: T) => SortValue;
  align?: 'left' | 'right';
  /** Extra classes for the table cell, for example a width. */
  className?: string;
  /** Hide this column in the stacked card layout. */
  hideOnMobile?: boolean;
}

export interface RowAction<T> {
  label: string;
  icon?: ReactNode;
  onSelect: (row: T) => void;
  danger?: boolean;
  disabled?: (row: T) => boolean;
}

interface DataTableProps<T> {
  rows: readonly T[];
  columns: Column<T>[];
  rowKey: (row: T) => string;
  /** Actions of one row. On desktop they are icon buttons; under 640 px they sit in a "⋯" menu. */
  actions?: RowAction<T>[];
  onRowClick?: (row: T) => void;
  defaultSort?: { key: string; direction: SortDirection };
  loading?: boolean;
  /** Shown when `rows` is empty. Pass an `EmptyState`. */
  empty?: ReactNode;
  /** Names the table for screen readers. */
  caption: string;
  className?: string;
}

const SKELETON_ROWS = 4;

function cellText<T>(column: Column<T>, row: T): ReactNode {
  if (column.cell) return column.cell(row);
  const value = (row as Record<string, unknown>)[column.key];
  return value === null || value === undefined ? '' : String(value);
}

function RowMenu<T>({ row, actions }: { row: T; actions: RowAction<T>[] }) {
  return (
    <Menu>
      <MenuTrigger asChild>
        <Button variant="ghost" size="icon-lg" aria-label="Row actions" className="md:size-9">
          <Ellipsis size={18} aria-hidden="true" />
        </Button>
      </MenuTrigger>
      <MenuContent align="end">
        {actions.map((action) => (
          <MenuItem key={action.label} danger={action.danger} disabled={action.disabled?.(row)} onSelect={() => action.onSelect(row)} className="pointer-coarse:min-h-11">
            {action.icon}
            {action.label}
          </MenuItem>
        ))}
      </MenuContent>
    </Menu>
  );
}

function RowButtons<T>({ row, actions }: { row: T; actions: RowAction<T>[] }) {
  return (
    <div className="flex items-center justify-end gap-1">
      {actions.map((action) =>
        action.icon ? (
          <Tooltip key={action.label} label={action.label}>
            <Button variant={action.danger ? 'danger' : 'ghost'} size="icon" aria-label={action.label} disabled={action.disabled?.(row)} onClick={(event) => { event.stopPropagation(); action.onSelect(row); }}>
              {action.icon}
            </Button>
          </Tooltip>
        ) : (
          <Button key={action.label} variant={action.danger ? 'danger' : 'ghost'} size="sm" disabled={action.disabled?.(row)} onClick={(event) => { event.stopPropagation(); action.onSelect(row); }}>
            {action.label}
          </Button>
        ),
      )}
    </div>
  );
}

/** A sortable table. Under 640 px every row becomes a card with label/value lines. */
export function DataTable<T>({ rows, columns, rowKey, actions, onRowClick, defaultSort, loading, empty, caption, className }: DataTableProps<T>) {
  const [sort, setSort] = useState<{ key: string; direction: SortDirection } | null>(defaultSort ?? null);

  const sorted = useMemo(() => {
    const column = sort && columns.find((item) => item.key === sort.key);
    if (!sort || !column?.sortValue) return rows;
    return sortRows(rows, column.sortValue, sort.direction);
  }, [rows, columns, sort]);

  const toggleSort = (key: string): void =>
    setSort((old) => (old?.key === key ? (old.direction === 'asc' ? { key, direction: 'desc' } : null) : { key, direction: 'asc' }));

  const rowProps = (row: T) =>
    onRowClick
      ? {
          tabIndex: 0,
          onClick: () => onRowClick(row),
          onKeyDown: (event: KeyboardEvent) => {
            if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) {
              event.preventDefault();
              onRowClick(row);
            }
          },
        }
      : {};
  const clickable = onRowClick ? 'cursor-pointer hover:bg-surface-2/60 focus-visible:bg-surface-2/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--ring)]' : '';

  if (!loading && rows.length === 0) {
    return <div className={cn('ux rounded-lg bg-surface shadow-[inset_0_0_0_1px_var(--border)]', className)}>{empty ?? <EmptyState title="Nothing here yet" />}</div>;
  }

  const mobileColumns = columns.filter((column) => !column.hideOnMobile);

  return (
    <div className={cn('ux min-w-0', className)} aria-busy={loading || undefined}>
      {/* Table: 640 px and wider. */}
      <div className="scroll-soft hidden overflow-x-auto rounded-lg bg-surface shadow-[inset_0_0_0_1px_var(--border)] sm:block">
        <table className="w-full border-collapse bg-transparent text-[13px]">
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr className="border-b border-line">
              {columns.map((column) => {
                const active = sort?.key === column.key ? sort.direction : null;
                const SortIcon = active === 'asc' ? ArrowUp : active === 'desc' ? ArrowDown : ChevronsUpDown;
                return (
                  <th
                    key={column.key}
                    scope="col"
                    aria-sort={active ? (active === 'asc' ? 'ascending' : 'descending') : column.sortValue ? 'none' : undefined}
                    className={cn('whitespace-nowrap label-caps border-0 bg-surface-2 px-4 py-2.5 text-muted', column.align === 'right' ? 'text-right' : 'text-left')}
                  >
                    {column.sortValue ? (
                      <button
                        type="button"
                        onClick={() => toggleSort(column.key)}
                        className={cn('ctl label-caps -mx-1.5 inline-flex items-center gap-1 rounded-xs px-1.5 py-0.5 transition-colors hover:text-fg', column.align === 'right' && 'flex-row-reverse', active && 'text-fg')}
                      >
                        {column.header}
                        <SortIcon size={13} aria-hidden="true" className={active ? 'text-accent' : 'text-subtle'} />
                      </button>
                    ) : (
                      column.header
                    )}
                  </th>
                );
              })}
              {actions && <th scope="col" className="w-0 border-0 bg-surface-2 px-4 py-2.5"><span className="sr-only">Actions</span></th>}
            </tr>
          </thead>
          <tbody>
            {loading
              ? Array.from({ length: SKELETON_ROWS }, (_, index) => (
                  <tr key={index} className="border-b border-line last:border-b-0">
                    {columns.map((column) => (
                      <td key={column.key} className="border-0 px-4 py-3.5"><Skeleton className="h-4 w-3/4" /></td>
                    ))}
                    {actions && <td className="border-0 px-4 py-3.5" />}
                  </tr>
                ))
              : sorted.map((row) => (
                  <tr key={rowKey(row)} className={cn('border-b border-line transition-colors last:border-b-0', clickable)} {...rowProps(row)}>
                    {columns.map((column) => (
                      <td key={column.key} className={cn('border-0 px-4 py-3 align-middle text-fg', column.align === 'right' && 'text-right tabular-nums', column.className)}>
                        {cellText(column, row)}
                      </td>
                    ))}
                    {actions && <td className="border-0 px-3 py-2 align-middle"><RowButtons row={row} actions={actions} /></td>}
                  </tr>
                ))}
          </tbody>
        </table>
      </div>

      {/* Stacked cards: under 640 px. */}
      <ul className="flex flex-col gap-2.5 sm:hidden" aria-label={caption}>
        {loading
          ? Array.from({ length: SKELETON_ROWS }, (_, index) => (
              <li key={index} className="rounded-lg bg-surface p-4 shadow-[inset_0_0_0_1px_var(--border)]">
                <Skeleton className="h-4 w-2/3" />
                <Skeleton className="mt-3 h-3.5 w-full" />
                <Skeleton className="mt-2 h-3.5 w-4/5" />
              </li>
            ))
          : sorted.map((row) => (
              <li key={rowKey(row)} className={cn('rounded-lg bg-surface p-4 shadow-[inset_0_0_0_1px_var(--border)]', clickable)} {...rowProps(row)}>
                <div className="flex items-start gap-2">
                  <div className="min-w-0 flex-1 text-sm font-medium text-fg">{mobileColumns[0] && cellText(mobileColumns[0], row)}</div>
                  {actions && <div className="-mr-2 -mt-2"><RowMenu row={row} actions={actions} /></div>}
                </div>
                <dl className="mt-2 flex flex-col gap-1.5">
                  {mobileColumns.slice(1).map((column) => (
                    <div key={column.key} className="flex items-baseline justify-between gap-4 text-[13px]">
                      <dt className="shrink-0 text-muted">{column.header}</dt>
                      <dd className="m-0 min-w-0 break-words text-right text-fg">{cellText(column, row)}</dd>
                    </div>
                  ))}
                </dl>
              </li>
            ))}
      </ul>
    </div>
  );
}
