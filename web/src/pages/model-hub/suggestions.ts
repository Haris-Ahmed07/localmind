export interface Suggestion {
  name: string;
  role: string;
  /** Set when the model does not fit in 8 GB VRAM alone. */
  note?: string;
}

/** Models that run well on an 8 GB GPU. */
export const SUGGESTIONS: readonly Suggestion[] = [
  { name: 'qwen3:8b', role: 'General chat and reasoning' },
  { name: 'qwen3:4b', role: 'Small and fast' },
  { name: 'llama3.1:8b', role: 'General chat' },
  { name: 'gemma3:4b', role: 'Text and images, small' },
  { name: 'gemma3:12b', role: 'Text and images', note: 'Partly in RAM, slower' },
  { name: 'qwen2.5-coder:7b', role: 'Code' },
  { name: 'deepseek-r1:8b', role: 'Step-by-step reasoning' },
  { name: 'mistral:7b', role: 'General chat' },
  { name: 'phi4-mini', role: 'Tiny and quick' },
];
