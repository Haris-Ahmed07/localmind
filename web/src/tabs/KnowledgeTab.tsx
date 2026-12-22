import { useCallback, useState } from 'react';
import { useLoad } from '../hooks.js';
import { listCollections } from '../lib/harnessApi.js';
import { CollectionCards } from '../pages/knowledge/CollectionCards.js';
import { listDocs, uploadWithProgress } from '../pages/knowledge/api.js';
import { DocumentsTable } from '../pages/knowledge/DocumentsTable.js';
import { EmbeddingBanner } from '../pages/knowledge/EmbeddingBanner.js';
import { ReindexBar } from '../pages/knowledge/ReindexBar.js';
import { SearchPanel } from '../pages/knowledge/SearchPanel.js';
import { UploadPanel } from '../pages/knowledge/UploadPanel.js';
import { Card, CardBody, CardHeader, CardHeading, Section } from '../ui/index.js';

function CollectionDetail({ collection, onCollectionsChanged }: { collection: string; onCollectionsChanged: () => void }) {
  const load = useCallback((signal: AbortSignal) => listDocs(collection, signal), [collection]);
  const { data, error, loading, reload } = useLoad(load);
  const changed = useCallback((): void => {
    reload();
    onCollectionsChanged();
  }, [reload, onCollectionsChanged]);

  return (
    <div className="flex flex-col gap-8">
      <Section title={collection} description="Add files, see what is embedded, and check what the search finds.">
        <div className="flex flex-col gap-4">
          <Card>
            <CardBody className="flex flex-col gap-4">
              <UploadPanel title={`Drop files into ${collection}, or click to browse`} send={(file, onProgress) => uploadWithProgress(collection, file, onProgress)} onUploaded={changed} />
              <ReindexBar onFinished={changed} />
            </CardBody>
          </Card>
          {error && <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-[13px] text-danger">{error}</p>}
          <DocumentsTable collection={collection} docs={data} loading={loading} onChanged={changed} />
        </div>
      </Section>
      <Card>
        <CardHeader><CardHeading title="Test search" description="See which passages the model would get for a question." /></CardHeader>
        <CardBody><SearchPanel collection={collection} /></CardBody>
      </Card>
    </div>
  );
}

export function KnowledgeTab() {
  const { data, error, reload } = useLoad(useCallback((signal: AbortSignal) => listCollections(signal), []));
  const [selected, setSelected] = useState<string | null>(null);
  const active = data?.some((c) => c.name === selected) ? selected : null;

  return (
    <div className="ux flex flex-col gap-8">
      <EmbeddingBanner />
      {error && <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-[13px] text-danger">{error}</p>}
      <Section title="Collections" description="Pick a collection to manage its documents.">
        <CollectionCards collections={data} selected={active} onSelect={setSelected} onChanged={reload} />
      </Section>
      {active && <CollectionDetail key={active} collection={active} onCollectionsChanged={reload} />}
    </div>
  );
}
