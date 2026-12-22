import { AlertTriangle, ArrowUp, Check, FileText, LoaderCircle, Square, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type ClipboardEvent, type DragEvent } from 'react';
import { CompareButton } from '../compare/CompareButton.js';
import { canCompare, MIN_COMPARE_MODELS } from '../compare/compareState.js';
import type { ToolOption } from '../lib/agentApi.js';
import { validateFile } from '../lib/attachments.js';
import { estimateTokens, nearLimit } from '../lib/context.js';
import { describeUpload, hasUnembedded, isUploading, uploadErrorMessage, type UploadResult, type UploadState } from '../lib/uploadStatus.js';
import type { ThinkingMode } from '../lib/thinkingMode.js';
import { SlashMenu, SLASH_LIST_ID, slashOptionId } from '../prompts/SlashMenu.js';
import { useSlashMenu } from '../prompts/useSlashMenu.js';
import { cn } from '../ui/cn.js';
import { Tooltip } from '../ui/Tooltip.js';
import { ComposerMenu } from './ComposerMenu.js';
import { ContextRing } from './ContextRing.js';
import { ModelPicker } from './ModelPicker.js';
import { ThinkingToggle } from './ThinkingToggle.js';
import { ToolsPopover } from './ToolsPopover.js';
import { speaker } from '../voice/speaker.js';
import { VoiceControls } from '../voice/VoiceControls.js';
import { saveToolsChoice, type ToolsChoice } from './toolsChoice.js';
import type { ModelEntry } from './useModels.js';

interface Props {
  models: ModelEntry[];
  model: string;
  onModel: (name: string) => void;
  /** The models of a compare turn. With two or three, the next message goes to all of them. */
  compareModels: string[];
  onCompareModels: (models: string[]) => void;
  thinkingMode: ThinkingMode;
  think: boolean;
  onThink: (value: boolean) => void;
  toolsChoice: ToolsChoice;
  onToolsChoice: (choice: ToolsChoice) => void;
  toolsSupported: boolean;
  toolOptions: ToolOption[];
  knowledgeOn: boolean;
  memoryOn: boolean;
  /** Changes when another chat opens. The attached files belong to one chat, so they are dropped. */
  epoch: number;
  onUpload: (file: File) => Promise<UploadResult>;
  disabled: boolean;
  streaming: boolean;
  visionSupported: boolean;
  /** Tokens already used by the chat history. */
  contextUsed: number;
  numCtx: number;
  compactions: number;
  compacting: boolean;
  onCompact: () => void;
  onSend: (text: string, images: string[]) => void;
  onStop: () => void;
  focusToken: number;
  /** The empty state shows a larger composer. */
  large: boolean;
}

/** A document that goes into the knowledge of this chat. */
interface DocumentChip {
  id: number;
  name: string;
  state: UploadState;
}

interface ImageFile {
  id: number;
  name: string;
  dataUrl: string;
}

const MAX_HEIGHT_PX = 240;

const readDataUrl = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error(`Cannot read ${file.name}`));
    reader.readAsDataURL(file);
  });

const TONE_CLASS = { busy: 'text-muted', ok: 'text-ok', warn: 'text-warn', error: 'text-danger' } as const;

