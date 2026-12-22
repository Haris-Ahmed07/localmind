export const MCP_TOOL_PREFIX = 'mcp__';
const MAX_NAME_LENGTH = 64;
const MAX_SERVER_PART = 24;

/** Ollama and most chat templates accept letters, digits, "_" and "-" in a tool name. */
export function sanitizePart(raw: string): string {
  const cleaned = raw.replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '');
  return cleaned === '' ? 'x' : cleaned;
}

export const serverSlug = (serverName: string): string => sanitizePart(serverName).slice(0, MAX_SERVER_PART);

/** `mcp__<server>__<tool>`, at most 64 characters. `taken` holds the names in use. A clash gets a number. */
export function exposedToolName(serverName: string, toolName: string, taken: ReadonlySet<string>): string {
  const head = `${MCP_TOOL_PREFIX}${serverSlug(serverName)}__`;
  const tool = sanitizePart(toolName);
  let candidate = (head + tool).slice(0, MAX_NAME_LENGTH);
  for (let n = 2; taken.has(candidate); n++) {
    const suffix = `_${n}`;
    candidate = (head + tool).slice(0, MAX_NAME_LENGTH - suffix.length) + suffix;
  }
  return candidate;
}
