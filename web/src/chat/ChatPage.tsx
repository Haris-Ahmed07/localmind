import { ArrowDown, PanelLeft, SquarePen } from 'lucide-react';
import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { CompareView } from '../compare/CompareView.js';
import { canCompare, keepInstalled } from '../compare/compareState.js';
import { useCompare } from '../compare/useCompare.js';
import type { Project } from '../lib/projectApi.js';
import { thinkingSeconds } from '../lib/streamState.js';
import { ProjectIcon } from '../projects/ProjectIcon.js';
import { cn } from '../ui/cn.js';
import { Tooltip } from '../ui/Tooltip.js';
import { speaker } from '../voice/speaker.js';
import { useAutoSpeak } from '../voice/useAutoSpeak.js';
import { Composer } from './Composer.js';
import { MessageView } from './MessageView.js';
import { EMPTY_SETTINGS } from './settings.js';
import { SettingsPopover } from './SettingsPopover.js';
import { useChatSession, type ChatMove } from './useChatSession.js';
import { useFlip } from './useFlip.js';
import { useModels } from './useModels.js';
import { useStickToBottom } from './useStickToBottom.js';

interface Props {
  chatId: string | null;
  onChatId: (id: string | null) => void;
  onSaved: () => void;
  onPull: () => void;
  sidebarOpen: boolean;
  onOpenSidebar: () => void;
  /** `token` counts up when the user asks for a new chat (button or shortcut). `projectId` is the project of that chat, or null. */
  newChat: { token: number; projectId: string | null };
  projects: Project[];
  /** The last move of a chat into a project, made in the sidebar. */
  move: ChatMove | null;
  onOpenProject: (id: string) => void;
}

const SUGGESTIONS: Array<{ label: string; prompt: string }> = [
  { label: 'Explain how a hash map works', prompt: 'Explain how a hash map works, with a short example.' },
  { label: 'Remove duplicates in Python', prompt: 'Write a Python function that removes duplicates from a list and keeps the order.' },
  { label: 'Plan a week to learn a language', prompt: 'Give me a simple weekly plan to learn a new language.' },
  { label: 'Pros and cons of local AI', prompt: 'Summarize the pros and cons of running AI models locally.' },
];

function greeting(): string {
  const hour = new Date().getHours();
  if (hour < 5) return 'Still up?';
  if (hour < 12) return 'Good morning.';
  if (hour < 18) return 'Good afternoon.';
  return 'Good evening.';
}

