import { useEffect, useRef, useState } from 'react';
import { formatTokens, niceMax, type StackedData } from '../../../lib/usageApi.js';
import { cn } from '../../../ui/index.js';

const HEIGHT = 240;
const MARGIN = { left: 44, right: 8, top: 8, bottom: 26 };
const TICKS = 4;
const BAR_SHARE = 0.72;
const FALLBACK_WIDTH = 640;
const AXIS_FONT = 'text-[11px] fill-subtle';

/** The series color of a slot. The colors are CSS variables, so they follow the theme. */
const seriesColor = (index: number): string => `var(--series-${(index % 8) + 1})`;

/** The width of an element. The chart draws at its real width, so its text stays readable on a phone. */
function useWidth(): [React.RefObject<HTMLDivElement | null>, number] {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(FALLBACK_WIDTH);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => entry && setWidth(Math.max(240, Math.round(entry.contentRect.width))));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, width];
}

export function Legend({ names }: { names: string[] }) {
  if (names.length < 2) return null;
  return (
    <ul className="m-0 flex list-none flex-wrap gap-x-4 gap-y-1.5 p-0 text-xs text-muted">
      {names.map((name, index) => (
        <li key={name} className="flex min-w-0 items-center gap-1.5">
          <span aria-hidden="true" className="size-2.5 shrink-0 rounded-[3px]" style={{ background: seriesColor(index) }} />
          <span className="truncate">{name}</span>
        </li>
      ))}
    </ul>
  );
}

/** Tokens per day. Each bar is split by model. Tap or hover a bar to read its numbers. */
export function StackedDayChart({ data }: { data: StackedData }) {
  const [box, width] = useWidth();
  const [selected, setSelected] = useState<number | null>(null);
  const top = niceMax(data.maxTotal);
  const innerW = width - MARGIN.left - MARGIN.right;
  const innerH = HEIGHT - MARGIN.top - MARGIN.bottom;
  const slot = innerW / Math.max(1, data.days.length);
  const barW = Math.max(2, slot * BAR_SHARE);
  const y = (value: number): number => MARGIN.top + innerH - (value / top) * innerH;
  const labelEvery = Math.max(1, Math.ceil(data.days.length / Math.max(2, Math.floor(innerW / 64))));
  const picked = selected === null ? null : data.days[selected];

  return (
    <div ref={box} className="min-w-0">
      <svg width={width} height={HEIGHT} role="img" aria-label="Tokens per day, stacked by model" onPointerLeave={() => setSelected(null)} className="block max-w-full">
        {Array.from({ length: TICKS + 1 }, (_, tick) => {
          const value = (top / TICKS) * tick;
          return (
            <g key={tick}>
              <line className="stroke-line" x1={MARGIN.left} x2={width - MARGIN.right} y1={y(value)} y2={y(value)} />
              <text className={AXIS_FONT} x={MARGIN.left - 8} y={y(value) + 4} textAnchor="end">{formatTokens(value)}</text>
            </g>
          );
        })}
        {data.days.map((day, index) => {
          const x = MARGIN.left + index * slot + (slot - barW) / 2;
          let base = 0;
          return (
            <g key={day.day}>
              {selected === index && <rect x={MARGIN.left + index * slot} y={MARGIN.top} width={slot} height={innerH} className="fill-surface-2" />}
              {day.parts.map((part, seriesIndex) => {
                if (part <= 0) return null;
                const rect = <rect key={seriesIndex} x={x} y={y(base + part)} width={barW} height={Math.max(1, y(base) - y(base + part))} rx={1.5} fill={seriesColor(seriesIndex)} />;
                base += part;
                return rect;
              })}
              {index % labelEvery === 0 && <text className={AXIS_FONT} x={x + barW / 2} y={HEIGHT - 8} textAnchor="middle">{day.day.slice(5)}</text>}
              <rect x={MARGIN.left + index * slot} y={MARGIN.top} width={slot} height={innerH} fill="transparent" onPointerEnter={() => setSelected(index)} onClick={() => setSelected(index)} />
            </g>
          );
        })}
      </svg>
      <p className="mt-2 min-h-10 text-[13px] leading-5 text-muted" aria-live="polite">
        {picked ? (
          <>
            <strong className="font-medium text-fg">{picked.day}</strong>: {formatTokens(picked.total)} tokens
            {picked.parts.map((part, index) => (part > 0 ? <span key={data.series[index]}> · {data.series[index]} {formatTokens(part)}</span> : null))}
          </>
        ) : 'Tap or hover a bar for its numbers.'}
      </p>
      <table className="sr-only">
        <caption>Tokens per day</caption>
        <thead><tr><th scope="col">Day</th><th scope="col">Tokens</th></tr></thead>
        <tbody>{data.days.map((day) => <tr key={day.day}><td>{day.day}</td><td>{day.total}</td></tr>)}</tbody>
      </table>
    </div>
  );
}

export interface BarItem {
  label: string;
  value: number;
  text: string;
}

/** One color, one bar per row, the value written at the end of the bar. */
export function BarList({ items, title, className }: { items: BarItem[]; title: string; className?: string }) {
  const max = Math.max(0, ...items.map((item) => item.value));
  if (items.length === 0) return <p className="text-[13px] text-subtle">No data in this range.</p>;
  return (
    <ul className={cn('m-0 flex list-none flex-col gap-3 p-0', className)} aria-label={title}>
      {items.map((item) => (
        <li key={item.label} className="grid grid-cols-[minmax(0,9rem)_1fr_auto] items-center gap-3 text-[13px] sm:grid-cols-[minmax(0,12rem)_1fr_auto]">
          <span className="truncate text-fg" title={item.label}>{item.label}</span>
          <span className="h-2 overflow-hidden rounded-full bg-surface-3">
            <span className="block h-full rounded-full bg-[var(--series-1)]" style={{ width: `${max > 0 ? Math.max(1, (item.value / max) * 100) : 0}%` }} />
          </span>
          <span className="min-w-10 text-right tabular-nums text-muted">{item.text}</span>
        </li>
      ))}
    </ul>
  );
}
