import { useEffect, useRef, useState } from 'react';
import {
  BACKUP_GROUPS, describeGroup, formatSize, readManifestSummary, RESTORE_CONFIRM_WORD, restoreStored, restoreUpload, waitForRestart,
  type BackupGroup, type ManifestSummary, type RestoreMode, type RestoreResult, type StoredBackup,
} from '../../../../lib/backupApi.js';
import { errorText, formatDate } from '../../../../lib/format.js';
import { Button, Card, CardBody, CardFooter, CardHeader, CardHeading, ConfirmDialog, FileDrop, KeyValue, Progress, RadioGroup, Section, useToast } from '../../../../ui/index.js';
import { GroupPicker } from './GroupPicker.js';
import { MODE_OPTIONS, canRestore, groupSize, pickableGroups } from './view.js';

export type RestoreSource = { kind: 'file'; file: File; manifest: ManifestSummary } | { kind: 'stored'; backup: StoredBackup };

const SOURCE_NAME = (source: RestoreSource): string => (source.kind === 'file' ? source.file.name : source.backup.name);

function Preview({ source }: { source: RestoreSource }) {
  const items = source.kind === 'file'
    ? [
        { label: 'Made', value: formatDate(source.manifest.createdAt) },
        { label: 'Size', value: formatSize(source.file.size) },
        ...source.manifest.groups.map((group) => ({ label: BACKUP_GROUPS.find((item) => item.id === group)?.label ?? group, value: `${describeGroup(group, source.manifest.files)} (${formatSize(groupSize(group, source.manifest.files))})` })),
      ]
    : [
        { label: 'Saved', value: formatDate(source.backup.createdAt) },
        { label: 'Size', value: formatSize(source.backup.size) },
        { label: 'Groups', value: source.backup.groups?.join(', ') ?? 'Unknown' },
      ];
  return <KeyValue items={items} />;
}

function RestorePanel({ source, startedAt, onCancel }: { source: RestoreSource; startedAt: string; onCancel: () => void }) {
  const { toast } = useToast();
  const available = pickableGroups(BACKUP_GROUPS.map((group) => group.id), source.kind === 'file' ? source.manifest.groups : source.backup.groups);
  const [mode, setMode] = useState<RestoreMode>('merge');
  const [groups, setGroups] = useState<BackupGroup[]>(available);
  const [phase, setPhase] = useState<'idle' | 'sending' | 'restarting'>('idle');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const abort = useRef(new AbortController());
  useEffect(() => () => abort.current.abort(), []);

  /** Sends the restore. Throws when it fails, so the confirm dialog can show the error. */
  const send = async (): Promise<void> => {
    setPhase('sending');
    let result: RestoreResult;
    try {
      result = source.kind === 'file' ? await restoreUpload(source.file, mode, groups) : await restoreStored(source.backup.name, mode, groups);
    } catch (reason) {
      setPhase('idle');
      throw reason;
    }
    setNote(`Safety copy saved: ${result.preRestore}`);
    setPhase('restarting');
    waitForRestart(startedAt, abort.current.signal).then(
      () => window.location.reload(),
      (reason: unknown) => {
        setPhase('idle');
        toast({ title: 'The server did not come back', description: errorText(reason), variant: 'error' });
      },
    );
  };

  const start = (): void => {
    if (mode === 'replace') setConfirmOpen(true);
    else send().catch((reason: unknown) => toast({ title: 'The restore failed', description: errorText(reason), variant: 'error' }));
  };

  if (phase === 'restarting') {
    return (
      <Card role="status">
        <CardBody className="flex flex-col gap-3">
          <h3 className="text-sm font-semibold">Restarting…</h3>
          <p className="text-[13px] text-muted">The server applies the restore and starts again. This page reloads when it is back.</p>
          <Progress aria-label="Waiting for the server" />
          {note !== null && <p className="text-xs text-subtle">{note}</p>}
        </CardBody>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader><CardHeading title={`Restore ${SOURCE_NAME(source)}`} description="Check what is inside, then choose what to restore." /></CardHeader>
      <CardBody className="flex flex-col gap-6">
        <Preview source={source} />
        <div className="flex flex-col gap-2">
          <h4 className="text-[13px] font-medium">What to restore</h4>
          <GroupPicker selected={groups} onChange={setGroups} available={available} detail={source.kind === 'file' ? (group) => describeGroup(group, source.manifest.files) : undefined} />
        </div>
        <div className="flex flex-col gap-2">
          <h4 className="text-[13px] font-medium">How</h4>
          <RadioGroup aria-label="Restore mode" value={mode} onValueChange={(value) => setMode(value === 'replace' ? 'replace' : 'merge')} options={MODE_OPTIONS.map(({ value, label, description }) => ({ value, label, description }))} />
        </div>
        <p className="text-xs text-subtle">After the upload the server restarts. Chats in progress stop.</p>
      </CardBody>
      <CardFooter>
        <Button variant="ghost" onClick={onCancel} disabled={phase !== 'idle'}>Cancel</Button>
        <Button variant={mode === 'replace' ? 'danger' : 'primary'} disabled={!canRestore(groups, phase !== 'idle')} onClick={start}>
          {phase === 'sending' ? 'Working…' : `Restore (${mode})`}
        </Button>
      </CardFooter>
      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="Replace data on the server?"
        description="The chosen data is deleted and replaced by the backup. The server saves a safety copy first."
        confirmLabel="Replace and restart"
        destructive
        typeToConfirm={RESTORE_CONFIRM_WORD}
        onConfirm={send}
      />
    </Card>
  );
}

interface FlowProps {
  source: RestoreSource | null;
  onSource: (source: RestoreSource | null) => void;
  startedAt: string | null;
  maxMb: number;
}

export function RestoreFlow({ source, onSource, startedAt, maxMb }: FlowProps) {
  const [problem, setProblem] = useState<string | null>(null);
  const take = async (files: File[]): Promise<void> => {
    const file = files[0];
    if (!file) return;
    setProblem(null);
    if (file.size > maxMb * 1024 * 1024) {
      setProblem(`The file is bigger than the server limit (${maxMb} MB).`);
      return;
    }
    try {
      onSource({ kind: 'file', file, manifest: await readManifestSummary(file) });
    } catch (reason) {
      setProblem(errorText(reason));
    }
  };
  return (
    <Section title="Restore" description="Pick a backup file, or press Restore on a stored backup below.">
      {source !== null && startedAt !== null ? (
        <RestorePanel key={SOURCE_NAME(source)} source={source} startedAt={startedAt} onCancel={() => onSource(null)} />
      ) : (
        <div className="flex flex-col gap-2">
          <FileDrop accept=".zip,application/zip" onFiles={(files) => void take(files)} title="Drop a backup .zip here or click to browse" hint={`Up to ${maxMb} MB.`} aria-label="Choose a backup file" />
          {problem !== null && <p className="text-[13px] text-danger" role="alert">{problem}</p>}
        </div>
      )}
    </Section>
  );
}
