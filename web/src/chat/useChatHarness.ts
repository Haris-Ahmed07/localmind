import { useEffect, useState } from 'react';
import { loadChatHarness, type ChatHarness } from '../lib/agentApi.js';

const NONE: ChatHarness = { tools: [], autoKnowledge: false, memory: false };

/** Tools and the Knowledge and Memory defaults from the harness settings. */
export function useChatHarness(): ChatHarness {
  const [harness, setHarness] = useState<ChatHarness>(NONE);
  useEffect(() => {
    const controller = new AbortController();
    loadChatHarness(controller.signal).then(setHarness, () => undefined);
    return () => controller.abort();
  }, []);
  return harness;
}
