import * as Dialog from '@radix-ui/react-dialog';
import { PhoneOff } from 'lucide-react';
import { useEffect, useRef } from 'react';
import '../orb.css';
import { useLiveVoice, type LivePhase } from './useLiveVoice.js';

interface Props {
  open: boolean;
  onClose: () => void;
  send: (text: string) => void;
  stopReply: () => void;
  streaming: boolean;
}

const MAX_LEVEL_SCALE = 0.35;
const LEVEL_GAIN = 4;

const PHASE_TEXT: Record<LivePhase, string> = {
  starting: 'Starting the mic...',
  listening: 'Listening. Just talk.',
  hearing: 'I hear you.',
  transcribing: 'Understanding...',
  thinking: 'Thinking...',
  speaking: 'Speaking. Talk to interrupt.',
};

/** The orb follows the mic level on every frame. It sets one CSS variable, so React does not render again. */
function Orb({ phase, level }: { phase: LivePhase; level: { current: number } }) {
  const orb = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let frame = 0;
    const tick = (): void => {
      const scale = phase === 'hearing' || phase === 'listening' ? Math.min(MAX_LEVEL_SCALE, level.current * LEVEL_GAIN) : 0;
      orb.current?.style.setProperty('--orb-level', scale.toFixed(3));
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [phase, level]);
  return <div ref={orb} className="orb" data-phase={phase} aria-hidden="true" />;
}

/** A full-screen sheet with the orb. It holds the live conversation. End closes it and releases the mic. */
export function LiveSheet({ open, onClose, send, stopReply, streaming }: Props) {
  const { phase, heard, error, level } = useLiveVoice({ active: open, send, stopReply, streaming });
  return (
    <Dialog.Root open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="anim-fade fixed inset-0 z-50 bg-bg" />
        <Dialog.Content
          aria-describedby={undefined}
          className="ux anim-fade fixed inset-0 z-50 flex flex-col items-center justify-between px-6 pb-[max(2rem,env(safe-area-inset-bottom))] pt-[max(2rem,env(safe-area-inset-top))] outline-none"
        >
          <Dialog.Title className="text-sm font-medium text-muted">Voice mode</Dialog.Title>
          <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-8">
            <Orb phase={phase} level={level} />
            <p className="text-lg font-medium text-fg" role="status" aria-live="polite">{PHASE_TEXT[phase]}</p>
            {error !== null && <p className="max-w-sm text-center text-[13px] text-danger" role="alert">{error}</p>}
            {heard !== '' && <p className="line-clamp-3 max-w-sm text-center text-[14px] text-muted">{heard}</p>}
          </div>
          <button type="button" onClick={onClose} className="ux inline-flex h-14 items-center gap-2 rounded-full bg-danger px-8 text-base font-medium text-white transition-transform active:scale-95">
            <PhoneOff size={20} aria-hidden="true" />
            End
          </button>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
