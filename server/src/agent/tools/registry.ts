import type { SearchConfig } from '../../config.js';
import type { Embedder } from '../../knowledge/embed.js';
import type { KnowledgeStore } from '../../knowledge/store.js';
import type { MemoryStore } from '../../memory/store.js';
import type { HarnessSettings, ToolName } from '../../harness/settings.js';
import { calculatorTool } from './calculator.js';
import { datetimeTool } from './datetime.js';
import { configuredApiEngines, type ApiEngine } from '../web/apiEngines.js';
import { BrowserManager, type BrowserPort, type BrowserStatus } from '../web/browser.js';
import { createDeepResearchTool } from './deepResearch.js';
import { createFetchUrlTool } from './fetchUrl.js';
import { createMemoryTools, createSearchDocumentsTool } from './knowledgeTools.js';
import type { McpManager } from '../../mcp/manager.js';
import { runCodeTool } from './runCode.js';
import type { Tool } from './types.js';
import { createWebSearchTool } from './webSearch.js';

export interface ToolRegistryDeps {
  settings: () => HarnessSettings;
  search: SearchConfig;
  dockerAvailable: () => boolean;
  knowledge: KnowledgeStore;
  memory: MemoryStore;
  embed: Embedder;
  /** The shared browser. A new lazy one is used when missing. */
  browser?: BrowserPort;
  mcp: Pick<McpManager, 'resolve'>;
}

export interface ToolStatus {
  name: ToolName;
  enabled: boolean;
  /** Why a tool that is switched on cannot run. */
  unavailable: string | null;
}

const webFetch: typeof fetch = (input, init) => fetch(input, init);

export interface WebSearchInfo {
  fast: Array<ApiEngine | 'duckduckgo'>;
  browser: string[];
  browserStatus: BrowserStatus;
}

export class ToolRegistry {
  private readonly tools: Record<ToolName, Tool>;
  private readonly browser: BrowserPort;

  constructor(private readonly deps: ToolRegistryDeps) {
    const browser = deps.browser ?? new BrowserManager();
    this.browser = browser;
    const [memorySave, memorySearch] = createMemoryTools(deps.memory, deps.embed) as [Tool, Tool];
    this.tools = {
      calculator: calculatorTool,
      datetime: datetimeTool,
      web_search: createWebSearchTool(deps.search, { fetch: webFetch, now: Date.now, browser }),
      deep_research: createDeepResearchTool({
        config: deps.search, browser, fetch: webFetch,
        embed: deps.embed, maxPages: () => deps.settings().agent.researchMaxPages,
      }),
      fetch_url: createFetchUrlTool(browser),
      search_documents: createSearchDocumentsTool(deps.knowledge, deps.embed),
      memory_save: memorySave,
      memory_search: memorySearch,
      run_code: runCodeTool,
    };
  }

  private unavailable(name: ToolName): string | null {
    if (name === 'run_code' && !this.deps.dockerAvailable()) return 'Docker was not found';
    if (name === 'search_documents' && this.deps.settings().agent.embeddingModel === '') return 'Set an embedding model';
    return null;
  }

  /** Search engines in the order they are used. The browser engines run when the fast ones fail or give few results. */
  async webSearchInfo(): Promise<WebSearchInfo> {
    const browser = await this.browser.status();
    return { fast: [...configuredApiEngines(this.deps.search), 'duckduckgo'], browser: browser === 'installed' ? ['bing', 'brave-web'] : [], browserStatus: browser };
  }

  status(): ToolStatus[] {
    const enabled = this.deps.settings().agent.tools;
    return (Object.keys(this.tools) as ToolName[]).map((name) => ({ name, enabled: enabled[name], unavailable: this.unavailable(name) }));
  }

  /** Tools that are switched on and can run. With a request list, only those names. MCP tools need a list. */
  resolve(requested?: string[]): Tool[] {
    const usable = this.status().filter((s) => s.enabled && s.unavailable === null).map((s) => s.name);
    const names = requested ? usable.filter((name) => requested.includes(name)) : usable;
    // MCP tools run only when the request names them. A call without a list never starts one.
    return [...names.map((name) => this.tools[name]), ...(requested ? this.deps.mcp.resolve(requested) : [])];
  }
}
