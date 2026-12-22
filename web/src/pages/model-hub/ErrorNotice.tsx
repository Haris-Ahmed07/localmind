import { CircleAlert } from 'lucide-react';
import { Button } from '../../ui/index.js';

interface Props {
  message: string | null;
  onRetry?: () => void;
}

/** An inline error. It renders nothing when there is no message. */
export function ErrorNotice({ message, onRetry }: Props) {
  if (!message) return null;
  return (
    <div role="alert" className="ux flex items-start gap-3 rounded-lg bg-danger-soft p-3 text-[13px] leading-5 text-danger shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--danger)_30%,transparent)]">
      <CircleAlert size={16} className="mt-0.5" aria-hidden="true" />
      <p className="min-w-0 flex-1 break-words">{message}</p>
      {onRetry && <Button size="sm" variant="secondary" className="-my-1" onClick={onRetry}>Retry</Button>}
    </div>
  );
}
