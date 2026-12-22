import path from 'node:path';
import { SessionService } from '../agent/sessionService.js';
import { BrowserManager } from '../agent/web/browser.js';
import { ToolRegistry } from '../agent/tools/registry.js';
import { detectDocker } from '../agent/tools/runCode.js';
import type { ChatStore } from '../chats.js';
import type { Config } from '../config.js';
import { createAutoKnowledge, type AutoKnowledge } from '../knowledge/autoKnowledge.js';
import { ChatUploads } from '../knowledge/chatUpload.js';
import { ProjectUploads } from '../knowledge/projectUpload.js';
import { createEmbedder } from '../knowledge/embed.js';
import { createEmbeddingModelSelector } from '../knowledge/embeddingModel.js';
import { ReindexJobs } from '../knowledge/reindex.js';
import { KnowledgeStore } from '../knowledge/store.js';
import { MemoryExtractor } from '../memory/extractor.js';
import { MemoryStore } from '../memory/store.js';
import { McpStore } from '../mcp/config.js';
import { McpManager } from '../mcp/manager.js';
import type { PresetStore } from '../presets.js';
import { ProjectStore } from '../projects.js';
import { TURBO_PREFIX } from '../turbo/args.js';
import type { ProfileStore } from '../turbo/profiles.js';
import { ResponseCache } from './cache.js';
import { CapabilityCache, showCapabilities } from './capabilities.js';
import { PinManager } from './pin.js';
import { RequestQueue } from './queue.js';
import { HarnessStore } from './settings.js';

/** All harness parts that share state. One instance per server. */
export interface HarnessRuntime {
  store: HarnessStore;
  queue: RequestQueue;
  cache: ResponseCache;
  capabilities: CapabilityCache;
  knowledge: KnowledgeStore;
  memory: MemoryStore;
  embed: ReturnType<typeof createEmbedder>;
  /** Background re-embedding of the knowledge base. */
  reindex: ReindexJobs;
  /** Searches the knowledge base for a chat turn. Only requests that ask for it use it. */
  autoKnowledge: AutoKnowledge;
  uploads: ChatUploads;
  projects: ProjectStore;
  projectUploads: ProjectUploads;
  /** Selects an installed embedding model when none is set. Safe to call often. */
  ensureEmbeddingModel: () => Promise<void>;
  registry: ToolRegistry;
  /** The shared headless Chromium. Close it when the server stops. */
  browser: BrowserManager;
  /** MCP servers. Call start() once the server listens. */
  mcp: McpManager;
  sessions: SessionService;
  extractor: MemoryExtractor;
  pin: PinManager;
  /** Looks for Docker once. Only the run_code tool needs it. */
  detectDocker: () => Promise<void>;
}

export function createHarnessRuntime(config: Config, chats: ChatStore, presets: PresetStore, turboProfiles: ProfileStore): HarnessRuntime {
  const store = new HarnessStore(path.join(config.dataDir, 'harness.json'));
  const settings = store.get.bind(store);
  const queue = new RequestQueue(() => store.get().queue);
  const cache = new ResponseCache(() => store.get().cache);
  // A turbo alias has the capabilities of the Ollama model behind it.
  const capabilities = new CapabilityCache(showCapabilities(config.ollamaUrl), (model) =>
    model.startsWith(TURBO_PREFIX) ? (turboProfiles.get(model.slice(TURBO_PREFIX.length))?.ollamaModel ?? model) : model);
  const knowledge = new KnowledgeStore(path.join(config.dataDir, 'knowledge'));
  const memory = new MemoryStore(path.join(config.dataDir, 'memory.json'));
  const embed = createEmbedder(config.ollamaUrl, () => ({ model: store.get().agent.embeddingModel, onCpu: store.get().agent.embedOnCpu }));
  const reindex = new ReindexJobs(knowledge, embed, () => store.get().agent.embeddingModel);
  const autoKnowledge = createAutoKnowledge({ store: knowledge, embed, settings });
  const ensureEmbeddingModel = createEmbeddingModelSelector({
    ollamaUrl: config.ollamaUrl,
    current: () => store.get().agent.embeddingModel,
    select: async (model) => {
      await store.update({ agent: { embeddingModel: model } });
      // Files that were saved without vectors get them now.
      if (reindex.unembeddedCount() > 0) reindex.start('unembedded');
    },
  });
  let docker = false;
  const mcp = new McpManager(new McpStore(path.join(config.dataDir, 'mcp.json')));
  const browser = new BrowserManager();
  const registry = new ToolRegistry({ settings, search: config.search, dockerAvailable: () => docker, knowledge, memory, embed, mcp, browser });
  const projects = new ProjectStore(path.join(config.dataDir, 'projects.json'));
  const sessions = new SessionService({ chats, settings, presets, memory, projects, embed, ollamaUrl: config.ollamaUrl });
  const extractor = new MemoryExtractor({ chats, settings, queue, memory, projects, embed, ollamaUrl: config.ollamaUrl });
  const pin = new PinManager({ ollamaUrl: config.ollamaUrl, queue, pinnedModel: () => store.get().pinnedModel });
  const uploads = new ChatUploads({
    store: knowledge, embed, chats, memory, queue, settings, ollamaUrl: config.ollamaUrl,
    lock: (id) => sessions.lock(id), unlock: (id) => sessions.unlock(id), ensureEmbeddingModel,
  });
  const projectUploads = new ProjectUploads({ store: knowledge, embed, projects, memory, ensureEmbeddingModel });
  return { store, queue, cache, capabilities, knowledge, memory, embed, reindex, autoKnowledge, uploads, projects, projectUploads, ensureEmbeddingModel, registry, browser, mcp, sessions, extractor, pin, detectDocker: async () => { docker = await detectDocker(); } };
}
