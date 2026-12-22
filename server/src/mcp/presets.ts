export interface McpPreset {
  id: string;
  label: string;
  description: string;
  /** What must be installed: Node.js gives `npx`, uv gives `uvx`. */
  requires: 'node' | 'uv';
  /** The server takes a folder as its last argument. The dashboard asks for it and adds it to `args`. */
  needsFolder: boolean;
  command: string;
  args: string[];
  /** Where the package is published. */
  package: string;
}

// Free servers that need no API key. Package names checked on npm and PyPI.
// The fetch and time servers are Python packages on PyPI. The npm name "mcp-server-fetch" is a security placeholder, so never use npx for them.
export const MCP_PRESETS: readonly McpPreset[] = [
  {
    id: 'filesystem', label: 'Filesystem', description: 'Read and write files in one folder that you choose.', requires: 'node', needsFolder: true,
    command: 'npx', args: ['-y', '@modelcontextprotocol/server-filesystem'], package: 'npm: @modelcontextprotocol/server-filesystem',
  },
  {
    id: 'fetch', label: 'Fetch', description: 'Read a web page and turn it into text.', requires: 'uv', needsFolder: false,
    command: 'uvx', args: ['mcp-server-fetch'], package: 'PyPI: mcp-server-fetch',
  },
  {
    id: 'time', label: 'Time', description: 'Current time and time zone conversion.', requires: 'uv', needsFolder: false,
    command: 'uvx', args: ['mcp-server-time'], package: 'PyPI: mcp-server-time',
  },
  {
    id: 'sequential-thinking', label: 'Sequential thinking', description: 'Step by step problem solving with revisions.', requires: 'node', needsFolder: false,
    command: 'npx', args: ['-y', '@modelcontextprotocol/server-sequential-thinking'], package: 'npm: @modelcontextprotocol/server-sequential-thinking',
  },
  {
    id: 'memory', label: 'Memory', description: 'A small knowledge graph that keeps facts between chats.', requires: 'node', needsFolder: false,
    command: 'npx', args: ['-y', '@modelcontextprotocol/server-memory'], package: 'npm: @modelcontextprotocol/server-memory',
  },
];