export function Composer(props: Props) {
  const { models, model, onModel, compareModels, onCompareModels, thinkingMode, think, onThink, toolsChoice, onToolsChoice, toolsSupported, toolOptions, knowledgeOn, memoryOn, epoch, onUpload, disabled, streaming, visionSupported, contextUsed, numCtx, compactions, compacting, onCompact, onSend, onStop, focusToken, large } = props;
  const [text, setText] = useState('');
  const [documents, setDocuments] = useState<DocumentChip[]>([]);
  const chipId = useRef(0);
  const [images, setImages] = useState<ImageFile[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const plusButton = useRef<HTMLButtonElement>(null);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [compareOpen, setCompareOpen] = useState(false);
  const [caret, setCaret] = useState(0);
  // Where the cursor goes after a prompt was inserted. It is set once the new text is in the box.
  const nextCaret = useRef<number | null>(null);

  useEffect(() => box.current?.focus(), [focusToken]);
  useEffect(() => {
    setDocuments([]);
    setImages([]);
  }, [epoch]);

  useEffect(() => {
    const element = box.current;
    if (!element) return;
    element.style.height = 'auto';
    element.style.height = `${Math.min(element.scrollHeight, MAX_HEIGHT_PX)}px`;
  }, [text, large]);

  useLayoutEffect(() => {
    const element = box.current;
    if (nextCaret.current === null || !element) return;
    element.focus();
    element.setSelectionRange(nextCaret.current, nextCaret.current);
    setCaret(nextCaret.current);
    nextCaret.current = null;
  }, [text]);

  const slash = useSlashMenu({
    text,
    caret,
    onInsert: (inserted) => {
      nextCaret.current = inserted.caret;
      setText(inserted.text);
    },
    onBuiltIn: () => {
      setText('');
      if (!streaming && !disabled) onCompact();
    },
  });

  const uploading = isUploading(documents.map((d) => d.state));
  const used = contextUsed + estimateTokens(text);
  const canSend = !disabled && !streaming && !uploading && (text.trim() !== '' || images.length > 0);

  const setChipState = (id: number, state: UploadState): void => setDocuments((old) => old.map((d) => (d.id === id ? { ...d, state } : d)));

  const uploadDocument = (file: File): void => {
    const id = ++chipId.current;
    setDocuments((old) => [...old, { id, name: file.name, state: { status: 'uploading' } }]);
    onUpload(file).then(
      (result) => setChipState(id, { status: 'done', result }),
      (reason: unknown) => setChipState(id, { status: 'error', message: uploadErrorMessage(reason) }),
    );
  };

  const addFiles = async (list: FileList | File[]): Promise<void> => {
    const problems: string[] = [];
    for (const file of Array.from(list)) {
      const check = validateFile({ name: file.name, size: file.size, type: file.type }, visionSupported);
      if (!check.ok) {
        problems.push(check.reason);
        continue;
      }
      if (check.kind === 'document') {
        if (streaming) problems.push(`${file.name}: wait for the reply to end, then attach the file.`);
        else uploadDocument(file);
        continue;
      }
      try {
        const dataUrl = await readDataUrl(file);
        setImages((old) => [...old, { id: ++chipId.current, name: file.name, dataUrl }]);
      } catch (reason) {
        problems.push(reason instanceof Error ? reason.message : String(reason));
      }
    }
    setProblem(problems.length > 0 ? problems.join(' ') : null);
  };

  const sendNow = (message: string): void => {
    speaker.stop();
    onSend(message, images.map((image) => image.dataUrl));
    setText('');
    setDocuments([]);
    setImages([]);
    setProblem(null);
  };

  const submit = (): void => {
    if (canSend) sendNow(text);
  };

  // The voice text joins what is already typed. With auto-send it goes out at once.
  const onTranscript = (spoken: string, autoSend: boolean): void => {
    const joined = [text.trim(), spoken].filter((part) => part !== '').join(' ');
    if (autoSend && !disabled && !streaming && !uploading) sendNow(joined);
    else setText(joined);
  };

  const onDrop = (event: DragEvent): void => {
    event.preventDefault();
    setDragging(false);
    void addFiles(event.dataTransfer.files);
  };

  const onPaste = (event: ClipboardEvent): void => {
    const pasted = Array.from(event.clipboardData.files);
    if (pasted.length > 0) {
      event.preventDefault();
      void addFiles(pasted);
    }
  };

  const showWarning = nearLimit(used, numCtx);

  return (
    <div className="ux w-full" onDragOver={(event) => { event.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)} onDrop={onDrop}>
      {showWarning && (
        <p className="mb-2 rounded-md bg-surface-2 px-3 py-2 text-[12.5px] leading-snug text-warn shadow-[inset_0_0_0_1px_var(--border)]" role="status">
          Context is almost full (about {used.toLocaleString()} of {numCtx.toLocaleString()} tokens). The server summarizes older messages when needed. Type /compact to do it now.
        </p>
      )}
      {hasUnembedded(documents.map((d) => d.state)) && (
        <p className="mb-2 rounded-md bg-surface-2 px-3 py-2 text-[12.5px] leading-snug text-warn shadow-[inset_0_0_0_1px_var(--border)]" role="status">
          Saved. The file will be searchable after you pull an embedding model.
        </p>
      )}
      {problem && <p className="mb-2 rounded-md bg-danger-soft px-3 py-2 text-[12.5px] text-danger" role="alert">{problem}</p>}
      <div
        className={cn(
          'relative rounded-xl bg-surface shadow-composer transition-shadow duration-200 focus-within:shadow-[0_0_0_1px_var(--accent),0_0_0_4px_var(--accent-soft)]',
          dragging && 'shadow-[0_0_0_1px_var(--accent)]',
        )}
      >
        <SlashMenu menu={slash} />
        {dragging && (
          <div className="pointer-events-none absolute inset-0 z-10 grid place-items-center rounded-xl bg-surface/90 text-sm text-accent backdrop-blur-sm">Drop files to attach</div>
        )}
        {(documents.length > 0 || images.length > 0) && (
          <div className="flex flex-wrap gap-2 px-4 pt-3.5">
            {images.map((image) => (
              <span key={image.id} className="group relative">
                <img src={image.dataUrl} alt={image.name} className="size-14 rounded-md border border-line object-cover" />
                <button type="button" aria-label={`Remove ${image.name}`} onClick={() => setImages((old) => old.filter((i) => i !== image))} className="ux absolute -right-1.5 -top-1.5 grid size-6 place-items-center rounded-full bg-fg text-bg">
                  <X size={12} aria-hidden="true" />
                </button>
              </span>
            ))}
            {documents.map((doc) => {
              const view = describeUpload(doc.state);
              const Icon = doc.state.status === 'uploading' ? LoaderCircle : doc.state.status === 'error' ? AlertTriangle : doc.state.status === 'done' && view.tone === 'ok' ? Check : FileText;
              return (
                <Tooltip key={doc.id} label={view.detail}>
                  <span className="inline-flex h-9 max-w-full items-center gap-2 rounded-md bg-surface-3 pl-2.5 pr-1 text-[12.5px] text-muted shadow-[inset_0_0_0_1px_var(--border)]">
                    <Icon size={14} aria-hidden="true" className={cn('shrink-0', TONE_CLASS[view.tone], doc.state.status === 'uploading' && 'animate-spin')} />
                    <span className="truncate">{doc.name}</span>
                    <span className={cn('shrink-0 text-[11.5px]', TONE_CLASS[view.tone])} role="status">{view.label}</span>
                    <button type="button" aria-label={`Remove ${doc.name}`} onClick={() => setDocuments((old) => old.filter((d) => d.id !== doc.id))} className="ux grid size-7 shrink-0 place-items-center rounded-sm hover:bg-surface-2 hover:text-fg">
                      <X size={13} aria-hidden="true" />
                    </button>
                  </span>
                </Tooltip>
              );
            })}
          </div>
        )}
        <label className="block">
          <span className="sr-only">Message</span>
          <textarea
            ref={box}
            rows={1}
            value={text}
            placeholder={compareModels.length >= 2 ? `Ask ${compareModels.length} models` : model ? `Message ${model}` : 'Install a model to start'}
            role="combobox"
            aria-expanded={slash.open}
            aria-controls={SLASH_LIST_ID}
            aria-activedescendant={slash.open ? slashOptionId(slash.active) : undefined}
            onChange={(event) => {
              setText(event.target.value);
              setCaret(event.target.selectionStart);
            }}
            onSelect={(event) => setCaret(event.currentTarget.selectionStart)}
            onPaste={onPaste}
            onKeyDown={(event) => {
              if (slash.onKeyDown(event)) return;
              if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                submit();
              }
            }}
            className={cn(
              'ux block w-full bg-transparent px-5 pb-1 text-base leading-relaxed text-fg outline-none placeholder:text-subtle md:text-[15.5px]',
              large ? 'min-h-[72px] pt-5' : 'min-h-[52px] pt-4',
            )}
          />
        </label>
        <div className="flex items-center gap-1 px-2 pb-2 pt-1 sm:px-2.5 sm:pb-2.5">
          <input ref={fileInput} type="file" multiple aria-label="Attach files (PDF, Word, text, code, images)" tabIndex={-1} className="sr-only" onChange={(event) => { if (event.target.files) void addFiles(event.target.files); event.target.value = ''; }} />
          <div className="flex min-w-0 flex-1 items-center gap-1">
            <ComposerMenu
              ref={plusButton}
              onAttach={() => fileInput.current?.click()}
              toolsOn={toolsChoice.on}
              toolsSupported={toolsSupported}
              onToolsOn={(on) => {
                const next = { ...toolsChoice, on };
                saveToolsChoice(next);
                onToolsChoice(next);
              }}
              onToolSettings={() => setToolsOpen(true)}
              thinkingMode={thinkingMode}
              think={think}
              onThink={onThink}
              compareAvailable={!(disabled || streaming) && models.length >= MIN_COMPARE_MODELS}
              onCompare={() => setCompareOpen(true)}
              anyActive={(toolsChoice.on && toolsSupported) || knowledgeOn || memoryOn || (thinkingMode === 'optional' && think) || canCompare(compareModels)}
            />
            <ToolsPopover choice={toolsChoice} onChoice={onToolsChoice} supported={toolsSupported} options={toolOptions} knowledgeOn={knowledgeOn} memoryOn={memoryOn} open={toolsOpen} onOpenChange={setToolsOpen} onRestoreFocus={() => plusButton.current?.focus()} />
            <ThinkingToggle mode={thinkingMode} on={think} onChange={onThink} />
            <CompareButton models={models} selected={compareModels} onChange={onCompareModels} disabled={disabled || streaming} open={compareOpen} onOpenChange={setCompareOpen} onRestoreFocus={() => plusButton.current?.focus()} />
            <div className="min-w-0 shrink"><ModelPicker models={models} value={model} onChange={onModel} /></div>
          </div>
          <div className="flex shrink-0 items-center gap-0.5 sm:gap-1">
            <VoiceControls onTranscript={onTranscript} disabled={disabled} streaming={streaming} onLiveSend={(spoken) => onSend(spoken, [])} onStop={onStop} />
            <ContextRing
              usedTokens={contextUsed}
              numCtx={numCtx}
              compactions={compactions}
              busy={streaming || compacting}
              canCompact={!disabled}
              onCompact={onCompact}
              draftChars={text.length}
              draftTokens={estimateTokens(text)}
            />
            {streaming ? (
              <button type="button" onClick={() => { speaker.stop(); onStop(); }} aria-label="Stop generating" className="ux grid size-11 place-items-center rounded-sm bg-fg text-bg transition-transform duration-150 hover:opacity-90 active:scale-95 md:size-10">
                <Square size={13} fill="currentColor" aria-hidden="true" />
              </button>
            ) : (
              <button
                type="button"
                disabled={!canSend}
                onClick={submit}
                aria-label="Send message"
                className={cn(
                  'ux grid size-11 place-items-center rounded-sm transition-[transform,opacity,background] duration-200 active:scale-95 md:size-10',
                  canSend ? 'bg-accent text-accent-fg hover:brightness-110' : 'bg-surface-3 text-subtle',
                )}
              >
                <ArrowUp size={18} strokeWidth={2.25} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
