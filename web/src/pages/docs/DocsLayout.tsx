import type { ReactNode } from 'react';
import { Toc, type TocItem } from './Toc.js';

/** Content on the left, a sticky table of contents on the right (desktop). */
export function DocsLayout({ toc, children }: { toc: readonly TocItem[]; children: ReactNode }) {
  return (
    <div className="ux flex items-start gap-10">
      <div className="flex min-w-0 flex-1 flex-col gap-10">{children}</div>
      <Toc items={toc} />
    </div>
  );
}
