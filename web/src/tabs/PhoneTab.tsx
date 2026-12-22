import { useEffect, useState } from 'react';
import { phoneLinks, sortAddresses } from '../voice/phoneSetup.js';
import { QrCode } from '../voice/QrCode.js';
import { refreshVoiceStatus, useVoiceState } from '../voice/speaker.js';
import { Card, CardBody, CardDescription, CardHeader, CardHeading } from '../ui/Card.js';
import { Segmented } from '../ui/RadioGroup.js';

function LinkCard({ title, description, url }: { title: string; description: string; url: string }) {
  return (
    <Card>
      <CardHeader><CardHeading title={title} description={description} /></CardHeader>
      <CardBody className="flex flex-col items-start gap-3">
        <QrCode text={url} label={`QR code for ${url}`} />
        <a href={url} className="ux break-all text-[13px] text-accent underline-offset-2 hover:underline">{url}</a>
      </CardBody>
    </Card>
  );
}

const STEPS = [
  'Scan the first QR code with the phone camera. The phone downloads the file localmind-ca.crt.',
  'Open Settings on the phone.',
  'Open Security, then More security settings.',
  'Open Encryption and credentials.',
  'Tap Install a certificate. Then tap CA certificate.',
  'Tap Install anyway. Choose the file localmind-ca.crt.',
  'Scan the second QR code. Chrome opens the secure page with no warning.',
  'Open the Chat. Tap the mic button or Voice mode.',
];

/** Phone setup: one QR code for the CA certificate and one for the secure page. */
export function PhoneTab() {
  const { status, statusError } = useVoiceState();
  const [address, setAddress] = useState<string | null>(null);
  useEffect(() => void refreshVoiceStatus(), []);

  if (status === null) return <p className="text-sm text-subtle" role="status">{statusError ?? 'Loading...'}</p>;
  const addresses = sortAddresses(status.addresses, window.location.hostname);
  const chosen = address !== null && addresses.includes(address) ? address : addresses[0];
  if (chosen === undefined) return <p className="text-sm text-warn" role="status">This PC has no LAN address. Connect it to the Wi-Fi or the router.</p>;
  const links = phoneLinks(chosen, status.httpPort, status.httpsPort);

  return (
    <div className="space-y-6">
      <p className="max-w-prose text-[13.5px] leading-6 text-muted">
        A browser lets a page use the mic only on a secure page. This server makes its own certificate authority (CA). You install the CA on the phone once. After that, the phone trusts the secure page. The CA key stays on this PC.
      </p>
      {addresses.length > 1 && (
        <div className="space-y-1.5">
          <p className="text-[13px] font-medium text-fg">PC address</p>
          <Segmented value={chosen} onValueChange={setAddress} options={addresses.map((value) => ({ value, label: value }))} aria-label="PC address" />
          <CardDescription>Choose the address of the Wi-Fi network that the phone uses.</CardDescription>
        </div>
      )}
      {links.secure === null ? (
        <p className="rounded-md bg-surface-2 px-3 py-2 text-[13px] text-warn" role="status">HTTPS is off. Remove HTTPS_PORT=off from .env and restart the server.</p>
      ) : (
        <>
          <div className="grid gap-4 md:grid-cols-2">
            <LinkCard title="1. Install the CA" description="Scan it with the phone. Use plain HTTP, because the phone does not trust the CA yet." url={links.ca} />
            <LinkCard title="2. Open the secure page" description="Scan it after you install the CA." url={links.secure} />
          </div>
          <section aria-label="Steps on Android" className="space-y-2">
            <h2 className="text-base font-semibold tracking-[-0.01em] text-fg">Steps on Android</h2>
            <ol className="list-decimal space-y-1.5 pl-5 text-[13.5px] leading-6 text-muted">
              {STEPS.map((step) => <li key={step}>{step}</li>)}
            </ol>
            <p className="max-w-prose text-[13px] leading-5 text-subtle">
              Chrome on Android trusts a CA that you install this way. The menu names can differ a little on your phone. Run setup-firewall.bat on the PC once, so the phone can reach both ports. If the PC address changes, restart the server. It makes a new certificate for the new address. The CA stays the same.
            </p>
          </section>
        </>
      )}
    </div>
  );
}
