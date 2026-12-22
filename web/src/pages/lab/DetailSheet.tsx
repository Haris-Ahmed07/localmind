import { formatDate } from '../../lib/format.js';
import type { ModelRecord } from '../../lib/testStore.js';
import { Badge, KeyValue, Sheet } from '../../ui/index.js';

function Heading({ children }: { children: string }) {
  return <h3 className="mb-2 mt-6 text-[13px] font-semibold text-fg">{children}</h3>;
}

function Row({ title, ok, children }: { title: string; ok: boolean; children?: string }) {
  return (
    <li className="rounded-lg bg-surface-2 p-3 shadow-[inset_0_0_0_1px_var(--border)]">
      <div className="flex items-start justify-between gap-3">
        <p className="min-w-0 break-words text-[13px] text-fg">{title}</p>
        <Badge tone={ok ? 'success' : 'danger'}>{ok ? 'pass' : 'fail'}</Badge>
      </div>
      {children && <p className="mt-1.5 break-words text-xs leading-5 text-muted">{children}</p>}
    </li>
  );
}

export function DetailSheet({ record, onClose }: { record: ModelRecord | null; onClose: () => void }) {
  return (
    <Sheet open={record !== null} onOpenChange={(open) => !open && onClose()} title={record?.model ?? ''} description="Test details" size="lg">
      {record && (
        <div>
          <KeyValue
            items={[
              { label: 'Tested', value: formatDate(record.date) },
              ...(record.speed ? [{ label: 'Model load', value: record.speed.loadMs === null ? '-' : `${Math.round(record.speed.loadMs)} ms` }] : []),
              ...(record.iq ? [{ label: 'Intelligence', value: `${record.iq.score}%` }] : []),
              ...(record.code ? [{ label: 'Coding', value: `${record.code.score}%` }] : []),
            ]}
          />
          {record.iq && (
            <>
              <Heading>Intelligence questions</Heading>
              <ul className="flex flex-col gap-2">
                {record.iq.items.map((item) => (
                  <Row key={item.question} title={item.question} ok={item.passed}>
                    {`Expected ${item.expected}. Answer: ${item.given ?? '(no ANSWER line)'}`}
                  </Row>
                ))}
              </ul>
            </>
          )}
          {record.code && (
            <>
              <Heading>Coding tasks</Heading>
              <ul className="flex flex-col gap-2">
                {record.code.items.map((item) => (
                  <Row key={item.name} title={`${item.name} (${item.passed} / ${item.total} tests)`} ok={item.passed === item.total}>
                    {item.details.filter((d) => d !== 'ok').join('; ') || 'All tests passed.'}
                  </Row>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
    </Sheet>
  );
}
