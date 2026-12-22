import { Download, HardDriveDownload } from 'lucide-react';
import { useState } from 'react';
import { BACKUP_GROUPS, downloadBackup, formatSize, saveBackupOnServer, type BackupGroup } from '../../../../lib/backupApi.js';
import { errorText } from '../../../../lib/format.js';
import { Button, Card, CardBody, CardFooter, Section, useToast } from '../../../../ui/index.js';
import { GroupPicker } from './GroupPicker.js';

export function MakeBackup({ onSaved }: { onSaved: () => void }) {
  const { toast } = useToast();
  const [groups, setGroups] = useState<BackupGroup[]>(BACKUP_GROUPS.map((group) => group.id));
  const [busy, setBusy] = useState<'download' | 'save' | null>(null);

  const run = async (kind: 'download' | 'save'): Promise<void> => {
    setBusy(kind);
    try {
      if (kind === 'download') {
        await downloadBackup(groups);
        toast({ title: 'Backup downloaded', variant: 'success' });
      } else {
        const saved = await saveBackupOnServer(groups);
        toast({ title: 'Backup saved on the server', description: `${saved.name} (${formatSize(saved.size)})`, variant: 'success' });
        onSaved();
      }
    } catch (reason) {
      toast({ title: 'The backup failed', description: errorText(reason), variant: 'error' });
    } finally {
      setBusy(null);
    }
  };

  return (
    <Section title="Make a backup" description="A zip with your chats, settings, knowledge, memory and usage. It never holds model files or the API key.">
      <Card>
        <CardBody><GroupPicker selected={groups} onChange={setGroups} /></CardBody>
        <CardFooter>
          <Button variant="secondary" disabled={busy !== null || groups.length === 0} onClick={() => void run('save')}>
            <HardDriveDownload size={15} aria-hidden="true" />{busy === 'save' ? 'Saving…' : 'Save on server'}
          </Button>
          <Button variant="primary" disabled={busy !== null || groups.length === 0} onClick={() => void run('download')}>
            <Download size={15} aria-hidden="true" />{busy === 'download' ? 'Preparing…' : 'Download'}
          </Button>
        </CardFooter>
      </Card>
    </Section>
  );
}
