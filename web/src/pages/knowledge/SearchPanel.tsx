import { Search, SearchX } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { errorText } from '../../lib/format.js';
import { searchKnowledge, type SearchHit } from '../../lib/harnessApi.js';
import { Badge, Button, EmptyState, Input, Progress } from '../../ui/index.js';
import { scoreTone } from './logic.js';

const RESULTS = 5;

export function SearchPanel({ collection }: { collection: string }) {
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<SearchHit[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const search = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      setHits(await searchKnowledge(query.trim(), [collection], RESULTS));
    } catch (reason) {
      setHits(null);
      setError(errorText(reason));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <form className="flex flex-wrap items-center gap-2" onSubmit={(event) => void search(event)}>
        <Input aria-label="Search query" placeholder={`Ask a question about ${collection}`} value={query} onChange={(event) => setQuery(event.target.value)} className="min-w-0 flex-1 basis-56" />
        <Button type="submit" variant="primary" disabled={busy || query.trim() === ''}>
          <Search size={15} aria-hidden="true" />{busy ? 'Searching…' : 'Search'}
        </Button>
      </form>
      {busy && <Progress aria-label="Searching" />}
      {error && <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-[13px] text-danger">{error}</p>}
      {hits?.length === 0 && <EmptyState icon={SearchX} title="No matches" text="Try other words, or check that the files are embedded." className="py-8" />}
      {hits && hits.length > 0 && (
        <ol className="flex flex-col gap-3" aria-label="Search results">
          {hits.map((hit, index) => (
            <li key={`${hit.document}-${index}`} className="rounded-lg bg-surface-2 p-4 shadow-[inset_0_0_0_1px_var(--border)]">
              <div className="mb-2 flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate text-[13.5px] font-medium">{hit.document}</span>
                <Badge tone={scoreTone(hit.score)}>score {hit.score.toFixed(3)}</Badge>
              </div>
              <p className="line-clamp-6 whitespace-pre-wrap text-[13px] leading-relaxed text-muted">{hit.text}</p>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
