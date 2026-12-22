export interface OptionDoc {
  name: string;
  text: string;
}

export const OPTIONS: readonly OptionDoc[] = [
  { name: 'num_ctx', text: 'Context window in tokens. More context uses more VRAM.' },
  { name: 'num_predict', text: 'Maximum number of tokens to generate. -1 means no limit.' },
  { name: 'temperature', text: 'Randomness. 0 gives stable answers, higher values give more variety.' },
  { name: 'top_p', text: 'Nucleus sampling. Keeps the tokens that make up this probability mass.' },
  { name: 'top_k', text: 'Keeps only the k most likely tokens.' },
  { name: 'seed', text: 'Fixed random seed. Same seed and temperature 0 give the same answer.' },
  { name: 'stop', text: 'List of strings. Generation ends when one appears.' },
  { name: 'keep_alive', text: 'How long the model stays loaded after a call: "5m", "1h", 0 (unload now), -1 (forever).' },
  { name: 'format', text: '"json" or a JSON schema. Forces structured output.' },
  { name: 'think', text: 'true or false. Turns thinking on or off for models that support it.' },
  { name: 'x-priority', text: 'Header. interactive, normal (default) or background. The queue serves interactive requests first.' },
  { name: 'model: router/auto', text: 'The server picks a real model. The reply header x-routed-model names it.' },
  { name: 'stream', text: 'true (default on /api) sends NDJSON pieces. false sends one JSON reply.' },
];

const MODEL = 'qwen3:4b';

export interface Examples {
  generate: string;
  chat: string;
  python: string;
  agent: string;
}

/** Copy-ready examples. The key is a placeholder; the real key never reaches the page. */
export function buildExamples(base: string, authEnabled: boolean): Examples {
  const key = authEnabled ? ' \\\n  -H "Authorization: Bearer <API_KEY>"' : '';
  const apiKey = authEnabled ? '<API_KEY>' : 'not-needed';
  return {
    generate: `curl ${base}/api/generate${key} \\\n  -d '{"model": "${MODEL}", "prompt": "Why is the sky blue?"}'`,
    chat: `curl ${base}/api/chat${key} \\\n  -d '{\n    "model": "${MODEL}",\n    "messages": [{"role": "user", "content": "Hello"}],\n    "stream": false,\n    "options": {"temperature": 0.2, "num_predict": 200}\n  }'`,
    python: `from openai import OpenAI\n\nclient = OpenAI(base_url="${base}/v1", api_key="${apiKey}")\nreply = client.chat.completions.create(\n    model="${MODEL}",\n    messages=[{"role": "user", "content": "Hello"}],\n)\nprint(reply.choices[0].message.content)`,
    agent: `curl ${base}/agent/api/chat${key} \\\n  -d '{\n    "model": "${MODEL}",\n    "session_id": "<SESSION_ID>",\n    "options": {"num_predict": 256},\n    "agent": {"tools": ["calculator", "datetime"]},\n    "messages": [{"role": "user", "content": "What is 12*7?"}]\n  }'`,
  };
}
