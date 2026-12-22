import { FileText } from 'lucide-react';
import type { SourceRef } from '../lib/chatApi.js';
import { groupSources } from '../lib/citations.js';
import { Tooltip } from '../ui/Tooltip.js';

interface Props {
  sources: SourceRef[];
  onOpen: (source: SourceRef) => void;
}

/** The files that the answer used, as chips under the reply. A chip opens the file. */
export function SourceChips({ sources, onOpen }: Props) {
  return (
    <ul className="mt-3 flex flex-wrap gap-2" aria-label="Sources">
      {groupSources(sources).map((group) => (
        <li key={`${group.collection}/${group.docId}`} className="min-w-0 max-w-full">
          <Tooltip label={`${group.collection} · best match ${Math.round(group.best.score * 100)}%`}>
            <button
              type="button"
              onClick={() => onOpen(group.best)}
              aria-label={`Open ${group.name}, source ${group.numbers.join(', ')}`}
              className="ux inline-flex min-h-11 max-w-full items-center gap-2 rounded-sm bg-surface-2 px-3 text-[12.5px] text-muted shadow-[inset_0_0_0_1px_var(--border)] transition-colors hover:bg-surface-3 hover:text-fg md:min-h-8"
            >
              <FileText size={13} aria-hidden="true" className="shrink-0" />
              <span className="truncate">{group.name}</span>
              <span className="shrink-0 rounded-full bg-accent-soft px-1.5 text-[11px] font-semibold text-accent">{group.numbers.join(', ')}</span>
            </button>
          </Tooltip>
        </li>
      ))}
    </ul>
  );
}