export function ChatPage({ chatId, onChatId, onSaved, onPull, sidebarOpen, onOpenSidebar, newChat, projects, move, onOpenProject }: Props) {
  const { models, error: modelsError } = useModels();
  const session = useChatSession({ chatId, onChatId, models, projects, move, onSaved });
  const [focusToken, setFocusToken] = useState(0);
  const [pickedModels, setPickedModels] = useState<string[]>([]);
  const { streaming, messages } = session;
  useAutoSpeak(streaming ? streaming.content : null);
  const compareModels = keepInstalled(pickedModels, models.map((m) => m.name));
  const compare = useCompare({
    models, history: messages, settings: session.settings, think: session.think, toolsChoice: session.toolsChoice, toolOptions: session.toolOptions,
    knowledgeOn: session.knowledgeOn, memoryOn: session.memoryOn, projectId: session.project?.id ?? null, onChoose: session.adoptAnswer,
  });
  const comparing = compare.state !== null;
  const empty = messages.length === 0 && !streaming && !comparing;
  const { scroller, content, atBottom, jump } = useStickToBottom(!empty);
  const dock = useRef<HTMLDivElement>(null);
  useFlip(dock, empty);

  const startNew = useCallback((projectId: string | null): void => {
    session.newChat(projectId);
    setFocusToken((n) => n + 1);
  }, [session]);

  // The sidebar, the project page and the shortcuts ask for a new chat through the token.
  const lastToken = useRef(newChat.token);
  useEffect(() => {
    if (lastToken.current === newChat.token) return;
    lastToken.current = newChat.token;
    startNew(newChat.projectId);
  }, [newChat, startNew]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && streaming) {
        speaker.stop();
        session.stop();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [session, streaming]);

  // A new user message always scrolls down, even if the user had scrolled up before.
  const lastRole = messages.at(-1)?.role;
  useEffect(() => {
    if (lastRole === 'user') jump(false);
  }, [messages.length, lastRole, jump]);

  useEffect(() => {
    if (comparing) jump(false);
  }, [comparing, jump]);

  const lastAssistant = messages.map((m) => m.role).lastIndexOf('assistant');
  const title = messages.length > 0 ? session.title : '';

  return (
    <div className="ux flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex h-14 shrink-0 items-center gap-1 px-2 md:px-4">
        {!sidebarOpen && (
          <>
            <Tooltip label="Open sidebar" side="bottom">
              <button type="button" onClick={onOpenSidebar} aria-label="Open sidebar" className="ux grid size-11 place-items-center rounded-md text-muted transition-colors hover:bg-surface-2 hover:text-fg md:size-9">
                <PanelLeft size={18} strokeWidth={1.75} aria-hidden="true" />
              </button>
            </Tooltip>
            <Tooltip label="New chat" side="bottom">
              <button type="button" onClick={() => startNew(session.project?.id ?? null)} aria-label="New chat" className="ux grid size-11 place-items-center rounded-md text-muted transition-colors hover:bg-surface-2 hover:text-fg md:size-9">
                <SquarePen size={17} strokeWidth={1.75} aria-hidden="true" />
              </button>
            </Tooltip>
          </>
        )}
        <h1 className={cn('min-w-0 flex-1 truncate px-2 text-[13.5px] font-medium text-muted', !title && 'sr-only')}>{title || 'New chat'}</h1>
        {session.project && (
          <Tooltip label="Open the project" side="bottom">
            <button
              type="button"
              onClick={() => session.project && onOpenProject(session.project.id)}
              aria-label={`Project: ${session.project.name}. Open the project.`}
              className="ux flex h-11 max-w-[45%] shrink-0 items-center gap-1.5 rounded-sm px-3 text-[12.5px] text-muted shadow-[inset_0_0_0_1px_var(--border)] transition-colors hover:bg-surface-2 hover:text-fg md:h-8"
            >
              <ProjectIcon icon={session.project.icon} size={14} />
              <span className="truncate">{session.project.name}</span>
            </button>
          </Tooltip>
        )}
        <SettingsPopover settings={session.settings} onSettings={session.setSettings} onReset={() => session.setSettings(EMPTY_SETTINGS)} />
      </div>

      <div className="relative flex min-h-0 flex-1 flex-col">
        {empty ? (
          <div key="greeting" className="anim-fade flex min-h-0 flex-[2] flex-col items-center justify-end px-4 pb-8 text-center">
            {modelsError && <p className="mb-6 max-w-md rounded-md bg-danger-soft px-3 py-2 text-sm text-danger" role="alert">{modelsError}</p>}
            <h2 className="font-display text-[clamp(2rem,6vw,3rem)] font-normal leading-[1.1] tracking-[-0.02em]">{greeting()}</h2>
            <p className="mt-2 flex items-center gap-2 text-[15px] text-muted">
              {session.model ? (
                <>
                  <span className="size-1.5 rounded-full bg-ok" aria-hidden="true" />
                  <span><span className="font-medium text-fg">{session.model}</span> is ready. It runs on your own machine.</span>
                </>
              ) : (
                'No model is installed yet.'
              )}
            </p>
            {!session.model && (
              <button type="button" onClick={onPull} className="ux mt-4 h-11 rounded-sm bg-accent px-5 text-sm font-medium text-accent-fg">Pull a model</button>
            )}
          </div>
        ) : (
          <div key="thread" ref={scroller} className="scroll-soft min-h-0 flex-1 overflow-y-auto overscroll-contain">
            <div ref={content} className={cn('mx-auto flex w-full flex-col gap-8 px-4 pb-8 pt-4 transition-[max-width] duration-300 md:px-6', comparing ? 'max-w-[1120px]' : 'max-w-[var(--content-w)]')}>
              {modelsError && <p className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger" role="alert">{modelsError}</p>}
              {messages.map((message, index) => (
                <Fragment key={`${message.createdAt}-${index}`}>
                  {session.compactionAts.includes(index) && (
                    <div className="flex items-center gap-3 text-xs text-subtle" role="separator">
                      <span className="h-px flex-1 bg-line" />Conversation summarized<span className="h-px flex-1 bg-line" />
                    </div>
                  )}
                  <MessageView
                    message={message}
                    busy={streaming !== null}
                    isLastAssistant={index === lastAssistant && !streaming}
                    onRegenerate={session.regenerate}
                    onEdit={(text) => session.edit(index, text)}
                    onDelete={() => session.removeMessage(index)}
                  />
                </Fragment>
              ))}
              {compare.state && (
                <>
                  <MessageView message={compare.state.user} busy />
                  <CompareView state={compare.state} onStop={compare.stop} onChoose={compare.choose} onDiscard={compare.discard} />
                </>
              )}
              {streaming && (
                <MessageView
                  streaming
                  ended={streaming.done}
                  working={session.working}
                  message={{ role: 'assistant', content: streaming.content, thinking: streaming.thinking, createdAt: '', toolCalls: session.liveTools, sources: session.liveSources }}
                  thinkingSeconds={thinkingSeconds(streaming, performance.now())}
                />
              )}
              {session.notice && <p className="rounded-md bg-surface-2 px-3 py-2 text-[13px] text-muted shadow-[inset_0_0_0_1px_var(--border)]" role="status">{session.notice}</p>}
              {session.error && (
                <div className="flex flex-wrap items-center gap-3 rounded-md bg-danger-soft px-3 py-2.5 text-sm text-danger" role="alert">
                  <span className="min-w-0 flex-1">{session.error.message}</span>
                  {session.error.kind === 'model-missing' && (
                    <button type="button" onClick={onPull} className="ux h-11 rounded-md px-3 font-medium hover:bg-danger-soft md:h-8">Open Pull</button>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        <div key="dock" ref={dock} className={cn('relative shrink-0 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:px-6', empty ? 'pt-0' : 'pt-2')}>
          {!empty && !atBottom && (
            <button
              type="button"
              onClick={() => jump(true)}
              aria-label="Jump to the latest message"
              className="ux anim-pop absolute -top-12 left-1/2 z-10 grid size-11 -translate-x-1/2 place-items-center rounded-sm bg-surface-3 text-fg shadow-md transition-transform hover:scale-105 md:size-9"
            >
              <ArrowDown size={16} aria-hidden="true" />
            </button>
          )}
          <div className={cn('mx-auto w-full transition-[max-width] duration-300', empty ? 'max-w-[680px]' : 'max-w-[var(--content-w)]')}>
            <Composer
              models={models}
              model={session.model}
              onModel={session.setModel}
              compareModels={compareModels}
              onCompareModels={setPickedModels}
              thinkingMode={session.thinkingMode}
              think={session.think}
              onThink={session.setThink}
              toolsChoice={session.toolsChoice}
              onToolsChoice={session.setToolsChoice}
              toolsSupported={session.toolsSupported}
              toolOptions={session.toolOptions}
              knowledgeOn={session.knowledgeOn}
              memoryOn={session.memoryOn}
              epoch={session.epoch}
              onUpload={session.uploadFile}
              // A compare turn that waits for a choice blocks the next message, so the answers are not lost.
              disabled={!session.model || (comparing && !compare.busy)}
              streaming={streaming !== null || compare.busy}
              visionSupported={session.visionSupported}
              contextUsed={session.contextUsed}
              numCtx={session.numCtx}
              compactions={session.compactions}
              compacting={session.compacting}
              onCompact={session.compact}
              onSend={(text, images) => (canCompare(compareModels) ? compare.start(text, images, compareModels) : session.send({ text, images }))}
              onStop={compare.busy ? compare.stop : session.stop}
              focusToken={focusToken}
              large={empty}
            />
          </div>
        </div>

        {empty && (
          <div key="chips" className="anim-fade flex min-h-0 flex-[3] justify-center overflow-y-auto px-4 pt-5">
            <ul className="grid h-fit w-full max-w-[680px] gap-2 sm:grid-cols-2" aria-label="Suggestions">
              {SUGGESTIONS.map(({ label, prompt }) => (
                <li key={label} className="flex">
                  <button
                    type="button"
                    disabled={!session.model}
                    onClick={() => session.send({ text: prompt, images: [] })}
                    className="ux min-h-11 w-full rounded-sm px-4 text-left text-[13px] text-muted shadow-[inset_0_0_0_1px_var(--border-strong)] transition-[background,color,transform] duration-150 hover:bg-surface-2 hover:text-fg active:scale-[0.98] disabled:opacity-40"
                  >
                    {label}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}
