import { BookOpen, Smartphone, Boxes, Brain, DownloadCloud, FlaskConical, Gauge, HardDrive, ChartColumn, Library, MessageSquareText, Plug, Rocket, ShieldCheck, TerminalSquare, TestTubeDiagonal, type LucideIcon } from 'lucide-react';

export type ToolId =
  | 'models' | 'pull' | 'turbo' | 'playground' | 'tester' | 'knowledge' | 'memory'
  | 'prompts' | 'phone' | 'monitor' | 'usage' | 'harness' | 'mcp' | 'backup' | 'guide' | 'api';

export interface ToolInfo {
  id: ToolId;
  label: string;
  icon: LucideIcon;
  title: string;
  description: string;
}

export interface ToolGroup {
  label: string;
  tools: ToolInfo[];
}

export const TOOL_GROUPS: ToolGroup[] = [
  {
    label: 'Models',
    tools: [
      { id: 'models', label: 'Models', icon: Boxes, title: 'Models', description: 'Installed models, presets and capabilities.' },
      { id: 'pull', label: 'Pull', icon: DownloadCloud, title: 'Pull a model', description: 'Download a model from Ollama or Hugging Face.' },
      { id: 'turbo', label: 'Turbo', icon: Rocket, title: 'Turbo', description: 'Run GGUF models with llama.cpp for more speed.' },
    ],
  },
  {
    label: 'Lab',
    tools: [
      { id: 'playground', label: 'Playground', icon: FlaskConical, title: 'Playground', description: 'Try a model with exact options and see the raw request.' },
      { id: 'tester', label: 'Tester', icon: TestTubeDiagonal, title: 'Tester', description: 'Run test prompts and compare models side by side.' },
    ],
  },
  {
    label: 'Knowledge',
    tools: [
      { id: 'knowledge', label: 'Knowledge', icon: Library, title: 'Knowledge', description: 'Document collections the model can search.' },
      { id: 'prompts', label: 'Prompts', icon: MessageSquareText, title: 'Prompts', description: 'Saved prompts for the / menu, and the chat links you shared.' },
      { id: 'memory', label: 'Memory', icon: Brain, title: 'Memory', description: 'Facts and instructions the model keeps between chats.' },
    ],
  },
  {
    label: 'System',
    tools: [
      { id: 'monitor', label: 'Monitor', icon: Gauge, title: 'Monitor', description: 'GPU, loaded models, queue and recent requests.' },
      { id: 'usage', label: 'Usage', icon: ChartColumn, title: 'Usage', description: 'Tokens, devices and speed over time.' },
      { id: 'harness', label: 'Harness', icon: ShieldCheck, title: 'Harness', description: 'Queue, cache, router and think gate settings.' },
      { id: 'mcp', label: 'MCP', icon: Plug, title: 'MCP servers', description: 'Connect MCP servers to give the model more tools.' },
      { id: 'phone', label: 'Phone', icon: Smartphone, title: 'Phone setup', description: 'Trust this server on a phone, so the live mic works.' },
      { id: 'backup', label: 'Backup', icon: HardDrive, title: 'Backup', description: 'Save and restore chats, presets and knowledge.' },
    ],
  },
  {
    label: 'Docs',
    tools: [
      { id: 'guide', label: 'Guide', icon: BookOpen, title: 'Guide for AI clients', description: 'The guide that other AI clients read to use this server.' },
      { id: 'api', label: 'API', icon: TerminalSquare, title: 'API', description: 'Endpoints and ready-to-copy examples for this server.' },
    ],
  },
];

export const TOOLS: ToolInfo[] = TOOL_GROUPS.flatMap((group) => group.tools);

/** `projectId` is null on the page that makes a new project. */
export type Route = { page: 'chat'; chatId: string | null } | { page: 'tool'; tool: ToolId } | { page: 'project'; projectId: string | null };

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const CHAT_HASH = new RegExp(`^#/chat(?:/(${UUID}))?$`, 'i');
const PROJECT_HASH = new RegExp(`^#/project(?:/(${UUID}))?$`, 'i');

/** Hash routes: #/chat, #/chat/<id>, #/project, #/project/<id>, #/<tool>. An unknown hash, and the old #/history, open a new chat. */
export function parseHash(hash: string): Route {
  const chat = CHAT_HASH.exec(hash);
  if (chat) return { page: 'chat', chatId: chat[1] ?? null };
  const project = PROJECT_HASH.exec(hash);
  if (project) return { page: 'project', projectId: project[1] ?? null };
  const name = hash.replace(/^#\/?/, '').toLowerCase();
  const tool = TOOLS.find((item) => item.id === name);
  return tool ? { page: 'tool', tool: tool.id } : { page: 'chat', chatId: null };
}

export function hashFor(route: Route): string {
  if (route.page === 'tool') return `#/${route.tool}`;
  if (route.page === 'project') return route.projectId ? `#/project/${route.projectId}` : '#/project';
  return route.chatId ? `#/chat/${route.chatId}` : '#/chat';
}
