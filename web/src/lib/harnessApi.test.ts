import { describe, expect, it } from 'vitest';
import { checkUpload, embeddingStatus, filterMemories, validateSettingsForm, type HarnessSettings } from './harnessApi.js';

// A fixture. The real defaults come from the server (GET /admin/harness/defaults).
const DEFAULT_SETTINGS: HarnessSettings = {
  queue: { maxConcurrent: 1, maxQueue: 50, timeoutS: 300, maxSwapDelayS: 20, maxPredictDefault: 4096 },
  pinnedModel: '',
  cache: { enabled: false, maxEntries: 200, maxBytes: 52_428_800, ttlS: 3600 },
  router: { fast: '', smart: '', coder: '', vision: '', llmClassifier: false },
  agent: {
    tools: { calculator: true, datetime: true, web_search: true, deep_research: true, fetch_url: true, search_documents: true, memory_save: true, memory_search: true, run_code: false },
    toolTimeoutS: 20, totalTimeoutS: 180, embeddingModel: '', embedOnCpu: true, researchMaxPages: 6,
  },
  knowledge: { autoKnowledge: true, autoKnowledgeCollections: ['chat-uploads'], autoKnowledgeTopK: 4, autoKnowledgeMinScore: 0.35, autoKnowledgeMaxChars: 6000, memoryNoteOnUpload: true },
  context: { compactAtPercent: 75, keepRecentTurns: 6, summarizerModel: '', autoMemory: false, topKMemories: 5, memoryIdleS: 300 },
};

describe('validateSettingsForm', () => {
  it('accepts the defaults', () => {
    expect(validateSettingsForm(DEFAULT_SETTINGS)).toEqual([]);
  });

  it('rejects out of range and fractional numbers', () => {
    const bad = { ...DEFAULT_SETTINGS, queue: { ...DEFAULT_SETTINGS.queue, maxConcurrent: 0 }, context: { ...DEFAULT_SETTINGS.context, compactAtPercent: 80.5 } };
    expect(validateSettingsForm(bad)).toHaveLength(2);
  });

  it('rejects NaN', () => {
    const bad = { ...DEFAULT_SETTINGS, cache: { ...DEFAULT_SETTINGS.cache, ttlS: Number.NaN } };
    expect(validateSettingsForm(bad)).toHaveLength(1);
  });
});

describe('validateSettingsForm knowledge', () => {
  it('rejects a bad score and a bad collection name', () => {
    const bad = { ...DEFAULT_SETTINGS, knowledge: { ...DEFAULT_SETTINGS.knowledge, autoKnowledgeMinScore: 1.5, autoKnowledgeCollections: ['bad name'] } };
    expect(validateSettingsForm(bad)).toHaveLength(2);
  });

  it('accepts * for all collections', () => {
    expect(validateSettingsForm({ ...DEFAULT_SETTINGS, knowledge: { ...DEFAULT_SETTINGS.knowledge, autoKnowledgeCollections: ['*'] } })).toEqual([]);
  });
});

describe('embeddingStatus', () => {
  it('detects not set, missing and installed', () => {
    expect(embeddingStatus('', ['a:latest'])).toBe('not-set');
    expect(embeddingStatus('nomic-embed-text', ['llama3:latest'])).toBe('missing');
    expect(embeddingStatus('nomic-embed-text', ['nomic-embed-text:latest'])).toBe('ok');
    expect(embeddingStatus('embeddinggemma:300m', ['embeddinggemma:300m'])).toBe('ok');
  });
});

describe('checkUpload', () => {
  it('checks type and size', () => {
    expect(checkUpload('a.TXT', 10).ok).toBe(true);
    expect(checkUpload('a.exe', 10).ok).toBe(false);
    expect(checkUpload('a.pdf', 21 * 1024 * 1024).ok).toBe(false);
    expect(checkUpload('a.md', 0).ok).toBe(false);
  });
});

describe('filterMemories', () => {
  const memories = [
    { id: '1', text: 'Likes TypeScript', source: 'manual' as const, createdAt: '', updatedAt: '' },
    { id: '2', text: 'Lives in Berlin', source: 'auto' as const, createdAt: '', updatedAt: '' },
  ];
  it('filters case-insensitively', () => {
    expect(filterMemories(memories, 'typescript').map((m) => m.id)).toEqual(['1']);
    expect(filterMemories(memories, '  ')).toHaveLength(2);
  });
});
