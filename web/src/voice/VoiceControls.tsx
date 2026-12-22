import { AudioLines, Ellipsis, LoaderCircle, Lock, Mic, Square, Volume2 } from 'lucide-react';
import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { transcribe } from './api.js';
import { useMediaQuery } from '../hooks.js';
import { errorText } from '../lib/format.js';
import { cn } from '../ui/cn.js';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/Popover.js';
import { Switch } from '../ui/Switch.js';
import { useToast } from '../ui/Toast.js';
import { Tooltip } from '../ui/Tooltip.js';
import { LiveSheet } from './live/LiveSheet.js';
import { currentMicEnvironment, insecureHint, micMode, micProblem, secureUrl } from './micSupport.js';
import { blobToWav16k, Recorder } from './recorder.js';
import { NOT_INSTALLED_TEXT } from './ReadAloudButton.js';
import { clearVoiceError, refreshVoiceStatus, setAutoSend, setVoiceMode, speaker, useVoiceState } from './speaker.js';
import { MAX_RECORD_SECONDS } from './wav.js';

interface Props {
  /** Called with the spoken text. `autoSend` is the "auto-send after speaking" option. */
  onTranscript: (text: string, autoSend: boolean) => void;
  disabled: boolean;
  /** A reply streams. Voice mode needs it to know when the model thinks. */
  streaming: boolean;
  /** Voice mode sends a turn as a message. */
  onLiveSend: (text: string) => void;
  onStop: () => void;
}

/** Below this width the live voice and read-aloud controls share one "more" menu. */
const WIDE_QUERY = '(min-width: 640px)';

type MicState = 'idle' | 'recording' | 'transcribing';

/** A press longer than this is "hold to talk": letting go stops. A shorter press is "tap to start, tap to stop". */
const HOLD_MS = 450;
const MS_PER_SECOND = 1000;
const HINT_KEY = 'aiServer.voiceHttpHintSeen';

function Row({ label, hint, children }: { label: string; hint: string; children: ReactNode }) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-md px-3 py-1.5 hover:bg-surface-3">
      <span className="min-w-0">
        <span className="block truncate text-[13.5px] text-fg">{label}</span>
        <span className="block text-[11.5px] leading-snug text-subtle">{hint}</span>
      </span>
      {children}
    </label>
  );
}

