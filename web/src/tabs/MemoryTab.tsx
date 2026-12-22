import { useLoad } from '../hooks.js';
import { loadMemory } from '../lib/harnessApi.js';
import { InstructionsCard } from '../pages/knowledge/InstructionsCard.js';
import { MemoryList } from '../pages/knowledge/MemoryList.js';
import { Skeleton } from '../ui/index.js';

export function MemoryTab() {
  const { data, error, reload } = useLoad(loadMemory);
  return (
    <div className="ux flex flex-col gap-8">
      {error && <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-[13px] text-danger">{error}</p>}
      {!data && !error && (
        <div className="flex flex-col gap-4" role="status" aria-label="Loading memory">
          <Skeleton className="h-64 rounded-lg" />
          <Skeleton className="h-48 rounded-lg" />
        </div>
      )}
      {data && <InstructionsCard key={data.instructions} initial={data.instructions} />}
      {data && <MemoryList memories={data.memories} onChanged={reload} />}
    </div>
  );
}
