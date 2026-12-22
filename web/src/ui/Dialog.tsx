import * as Primitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Button } from './Button.js';
import { Input } from './Input.js';
import { cn } from './cn.js';

interface OverlayProps {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** An element that opens the overlay. It is rendered as the trigger itself (asChild). */
  trigger?: ReactNode;
  title: string;
  description?: ReactNode;
  children?: ReactNode;
  /** Buttons at the bottom. Put the main action last. */
  footer?: ReactNode;
  className?: string;
}

interface Layout {
  frame: string;
  animation: string;
}

function Overlay({ open, onOpenChange, trigger, title, description, children, footer, className, layout, role }: OverlayProps & { layout: Layout; role?: 'alertdialog' }) {
  return (
    <Primitive.Root open={open} onOpenChange={onOpenChange}>
      {trigger && <Primitive.Trigger asChild>{trigger}</Primitive.Trigger>}
      <Primitive.Portal>
        <Primitive.Overlay className="anim-fade fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px]" />
        <Primitive.Content
          role={role}
          // Focus a field in the body first. A focused Close button looks like an error. With no field, the panel itself gets focus.
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            const panel = event.currentTarget as HTMLElement;
            (panel.querySelector<HTMLElement>('[data-overlay-body] :is(input, textarea, [role=combobox])') ?? panel).focus();
          }}
          className={cn('ux fixed z-50 flex flex-col overflow-hidden bg-surface text-fg shadow-lg outline-none', layout.frame, layout.animation, className)}
        >
          <div className="flex items-start gap-3 border-b border-line px-4 py-3 md:px-5 md:py-4">
            <div className="min-w-0 flex-1">
              <Primitive.Title className="text-base font-semibold tracking-[-0.01em]">{title}</Primitive.Title>
              {description ? (
                <Primitive.Description className="mt-0.5 text-[13px] leading-5 text-muted">{description}</Primitive.Description>
              ) : (
                <Primitive.Description className="sr-only">{title}</Primitive.Description>
              )}
            </div>
            <Primitive.Close asChild>
              <Button variant="ghost" size="icon-lg" aria-label="Close" className="-mr-2 -mt-1 md:-mr-1.5 md:size-9">
                <X size={18} aria-hidden="true" />
              </Button>
            </Primitive.Close>
          </div>
          <div data-overlay-body className="scroll-soft min-h-0 flex-1 overflow-y-auto px-4 py-4 md:px-5">{children}</div>
          {footer && <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:px-5">{footer}</div>}
        </Primitive.Content>
      </Primitive.Portal>
    </Primitive.Root>
  );
}

const DIALOG_SIZE = { sm: 'sm:max-w-sm', md: 'sm:max-w-lg', lg: 'sm:max-w-2xl' } as const;

interface DialogProps extends OverlayProps {
  size?: keyof typeof DIALOG_SIZE;
  /** Full screen on phones. Default `true`. A short prompt can set `false`. */
  fullOnPhone?: boolean;
}

/** A centered modal. It is full screen on phones unless `fullOnPhone` is false. */
export function Dialog({ size = 'md', fullOnPhone = true, ...rest }: DialogProps) {
  const frame = cn(
    'inset-0 m-auto h-fit max-h-[min(85dvh,44rem)] w-[calc(100%-2rem)] rounded-xl border border-line-strong',
    DIALOG_SIZE[size],
    fullOnPhone && 'max-sm:h-dvh max-sm:max-h-none max-sm:w-full max-sm:rounded-none max-sm:border-0',
  );
  return <Overlay {...rest} layout={{ frame, animation: 'anim-dialog' }} />;
}

const SHEET_SIZE = { sm: 'sm:max-w-sm', md: 'sm:max-w-md', lg: 'sm:max-w-xl' } as const;

/** A panel that slides in from the right for details. Full screen on phones. */
export function Sheet({ size = 'md', ...rest }: OverlayProps & { size?: keyof typeof SHEET_SIZE }) {
  const frame = cn('inset-y-0 right-0 h-dvh w-full border-l border-line-strong', SHEET_SIZE[size], 'max-sm:border-l-0');
  return <Overlay {...rest} layout={{ frame, animation: 'anim-slide-right' }} />;
}

interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: ReactNode;
  confirmLabel?: string;
  /** Red confirm button. Use it for deletes. */
  destructive?: boolean;
  /** The user must type this text to enable the confirm button. */
  typeToConfirm?: string;
  onConfirm: () => void | Promise<void>;
}

/** Asks before a risky action. The dialog stays open and shows the error when `onConfirm` throws. */
export function ConfirmDialog({ open, onOpenChange, title, description, confirmLabel = 'Confirm', destructive, typeToConfirm, onConfirm }: ConfirmDialogProps) {
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const blocked = busy || (typeToConfirm !== undefined && typed !== typeToConfirm);

  const change = (next: boolean): void => {
    if (busy) return;
    if (!next) {
      setTyped('');
      setError(null);
    }
    onOpenChange(next);
  };
  const confirm = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      await onConfirm();
      setTyped('');
      onOpenChange(false);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Something went wrong.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Overlay
      open={open}
      onOpenChange={change}
      title={title}
      description={description}
      role="alertdialog"
      layout={{ frame: 'inset-0 m-auto h-fit w-[calc(100%-2rem)] max-w-md rounded-xl border border-line-strong', animation: 'anim-dialog' }}
      footer={
        <>
          <Button variant="secondary" onClick={() => change(false)} disabled={busy}>Cancel</Button>
          <Button variant={destructive ? 'danger' : 'primary'} className={destructive ? "bg-danger text-accent-fg hover:bg-danger hover:brightness-110" : undefined} onClick={() => void confirm()} disabled={blocked}>
            {busy ? 'Working…' : confirmLabel}
          </Button>
        </>
      }
    >
      {(typeToConfirm !== undefined || error) && (
        <div className="flex flex-col gap-3">
          {typeToConfirm !== undefined && (
            <label className="flex flex-col gap-1.5 text-[13px] text-muted">
              <span>Type <code className="rounded-xs bg-surface-3 px-1 py-0.5 font-mono text-xs text-fg">{typeToConfirm}</code> to confirm.</span>
              <Input value={typed} onChange={(event) => setTyped(event.target.value)} autoComplete="off" spellCheck={false} />
            </label>
          )}
          {error && <p role="alert" className="text-[13px] text-danger">{error}</p>}
        </div>
      )}
    </Overlay>
  );
}