/** The mic button (hold or tap) and a speaker button with the voice options. */
export function VoiceControls({ onTranscript, disabled, streaming, onLiveSend, onStop }: Props) {
  const { status, statusError, voiceMode, autoSend, error } = useVoiceState();
  const { toast } = useToast();
  const wide = useMediaQuery(WIDE_QUERY);
  const [moreOpen, setMoreOpen] = useState(false);
  const [mic, setMic] = useState<MicState>('idle');
  const [liveOpen, setLiveOpen] = useState(false);
  const recorder = useRef<Recorder | null>(null);
  const startedAt = useRef(0);
  const limitTimer = useRef<number | null>(null);
  // A press that stopped a recording must not also count as a release of a new hold.
  const swallowRelease = useRef(false);
  const aborter = useRef<AbortController | null>(null);
  const picker = useRef<HTMLInputElement>(null);

  useEffect(() => void refreshVoiceStatus(), []);
  useEffect(() => {
    if (error === null) return;
    toast({ title: 'Cannot play the voice', description: error, variant: 'error' });
    clearVoiceError();
  }, [error, toast]);
  useEffect(() => () => {
    if (limitTimer.current !== null) window.clearTimeout(limitTimer.current);
    recorder.current?.cancel();
    aborter.current?.abort();
  }, []);

  const problem = (): string | null => {
    if (status === null) return statusError ?? 'Checking voice. Try again in a moment.';
    if (!status.stt.ready) return status.stt.problem ?? NOT_INSTALLED_TEXT;
    return micProblem(currentMicEnvironment(status.httpsPort));
  };

  /** Turns audio into text and hands the text to the composer. */
  const recognize = async (toWav: () => Promise<Uint8Array<ArrayBuffer>>): Promise<void> => {
    setMic('transcribing');
    const controller = new AbortController();
    aborter.current = controller;
    try {
      const text = await transcribe(await toWav(), controller.signal);
      if (text === '') toast({ title: 'I heard nothing', description: 'Speak closer to the mic and try again.', variant: 'info' });
      else onTranscript(text, autoSend);
    } catch (reason) {
      if (!controller.signal.aborted) toast({ title: 'Cannot understand the audio', description: errorText(reason), variant: 'error' });
    } finally {
      setMic('idle');
    }
  };

  const finish = async (): Promise<void> => {
    const active = recorder.current;
    if (active === null) return;
    recorder.current = null;
    if (limitTimer.current !== null) window.clearTimeout(limitTimer.current);
    await recognize(() => active.stop());
  };

  // On a page that is not secure, the browser blocks the mic. The phone recorder app still works through a file input.
  const openRecorderApp = (): void => {
    const blocked = problem();
    if (blocked !== null) {
      toast({ title: 'Mic is not available', description: blocked, variant: 'info', duration: 9000 });
      return;
    }
    if (localStorage.getItem(HINT_KEY) === null) {
      localStorage.setItem(HINT_KEY, 'seen');
      toast({ title: 'Phone recorder', description: insecureHint(currentMicEnvironment(status?.httpsPort ?? null)), variant: 'info', duration: 12000 });
    }
    speaker.stop();
    picker.current?.click();
  };

  const onFile = (file: File | undefined): void => {
    if (file !== undefined) void recognize(() => blobToWav16k(file));
  };

  const begin = async (): Promise<void> => {
    const blocked = problem();
    if (blocked !== null) {
      toast({ title: 'Mic is not available', description: blocked, variant: 'info', duration: 9000 });
      return;
    }
    // The mic would hear the voice of the reply.
    speaker.stop();
    try {
      recorder.current = await Recorder.start();
    } catch (reason) {
      const denied = reason instanceof DOMException && reason.name === 'NotAllowedError';
      toast({ title: 'Cannot use the mic', description: denied ? 'The browser has no permission for the mic. Allow it in the site settings.' : errorText(reason), variant: 'error' });
      return;
    }
    startedAt.current = Date.now();
    setMic('recording');
    limitTimer.current = window.setTimeout(() => void finish(), MAX_RECORD_SECONDS * MS_PER_SECOND);
  };

  const fileMode = micMode(currentMicEnvironment(status?.httpsPort ?? null)) === 'file';

  const openLive = (): void => {
    if (status === null || !status.stt.ready || !status.tts.ready) {
      toast({ title: 'Voice mode is not available', description: status === null ? 'Checking voice. Try again in a moment.' : (status.stt.problem ?? status.tts.problem ?? NOT_INSTALLED_TEXT), variant: 'info', duration: 9000 });
      return;
    }
    const env = currentMicEnvironment(status.httpsPort);
    const mode = micMode(env);
    const blocked = mode === 'live' ? null : mode === 'file' ? `Voice mode needs a secure page. ${insecureHint(env)}` : micProblem(env);
    if (blocked !== null) {
      toast({ title: 'Voice mode is not available', description: blocked, variant: 'info', duration: 12000 });
      return;
    }
    speaker.stop();
    setLiveOpen(true);
  };

  const onPointerDown = (event: PointerEvent<HTMLButtonElement>): void => {
    if (fileMode || event.button !== 0 || mic === 'transcribing' || disabled) return;
    if (mic === 'recording') {
      swallowRelease.current = true;
      void finish();
      return;
    }
    swallowRelease.current = false;
    event.currentTarget.setPointerCapture(event.pointerId);
    void begin();
  };

  const onPointerUp = (): void => {
    if (swallowRelease.current) {
      swallowRelease.current = false;
      return;
    }
    if (mic === 'recording' && Date.now() - startedAt.current > HOLD_MS) void finish();
  };

  const onClick = (event: { detail: number }): void => {
    if (mic === 'transcribing' || disabled) return;
    if (fileMode) {
      openRecorderApp();
      return;
    }
    // A pointer press is handled by onPointerDown. Enter and Space send a click with no pointer.
    if (event.detail !== 0) return;
    if (mic === 'recording') void finish();
    else void begin();
  };

  const unavailable = status !== null && !status.stt.ready;
  const secureLink = fileMode && status?.httpsPort != null ? secureUrl(window.location, status.httpsPort) : null;
  const label = mic === 'recording' ? 'Stop recording' : mic === 'transcribing' ? 'Understanding speech' : fileMode ? 'Speak. Opens the recorder app.' : 'Speak. Hold, or tap to start and stop.';
  const Icon = mic === 'recording' ? Square : mic === 'transcribing' ? LoaderCircle : Mic;

  const optionRows = (
    <>
      {status !== null && (!status.stt.ready || !status.tts.ready) && (
        <p className="mb-1 rounded-md bg-surface-3 px-3 py-2 text-[12.5px] leading-snug text-warn" role="status">
          {status.stt.problem ?? status.tts.problem ?? NOT_INSTALLED_TEXT}
        </p>
      )}
      {status === null && statusError !== null && <p className="mb-1 px-3 py-2 text-[12.5px] text-danger" role="alert">{statusError}</p>}
      <Row label="Read replies aloud" hint="Read each reply aloud while it streams.">
        <Switch checked={voiceMode} disabled={status?.tts.ready !== true} onCheckedChange={setVoiceMode} aria-label="Read replies aloud" />
      </Row>
      <Row label="Auto-send after speaking" hint="Send the message when the text is ready.">
        <Switch checked={autoSend} onCheckedChange={setAutoSend} aria-label="Auto-send after speaking" />
      </Row>
      {secureLink !== null && (
        <button type="button" onClick={openRecorderApp} className="ux flex min-h-11 w-full items-center rounded-md px-3 text-left text-[13.5px] text-fg hover:bg-surface-3">Record with the phone recorder app</button>
      )}
      {status !== null && <p className="px-3 pb-1 pt-1.5 text-[11.5px] text-subtle">Speech to text runs on the {status.gpu ? 'GPU' : 'CPU'}.</p>}
    </>
  );

  return (
    <>
      {secureLink !== null ? (
        <a href={secureLink} className="ux inline-flex h-11 items-center gap-1.5 rounded-sm px-3 text-[12.5px] font-medium text-accent transition-colors hover:bg-surface-3 md:h-9">
          <Lock size={14} aria-hidden="true" />
          Open secure version
        </a>
      ) : (
      <Tooltip label={label}>
        <button
          type="button"
          aria-label={label}
          aria-pressed={mic === 'recording'}
          disabled={disabled || mic === 'transcribing'}
          onPointerDown={onPointerDown}
          onPointerUp={onPointerUp}
          onClick={onClick}
          onContextMenu={(event) => event.preventDefault()}
          className={cn(
            'ux grid size-11 touch-none select-none place-items-center rounded-sm transition-colors sm:size-9 sm:pointer-coarse:size-11',
            mic === 'recording' ? 'animate-pulse bg-danger text-white' : 'text-muted hover:bg-surface-3 hover:text-fg',
            unavailable && 'opacity-50',
          )}
        >
          <Icon size={mic === 'recording' ? 14 : 17} strokeWidth={1.75} fill={mic === 'recording' ? 'currentColor' : 'none'} aria-hidden="true" className={cn(mic === 'transcribing' && 'animate-spin')} />
        </button>
      </Tooltip>
      )}
      {wide && (
        <Tooltip label="Voice mode: talk hands-free">
          <button type="button" aria-label="Voice mode" disabled={disabled} onClick={openLive} className="ux grid size-9 pointer-coarse:size-11 place-items-center rounded-sm text-muted transition-colors hover:bg-surface-3 hover:text-fg disabled:opacity-40">
            <AudioLines size={17} aria-hidden="true" />
          </button>
        </Tooltip>
      )}
      <LiveSheet open={liveOpen} onClose={() => setLiveOpen(false)} send={onLiveSend} stopReply={onStop} streaming={streaming} />
      <input ref={picker} type="file" accept="audio/*" capture className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(event) => { onFile(event.target.files?.[0]); event.target.value = ''; }} />
      <span className="sr-only" role="status">{mic === 'recording' ? 'Recording' : mic === 'transcribing' ? 'Understanding speech' : ''}</span>
      {wide ? (
        <Popover>
          <PopoverTrigger asChild>
            <button
              type="button"
              aria-label="Voice options"
              className={cn('ux grid size-9 pointer-coarse:size-11 place-items-center rounded-sm transition-colors hover:bg-surface-3', voiceMode ? 'text-accent' : 'text-muted hover:text-fg', unavailable && 'opacity-50')}
            >
              <Volume2 size={17} aria-hidden="true" />
            </button>
          </PopoverTrigger>
          <PopoverContent side="top" align="end" className="w-[min(calc(100vw-1.5rem),20rem)]">{optionRows}</PopoverContent>
        </Popover>
      ) : (
        <Popover open={moreOpen} onOpenChange={setMoreOpen}>
          <PopoverTrigger asChild>
            <button
              type="button"
              aria-label="More voice options"
              className={cn('ux grid size-11 place-items-center rounded-sm transition-colors hover:bg-surface-3', voiceMode ? 'text-accent' : 'text-muted hover:text-fg')}
            >
              <Ellipsis size={19} aria-hidden="true" />
            </button>
          </PopoverTrigger>
          <PopoverContent side="top" align="end" className="w-[min(calc(100vw-1.5rem),20rem)]">
            <button type="button" aria-label="Voice mode" disabled={disabled} onClick={() => { setMoreOpen(false); openLive(); }} className="ux flex min-h-11 w-full items-center gap-3 rounded-md px-3 text-left text-[13.5px] text-fg hover:bg-surface-3 disabled:opacity-40">
              <AudioLines size={17} aria-hidden="true" />
              Voice mode
            </button>
            {optionRows}
          </PopoverContent>
        </Popover>
      )}
    </>
  );
}
