import { Square, Volume2 } from 'lucide-react';
import { useEffect } from 'react';
import { Tooltip } from '../ui/Tooltip.js';
import { useToast } from '../ui/Toast.js';
import { refreshVoiceStatus, speaker, useVoiceState } from './speaker.js';

export const NOT_INSTALLED_TEXT = 'Voice is not installed. Run setup-voice.bat, then restart LocalMind.';

/** A speaker button for one assistant message. A second press stops the speech. */
export function ReadAloudButton({ text }: { text: string }) {
  const { status, speakingKey } = useVoiceState();
  const { toast } = useToast();
  useEffect(() => void refreshVoiceStatus(), []);
  if (text.trim() === '') return null;

  const active = speakingKey === text;
  const label = active ? 'Stop reading' : 'Read aloud';
  const onClick = (): void => {
    if (active) {
      speaker.stop();
      return;
    }
    if (status?.tts.ready !== true) {
      toast({ title: 'Cannot read aloud', description: status?.tts.problem ?? NOT_INSTALLED_TEXT, variant: 'info' });
      return;
    }
    speaker.readAloud(text);
  };
  return (
    <Tooltip label={label}>
      <button type="button" aria-label={label} aria-pressed={active} onClick={onClick} className="ux grid size-11 place-items-center rounded-md text-subtle transition-colors hover:bg-surface-2 hover:text-fg md:size-8">
        {active ? <Square size={13} fill="currentColor" aria-hidden="true" /> : <Volume2 size={15} aria-hidden="true" />}
      </button>
    </Tooltip>
  );
}
