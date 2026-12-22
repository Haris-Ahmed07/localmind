import { useEffect, useRef } from 'react';
import { takeSentences } from './sentences.js';
import { speaker, useVoiceState } from './speaker.js';

interface Run {
  /** The speaker generation when the reply began. A stop changes it, and the run goes quiet. */
  generation: number;
  /** Characters of the reply that are already queued. */
  used: number;
  text: string;
}

/** Voice mode: reads the reply aloud, sentence by sentence, while it streams. `content` is null when no reply streams. */
export function useAutoSpeak(content: string | null): void {
  const { voiceMode, live, status } = useVoiceState();
  const enabled = (voiceMode || live) && status?.tts.ready === true;
  const run = useRef<Run | null>(null);

  useEffect(() => {
    const current = run.current;
    if (!enabled) {
      run.current = null;
      return;
    }
    if (content !== null) {
      const active = current ?? { generation: speaker.generation, used: 0, text: '' };
      run.current = active;
      active.text = content;
      if (active.generation !== speaker.generation) return;
      active.used = Math.min(active.used, content.length);
      const taken = takeSentences(content.slice(active.used), false);
      active.used += taken.used;
      speaker.say(taken.sentences);
      return;
    }
    run.current = null;
    if (current === null || current.generation !== speaker.generation) return;
    speaker.say(takeSentences(current.text.slice(current.used), true).sentences);
  }, [content, enabled]);
}
