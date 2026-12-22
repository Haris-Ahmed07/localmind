import type { Embedder } from '../../knowledge/embed.js';
import type { KnowledgeStore } from '../../knowledge/store.js';
import { dedupeFacts } from '../../memory/dedupe.js';
import { validateMemoryText, type MemoryStore } from '../../memory/store.js';
import { stringArg, type Tool } from './types.js';

const SEARCH_RESULTS = 4;
const MEMORY_RESULTS = 5;

export function createSearchDocumentsTool(store: KnowledgeStore, embed: Embedder): Tool {
  return {
    name: 'search_documents',
    description: 'Search the uploaded knowledge base. Returns the best matching passages with their document names.',
    parameters: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] },
    run: async (args, { collections }) => {
      const hits = await store.search(stringArg(args, 'query'), collections, SEARCH_RESULTS, embed);
      if (hits.length === 0) return 'No matching passages.';
      return hits.map((h) => `[${h.collection}/${h.document}] (score ${h.score.toFixed(2)})\n${h.text}`).join('\n\n---\n\n');
    },
  };
}

/** Embeds when an embedding model is set. Memory still works without one (text match). */
export async function tryEmbed(embed: Embedder, text: string): Promise<number[] | null> {
  try {
    return (await embed([text]))[0] ?? null;
  } catch {
    return null;
  }
}

export function createMemoryTools(memory: MemoryStore, embed: Embedder): Tool[] {
  return [
    {
      name: 'memory_save',
      description: 'Save one durable fact about the user or the work for later conversations. Keep it short.',
      parameters: { type: 'object', properties: { fact: { type: 'string' } }, required: ['fact'] },
      run: async (args, { runState, project }) => {
        // A web page could tell the model to save a false "fact". Memory outlives the chat.
        if (runState.webContentRead) return 'Memory saving is disabled after reading web content in this run.';
        if (project?.memoryScope === 'off') return 'Memory is turned off for this project.';
        const text = validateMemoryText(stringArg(args, 'fact'));
        const vector = await tryEmbed(embed, text);
        if (dedupeFacts([{ text, vector }], memory.withVectors()).length === 0) return 'Already known.';
        await memory.add(text, vector ?? undefined, { source: 'auto', ...(project?.memoryScope === 'project' && { projectId: project.id }) });
        return 'Saved.';
      },
    },
    {
      name: 'memory_search',
      description: 'Search saved memories. Returns the best matching facts.',
      parameters: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] },
      run: async (args, { project }) => {
        if (project?.memoryScope === 'off') return 'Memory is turned off for this project.';
        const query = stringArg(args, 'query');
        const vector = await tryEmbed(embed, query);
        // The scope "project" sees the memories of its own project only. Others see the global (untagged) ones.
        const only = project?.memoryScope === 'project' ? project.id : undefined;
        const found = vector ? memory.searchByVector(vector, MEMORY_RESULTS, only) : memory.searchByText(query, MEMORY_RESULTS, only);
        return found.length === 0 ? 'No matching memories.' : found.map((m) => `- ${m.text}`).join('\n');
      },
    },
  ];
}
