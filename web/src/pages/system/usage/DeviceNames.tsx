import { useState } from 'react';
import { errorText } from '../../../lib/format.js';
import { saveDeviceName } from '../../../lib/usageApi.js';
import { Button, Card, CardBody, CardHeader, CardHeading, Input, useToast } from '../../../ui/index.js';

interface Props {
  devices: string[];
  names: Record<string, string>;
  onSaved: () => void;
}

export function DeviceNames({ devices, names, onSaved }: Props) {
  const { toast } = useToast();
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  if (devices.length === 0) return null;

  const save = async (ip: string): Promise<void> => {
    setBusy(ip);
    try {
      await saveDeviceName(ip, drafts[ip] ?? names[ip] ?? '');
      toast({ title: 'Device name saved', description: ip, variant: 'success' });
      onSaved();
    } catch (reason) {
      toast({ title: 'Could not save the name', description: errorText(reason), variant: 'error' });
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card>
      <CardHeader><CardHeading title="Device names" description="Give an IP address a name. The charts use it, also for old requests." /></CardHeader>
      <CardBody className="flex flex-col gap-3">
        {devices.map((ip) => (
          <form key={ip} className="grid grid-cols-[1fr_auto] items-center gap-2 sm:grid-cols-[10rem_1fr_auto] sm:gap-3" onSubmit={(e) => { e.preventDefault(); void save(ip); }}>
            <code className="col-span-2 text-[13px] text-muted sm:col-span-1">{ip}</code>
            <Input aria-label={`Name for ${ip}`} value={drafts[ip] ?? names[ip] ?? ''} maxLength={40} placeholder="Name" onChange={(e) => setDrafts({ ...drafts, [ip]: e.target.value })} />
            <Button type="submit" disabled={busy === ip}>Save</Button>
          </form>
        ))}
      </CardBody>
    </Card>
  );
}
