import { useCallback } from 'react';
import { useLoad } from '../hooks.js';
import { listDocs } from '../pages/knowledge/api.js';
import { DocumentsTable } from '../pages/knowledge/DocumentsTable.js';
import { UploadPanel } from '../pages/knowledge/UploadPanel.js';
import { uploadProjectFile, type Project } from '../lib/projectApi.js';
import { Card, CardBody, CardHeader, CardHeading } from '../ui/index.js';

interface Props {
  project: Project;
  /** Called when a file was added, so the page learns the new collection name. */
  onChanged: () => void;
}

/** Files of the project. The first file makes the knowledge collection. Chats in the project search it. */
export function ProjectFiles({ project, onChanged }: Props) {
  const { collection } = project;
  const load = useCallback((signal: AbortSignal) => (collection ? listDocs(collection, signal) : Promise.resolve([])), [collection]);
  const { data, error, loading, reload } = useLoad(load);
  const changed = (): void => {
    reload();
    onChanged();
  };

  return (
    <Card>
      <CardHeader><CardHeading title="Files" description="The model searches these files when you chat in this project. Turn on Knowledge in the chat if you changed it." /></CardHeader>
      <CardBody className="flex flex-col gap-4">
        <UploadPanel title="Drop files here, or click to browse" send={(file, onProgress) => uploadProjectFile(project.id, file, onProgress)} onUploaded={changed} />
        {error && <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-[13px] text-danger">{error}</p>}
        {collection && <DocumentsTable collection={collection} docs={data} loading={loading} onChanged={changed} />}
      </CardBody>
    </Card>
  );
}
