import { Link2, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useLoad } from '../hooks.js';
import { formatDate } from '../lib/format.js';
import { Button, Card, CardBody, CardHeader, CardHeading, ConfirmDialog, EmptyState, Skeleton } from '../ui/index.js';
import { listShares, revokeShare, shareLink, type ShareSummary } from './shareApi.js';

/** The links that are open now. Revoke one and it stops working at once. */
export function SharedLinks() {
  const { data, error, reload } = useLoad(listShares);
  const [revoking, setRevoking] = useState<ShareSummary | null>(null);

  return (
    <Card>
      <CardHeader><CardHeading title="Shared chats" description="Read-only copies that anyone on your network can open with the link." /></CardHeader>
      <CardBody>
        {error && <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-[13px] text-danger">{error}</p>}
        {!data && !error && <Skeleton className="h-16 rounded-lg" />}
        {data?.length === 0 && <EmptyState icon={Link2} title="No shared chats" text="Open the menu of a chat and choose Share link." />}
        {data && data.length > 0 && (
          <ul className="divide-y divide-line">
            {data.map((share) => (
              <li key={share.id} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[14px] font-medium">{share.title}</p>
                  <p className="truncate text-[12px] text-subtle">
                    <a href={shareLink(share.id, window.location, null)} target="_blank" rel="noreferrer noopener" className="text-accent underline-offset-2 hover:underline">/s/{share.id.slice(0, 8)}…</a>
                    {' · '}{share.messageCount} messages · {formatDate(share.sharedAt)}
                  </p>
                </div>
                <Button variant="danger" size="sm" className="h-11 md:h-8" onClick={() => setRevoking(share)}><Trash2 size={14} aria-hidden="true" />Revoke</Button>
              </li>
            ))}
          </ul>
        )}
      </CardBody>
      <ConfirmDialog
        open={revoking !== null}
        onOpenChange={(next) => { if (!next) setRevoking(null); }}
        title="Revoke this link?"
        description="The link stops working at once. People who have it can no longer open the chat."
        confirmLabel="Revoke"
        destructive
        onConfirm={async () => {
          if (revoking) await revokeShare(revoking.id);
          reload();
        }}
      />
    </Card>
  );
}
