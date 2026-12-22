import { Check, Copy } from 'lucide-react';
import { useState } from 'react';
import { errorText } from '../lib/format.js';
import { Button } from '../ui/Button.js';
import { Dialog } from '../ui/Dialog.js';
import { Input } from '../ui/Input.js';
import { createShare, loadServerInfo, shareLink } from './shareApi.js';

interface Props {
  chatId: string;
  title: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Makes a read-only snapshot link for one chat. The link works for everyone on the network, without the API key. */
export function ShareDialog({ chatId, title, open, onOpenChange }: Props) {
  const [link, setLink] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const change = (next: boolean): void => {
    onOpenChange(next);
    if (!next) {
      setLink(null);
      setError(null);
      setCopied(false);
    }
  };

  const create = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      const share = await createShare(chatId);
      // The LAN address is only a nicety. The page address works without it.
      const info = await loadServerInfo().catch(() => null);
      setLink(shareLink(share.id, window.location, info));
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setBusy(false);
    }
  };

  const copy = async (): Promise<void> => {
    if (!link) return;
    await navigator.clipboard.writeText(link);
    setCopied(true);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={change}
      size="sm"
      fullOnPhone={false}
      title="Share a link"
      description={`A read-only copy of "${title}".`}
      footer={link ? <Button variant="primary" onClick={() => change(false)}>Done</Button> : (
        <>
          <Button variant="ghost" onClick={() => change(false)}>Cancel</Button>
          <Button variant="primary" disabled={busy} onClick={() => void create()}>Create link</Button>
        </>
      )}
    >
      <div className="flex flex-col gap-3 text-[13px] leading-5 text-muted">
        {link ? (
          <>
            <div className="flex items-center gap-2">
              <Input readOnly value={link} aria-label="Share link" onFocus={(event) => event.currentTarget.select()} />
              <Button size="icon-lg" className="md:size-10" aria-label={copied ? 'Copied' : 'Copy link'} onClick={() => void copy()}>
                {copied ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
              </Button>
            </div>
            <p>Anyone on your network can open this link. They see this chat only. Later messages do not show up. Revoke the link on the Prompts page.</p>
          </>
        ) : (
          <p>Anyone on your network can open the link without the API key. The copy has the text of the messages. It has no files, images or system prompt.</p>
        )}
        {error && <p className="rounded-md bg-danger-soft px-3 py-2 text-danger" role="alert">{error}</p>}
      </div>
    </Dialog>
  );
}
