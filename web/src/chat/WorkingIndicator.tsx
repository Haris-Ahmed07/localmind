import type { WorkState } from '../lib/workingPhase.js';
import { workLabel } from '../lib/workingPhase.js';

/** The placeholder between Send and the first answer text. It keeps the height of one text line, so nothing jumps when text arrives. */
export function WorkingIndicator({ work }: { work: WorkState }) {
  return (
    <div className="anim-fade flex h-7 items-center gap-2.5 text-[13.5px] text-muted" role="status">
      <span className="flex items-center gap-1" aria-hidden="true">
        <span className="work-dot" />
        <span className="work-dot" />
        <span className="work-dot" />
      </span>
      <span>{workLabel(work)}</span>
    </div>
  );
}
