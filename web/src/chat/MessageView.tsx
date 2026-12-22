import { Check, Copy, Pencil, RefreshCw, Trash2 } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { AlternativesView } from '../compare/AlternativesView.js';
import { openSourceFile } from '../lib/agentApi.js';
import type { SourceRef, StoredMessage } from '../lib/chatApi.js';
import { errorText, formatNumber } from '../lib/format.js';
import { THINKING_RATE } from '../lib/smoothStream.js';
import type { WorkState } from '../lib/workingPhase.js';
import { cn } from '../ui/cn.js';
import { useToast } from '../ui/Toast.js';
import { Tooltip } from '../ui/Tooltip.js';
import { ReadAloudButton } from '../voice/ReadAloudButton.js';
import { Markdown } from './Markdown.js';
import { SourceChips } from './SourceChips.js';
import { ThinkingBlock, ToolChip } from './ThinkingBlock.js';
import { useSmoothText } from './useSmoothText.js';
import { WorkingIndicator } from './WorkingIndicator.js';

interface Props {
  message: StoredMessage;
  /** Live text while the reply streams. */
  streaming?: boolean;
  /** The stream has ended and the last characters are still being shown. */
  ended?: boolean;
  /** What the model does before the first text arrives. */
  working?: WorkState | null;
  thinkingSeconds?: number | null;
  isLastAssistant?: boolean;
  busy?: boolean;
  onRegenerate?: () => void;
  onEdit?: (text: string) => void;
  onDelete?: () => void;
}

const COPIED_MS = 1400;

export function Stats({ message }: { message: StoredMessage }) {
  const stats = message.stats;
  if (!stats) return null;
  const parts = [
    stats.tokensPerSecond === null ? null : `${formatNumber(stats.tokensPerSecond)} tok/s`,
    stats.evalCount === null ? null : `${stats.evalCount} tokens`,
    stats.totalMs === null ? null : `${formatNumber(stats.totalMs / 1000)} s`,
  ].filter((part): part is string => part !== null);
  return parts.length === 0 ? null : <span className="text-[12px] tabular-nums text-subtle">{parts.join(' · ')}</span>;
}

function ActionButton({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: ReactNode }) {
  return (
    <Tooltip label={label}>
      <button
        type="button"
        aria-label={label}
        disabled={disabled}
        onClick={onClick}
        className="ux grid size-11 place-items-center rounded-md text-subtle transition-colors hover:bg-surface-2 hover:text-fg disabled:opacity-40 md:size-8"
      >
        {children}
      </button>
    </Tooltip>
  );
}

export function MessageView({ message, streaming, ended, working, thinkingSeconds, isLastAssistant, busy, onRegenerate, onEdit, onDelete }: Props) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(message.content);
  const [copied, setCopied] = useState(false);
  const { toast } = useToast();
  const isUser = message.role === 'user';
  const openSource = (source: SourceRef): void => {
    openSourceFile(source).then(
      (blocked) => { if (blocked) toast({ title: 'The browser blocked the new tab', description: 'The file was downloaded instead.', variant: 'info' }); },
      (reason: unknown) => toast({ title: 'Cannot open the file', description: errorText(reason), variant: 'error' }),
    );
  };
  const mode = !streaming ? 'off' : ended ? 'ended' : 'live';
  const shownText = useSmoothText(message.content, mode);
  const shownThinking = useSmoothText(message.thinking ?? '', mode, THINKING_RATE);

  const copy = (): void => {
    void navigator.clipboard.writeText(message.content);
    setCopied(true);
    setTimeout(() => setCopied(false), COPIED_MS);
  };
  const saveEdit = (): void => {
    if (draft.trim()) onEdit?.(draft);
    setEditing(false);
  };

  const actions = !streaming && !editing && (
    <div className={cn('flex items-center gap-0.5 transition-opacity duration-150 group-focus-within:opacity-100 group-hover:opacity-100 md:opacity-0 [@media(hover:none)]:opacity-100', isUser && 'justify-end')}>
      <ActionButton label={copied ? 'Copied' : 'Copy'} onClick={copy}>
        {copied ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
      </ActionButton>
      {!isUser && <ReadAloudButton text={message.content} />}
      {isUser && (
        <ActionButton label="Edit and resend" disabled={busy} onClick={() => { setDraft(message.content); setEditing(true); }}>
          <Pencil size={15} aria-hidden="true" />
        </ActionButton>
      )}
      {isLastAssistant && (
        <ActionButton label="Regenerate" disabled={busy} onClick={() => onRegenerate?.()}>
          <RefreshCw size={15} aria-hidden="true" />
        </ActionButton>
      )}
      <ActionButton label="Delete message" disabled={busy} onClick={() => onDelete?.()}>
        <Trash2 size={15} aria-hidden="true" />
      </ActionButton>
    </div>
  );

  if (isUser) {
    return (
      <div className="group anim-rise flex flex-col items-end gap-1">
        {message.images && message.images.length > 0 && (
          <div className="flex max-w-[85%] flex-wrap justify-end gap-2">
            {message.images.map((src, index) => (
              <img key={index} src={src} alt="Attachment" className="max-h-40 rounded-lg border border-line object-cover" />
            ))}
          </div>
        )}
        {editing ? (
          <div className="w-full max-w-[85%] space-y-2 rounded-xl bg-surface-2 p-3 shadow-[inset_0_0_0_1px_var(--ring)]">
            <textarea
              autoFocus
              rows={4}
              value={draft}
              aria-label="Edit message"
              onChange={(event) => setDraft(event.target.value)}
              className="ux w-full resize-y bg-transparent text-base leading-relaxed outline-none md:text-[15px]"
            />
            <div className="flex justify-end gap-2">
              <button type="button" className="ux h-11 rounded-md px-3.5 text-[13px] text-muted hover:bg-surface-3 md:h-8" onClick={() => { setEditing(false); setDraft(message.content); }}>Cancel</button>
              <button type="button" className="ux h-11 rounded-md bg-accent px-3.5 text-[13px] font-medium text-accent-fg md:h-8" onClick={saveEdit}>Save and resend</button>
            </div>
          </div>
        ) : (
          message.content && (
            <div className="max-w-[85%] rounded-[20px] rounded-br-md bg-surface-2 px-4 py-2.5 shadow-[inset_0_0_0_1px_var(--border)]">
              <Markdown source={message.content} className="md-user" />
            </div>
          )
        )}
        {actions}
      </div>
    );
  }

  const thinkingActive = Boolean(streaming && !message.content);
  const showWork = Boolean(streaming && working && !message.content && (!message.thinking || working.phase === 'tool'));
  return (
    <div className="group anim-rise min-w-0">
      {message.thinking && <ThinkingBlock text={shownThinking} seconds={thinkingSeconds ?? message.thinkingSeconds ?? null} active={thinkingActive} />}
      {message.toolCalls?.map((call, index) => <ToolChip key={index} call={call} />)}
      {showWork && working && <WorkingIndicator work={working} />}
      {message.content && (
        <Markdown source={shownText} cursor={streaming} ending={ended} sources={message.sources} onOpenSource={openSource} />
      )}
      {message.sources && message.sources.length > 0 && (!streaming || ended) && <SourceChips sources={message.sources} onOpen={openSource} />}
      {message.alternatives && !streaming && <AlternativesView alternatives={message.alternatives} />}
      {!streaming && (
        <div className="mt-1.5 flex min-h-8 flex-wrap items-center gap-x-3">
          {actions}
          <Stats message={message} />
        </div>
      )}
    </div>
  );
}
