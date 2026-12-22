import { UploadCloud } from 'lucide-react';
import { useRef, useState, type DragEvent, type ReactNode } from 'react';
import { cn } from './cn.js';
import { filterByAccept } from './accept.js';

interface FileDropProps {
  onFiles: (files: File[]) => void;
  /** Same format as the `accept` attribute: `.pdf,.txt,image/*`. */
  accept?: string;
  multiple?: boolean;
  disabled?: boolean;
  title?: ReactNode;
  hint?: ReactNode;
  'aria-label'?: string;
  className?: string;
}

/** A drop zone that is also a button, so keyboard and touch users can open the file picker. */
export function FileDrop({ onFiles, accept, multiple, disabled, title = 'Drop files here or click to browse', hint, className, 'aria-label': ariaLabel }: FileDropProps) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [rejected, setRejected] = useState(0);

  const deliver = (list: FileList | null): void => {
    const all = Array.from(list ?? []);
    const allowed = filterByAccept(all, accept);
    setRejected(all.length - allowed.length);
    const files = multiple ? allowed : allowed.slice(0, 1);
    if (files.length > 0) onFiles(files);
  };
  const onDrop = (event: DragEvent): void => {
    event.preventDefault();
    setOver(false);
    if (!disabled) deliver(event.dataTransfer.files);
  };

  return (
    <div className={cn('ux min-w-0', className)}>
      <button
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        onClick={() => input.current?.click()}
        onDragOver={(event) => {
          event.preventDefault();
          if (!disabled) setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
        className={cn(
          'ctl flex w-full flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-line-strong bg-surface-2/40 px-4 py-8 text-center transition-colors duration-150 hover:border-fg-subtle hover:bg-surface-2 pointer-coarse:min-h-11 disabled:opacity-40',
          over && 'border-accent bg-accent-soft',
        )}
      >
        <UploadCloud size={22} strokeWidth={1.6} aria-hidden="true" className={cn('text-subtle', over && 'text-accent')} />
        <span className="text-sm font-medium text-fg">{title}</span>
        {hint && <span className="text-xs text-subtle">{hint}</span>}
      </button>
      <input ref={input} type="file" accept={accept} multiple={multiple} tabIndex={-1} aria-hidden="true" className="sr-only" onChange={(event) => { deliver(event.target.files); event.target.value = ''; }} />
      {rejected > 0 && (
        <p role="alert" className="mt-1.5 text-xs text-danger">
          {rejected === 1 ? '1 file was skipped because its type is not allowed.' : `${rejected} files were skipped because their type is not allowed.`}
        </p>
      )}
    </div>
  );
}
