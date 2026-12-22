import { Check, Copy } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { cn } from './cn.js';

const COPIED_MS = 1400;

interface CodeBlockProps {
  code: string;
  /** Shown in the header, for example `json` or `bash`. */
  language?: string;
  className?: string;
}

/** Same look as the code blocks in Chat (`.md-code`), as a component. */
export function CodeBlock({ code, language, className }: CodeBlockProps) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<number>(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(code);
    } catch {
      return; // The clipboard can be blocked (no HTTPS). The text stays selectable.
    }
    setCopied(true);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setCopied(false), COPIED_MS);
  };

  return (
    <div className={cn('ux md-code !my-0', className)}>
      <div className="md-code-head">
        <span>{language ?? ''}</span>
        <button type="button" onClick={() => void copy()} aria-label={copied ? 'Copied' : 'Copy code'}>
          {copied ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
          <span aria-live="polite">{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
      <pre className="scroll-soft" tabIndex={0}>
        <code>{code}</code>
      </pre>
    </div>
  );
}
