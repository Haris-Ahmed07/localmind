import { AlertTriangle } from 'lucide-react';
import { useCallback, useState } from 'react';
import { useLoad } from '../../../../hooks.js';
import { loadBackups } from '../../../../lib/backupApi.js';
import { Button, EmptyState, Skeleton } from '../../../../ui/index.js';
import { MakeBackup } from './MakeBackup.js';
import { RestoreFlow, type RestoreSource } from './RestoreFlow.js';
import { AutoBackup, StoredBackups } from './StoredBackups.js';

export function BackupPage() {
  const loader = useCallback((signal: AbortSignal) => loadBackups(signal), []);
  const { data, error, loading, reload } = useLoad(loader);
  const [source, setSource] = useState<RestoreSource | null>(null);

  if (!data) {
    return (
      <div className="ux">
        {loading ? (
          <div className="flex flex-col gap-8" aria-busy="true" aria-label="Loading backups">
            {[0, 1, 2].map((key) => <Skeleton key={key} className="h-40 w-full rounded-lg" />)}
          </div>
        ) : (
          <EmptyState icon={AlertTriangle} title="Cannot load the backups" text={error ?? 'The server did not answer.'} action={<Button variant="primary" onClick={reload}>Try again</Button>} />
        )}
      </div>
    );
  }

  return (
    <div className="ux flex flex-col gap-8">
      <MakeBackup onSaved={reload} />
      <RestoreFlow source={source} onSource={setSource} startedAt={data.startedAt} maxMb={data.maxMb} />
      <StoredBackups
        backups={data.backups}
        onRestore={(backup) => { setSource({ kind: 'stored', backup }); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
        onChanged={reload}
      />
      <AutoBackup auto={data.auto} />
    </div>
  );
}
