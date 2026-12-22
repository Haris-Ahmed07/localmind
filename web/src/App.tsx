import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { ChatPage } from './chat/ChatPage.js';
import type { ChatMove } from './chat/useChatSession.js';
import { useChats } from './chat/useChats.js';
import { apiJson, setUnauthorizedHandler } from './lib/api.js';
import type { ServerInfo } from './lib/types.js';
import type { Project } from './lib/projectApi.js';
import { ProjectPage } from './projects/ProjectPage.js';
import { useProjects } from './projects/useProjects.js';
import { PageHeader } from './shell/PageHeader.js';
import { TOOLS, type ToolId } from './shell/routes.js';
import { Sidebar } from './shell/Sidebar.js';
import { useRoute } from './shell/useRoute.js';
import { KeyPrompt } from './tabs/KeyPrompt.js';
import { useTheme } from './theme.js';
import { ToastProvider } from './ui/Toast.js';
import { TooltipProvider } from './ui/Tooltip.js';

// Tool pages load on demand, so the chat opens fast.
const ApiTab = lazy(() => import('./tabs/ApiTab.js').then((m) => ({ default: m.ApiTab })));
const PhoneTab = lazy(() => import('./tabs/PhoneTab.js').then((m) => ({ default: m.PhoneTab })));
const BackupTab = lazy(() => import('./tabs/BackupTab.js').then((m) => ({ default: m.BackupTab })));
const GuideTab = lazy(() => import('./tabs/GuideTab.js').then((m) => ({ default: m.GuideTab })));
const HarnessTab = lazy(() => import('./tabs/HarnessTab.js').then((m) => ({ default: m.HarnessTab })));
const KnowledgeTab = lazy(() => import('./tabs/KnowledgeTab.js').then((m) => ({ default: m.KnowledgeTab })));
const MemoryTab = lazy(() => import('./tabs/MemoryTab.js').then((m) => ({ default: m.MemoryTab })));
const McpPage = lazy(() => import('./pages/mcp/McpPage.js').then((m) => ({ default: m.McpPage })));
const ModelsTab = lazy(() => import('./pages/model-hub/ModelsTab.js').then((m) => ({ default: m.ModelsTab })));
const MonitorTab = lazy(() => import('./tabs/MonitorTab.js').then((m) => ({ default: m.MonitorTab })));
const PlaygroundTab = lazy(() => import('./tabs/PlaygroundTab.js').then((m) => ({ default: m.PlaygroundTab })));
const PromptsPage = lazy(() => import('./prompts/PromptsPage.js').then((m) => ({ default: m.PromptsPage })));
const PullTab = lazy(() => import('./pages/model-hub/PullTab.js').then((m) => ({ default: m.PullTab })));
const TesterTab = lazy(() => import('./tabs/TesterTab.js').then((m) => ({ default: m.TesterTab })));
const TurboTab = lazy(() => import('./pages/model-hub/TurboTab.js').then((m) => ({ default: m.TurboTab })));
const UsageTab = lazy(() => import('./tabs/UsageTab.js').then((m) => ({ default: m.UsageTab })));

const DESKTOP_QUERY = '(min-width: 768px)';
// A tablet starts with the sidebar closed, so the chat keeps a comfortable width.
const WIDE_QUERY = '(min-width: 1024px)';
const SIDEBAR_KEY = 'aiServer.sidebar';

const isDesktop = (): boolean => window.matchMedia(DESKTOP_QUERY).matches;

function initialSidebar(): boolean {
  if (!isDesktop()) return false;
  const saved = localStorage.getItem(SIDEBAR_KEY);
  return saved === null ? window.matchMedia(WIDE_QUERY).matches : saved === 'open';
}

export function App() {
  const { route, chatId, navigate } = useRoute();
  const chats = useChats();
  const projects = useProjects();
  const { reload: reloadChats } = chats;
  const { reload: reloadProjects } = projects;
  const { preference, setPreference } = useTheme();
  const [sidebarOpen, setSidebarOpenState] = useState(initialSidebar);
  const [needKey, setNeedKey] = useState(false);
  // Changing this number remounts the tool pages, so they load fresh data.
  const [refreshKey, setRefreshKey] = useState(0);
  const [newChatRequest, setNewChatRequest] = useState<{ token: number; projectId: string | null }>({ token: 0, projectId: null });
  const [move, setMove] = useState<ChatMove | null>(null);
  const [playgroundChat, setPlaygroundChat] = useState<string | null>(null);
  const [info, setInfo] = useState<ServerInfo | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const refresh = useCallback(() => setRefreshKey((n) => n + 1), []);

  const setSidebarOpen = useCallback((open: boolean): void => {
    setSidebarOpenState(open);
    if (isDesktop()) localStorage.setItem(SIDEBAR_KEY, open ? 'open' : 'closed');
  }, []);
  // On a phone the sidebar is a drawer. It closes after the user picks something.
  const closeDrawer = useCallback((): void => {
    if (!isDesktop()) setSidebarOpenState(false);
  }, []);

  const startChat = useCallback((projectId: string | null): void => {
    navigate({ page: 'chat', chatId: null });
    setNewChatRequest((old) => ({ token: old.token + 1, projectId }));
    closeDrawer();
  }, [navigate, closeDrawer]);
  const newChat = useCallback((): void => startChat(null), [startChat]);

  const openProject = useCallback((projectId: string | null): void => {
    navigate({ page: 'project', projectId });
    closeDrawer();
  }, [navigate, closeDrawer]);

  // A chat was saved or moved. The counts of the projects change too.
  const savedChat = useCallback((): void => {
    reloadChats();
    reloadProjects();
  }, [reloadChats, reloadProjects]);

  const projectSaved = useCallback((project: Project): void => {
    reloadProjects();
    openProject(project.id);
  }, [reloadProjects, openProject]);

  // The chats of the deleted project were moved out or deleted. The open chat may be gone, so a new chat opens.
  const projectDeleted = useCallback((): void => {
    savedChat();
    newChat();
  }, [savedChat, newChat]);

  const openTool = useCallback((tool: ToolId): void => {
    navigate({ page: 'tool', tool });
    closeDrawer();
  }, [navigate, closeDrawer]);

  useEffect(() => {
    setUnauthorizedHandler(() => setNeedKey(true));
    return () => setUnauthorizedHandler(null);
  }, []);

  useEffect(() => {
    apiJson<ServerInfo>('/admin/info').then(setInfo, () => setInfo(null));
  }, [refreshKey]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.ctrlKey && event.shiftKey && event.key.toLowerCase() === 'o') {
        event.preventDefault();
        newChat();
      } else if (event.ctrlKey && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setSidebarOpen(true);
        // The sidebar is inert while it is closed, so focus after it opens.
        setTimeout(() => searchRef.current?.focus(), 30);
      } else if (event.key === 'Escape' && !isDesktop()) {
        closeDrawer();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [newChat, setSidebarOpen, closeDrawer]);

  const tool = route.page === 'tool' ? TOOLS.find((item) => item.id === route.tool) : undefined;

  return (
    <TooltipProvider delayDuration={350}>
      <ToastProvider>
      <div className="shell-bg flex h-dvh overflow-hidden text-fg">
        <Sidebar
          route={route}
          chatId={chatId}
          chats={chats}
          projects={projects}
          info={info}
          open={sidebarOpen}
          onClose={() => setSidebarOpen(false)}
          onNewChat={newChat}
          onOpenChat={(id) => {
            navigate({ page: 'chat', chatId: id });
            closeDrawer();
          }}
          onDeleted={(id) => {
            if (id === '*' || id === chatId) newChat();
          }}
          onOpenProject={openProject}
          onNewProject={() => openProject(null)}
          onMoved={(chatId, projectId) => {
            setMove({ chatId, projectId });
            savedChat();
          }}
          onTool={openTool}
          theme={preference}
          onTheme={setPreference}
          searchRef={searchRef}
        />
        <div id="main" className="relative z-[1] flex min-w-0 flex-1 flex-col">
          {/* The chat stays mounted behind the tool pages, so a running reply is not lost. */}
          <div className={route.page === 'chat' ? 'flex min-h-0 flex-1 flex-col' : 'hidden'}>
            <ChatPage
              chatId={chatId}
              onChatId={(id) => navigate({ page: 'chat', chatId: id })}
              onSaved={savedChat}
              onPull={() => openTool('pull')}
              sidebarOpen={sidebarOpen}
              onOpenSidebar={() => setSidebarOpen(true)}
              newChat={newChatRequest}
              projects={projects.items}
              move={move}
              onOpenProject={openProject}
            />
          </div>
          {route.page === 'project' && (
            <div className="scroll-soft min-h-0 flex-1 overflow-y-auto">
              <ProjectPage
                projectId={route.projectId}
                projects={projects}
                sidebarOpen={sidebarOpen}
                onOpenSidebar={() => setSidebarOpen(true)}
                onSaved={projectSaved}
                onDeleted={projectDeleted}
                onNewChat={startChat}
                onOpenChat={(id) => {
                  navigate({ page: 'chat', chatId: id });
                  closeDrawer();
                }}
              />
            </div>
          )}
          {tool && (
            <div key={`${tool.id}-${refreshKey}`} className="scroll-soft min-h-0 flex-1 overflow-y-auto">
              <PageHeader title={tool.title} description={tool.description} sidebarOpen={sidebarOpen} onOpenSidebar={() => setSidebarOpen(true)} />
              <div className="mx-auto w-full max-w-[1200px] px-4 pb-16 md:px-8">
                <Suspense fallback={<p className="text-sm text-subtle" role="status">Loading…</p>}>
                {tool.id === 'models' && <ModelsTab />}
                {tool.id === 'pull' && <PullTab onPulled={refresh} />}
                {tool.id === 'turbo' && <TurboTab />}
                {tool.id === 'playground' && (
                  <PlaygroundTab
                    info={info}
                    chatId={playgroundChat}
                    onChatId={(id) => {
                      setPlaygroundChat(id);
                      chats.reload();
                    }}
                  />
                )}
                {tool.id === 'tester' && <TesterTab />}
                {tool.id === 'knowledge' && <KnowledgeTab />}
                {tool.id === 'memory' && <MemoryTab />}
                {tool.id === 'prompts' && <PromptsPage />}
                {tool.id === 'monitor' && <MonitorTab />}
                {tool.id === 'usage' && <UsageTab />}
                {tool.id === 'harness' && <HarnessTab />}
                {tool.id === 'mcp' && <McpPage />}
                {tool.id === 'phone' && <PhoneTab />}
                {tool.id === 'backup' && <BackupTab />}
                {tool.id === 'guide' && <GuideTab info={info} />}
                {tool.id === 'api' && <ApiTab info={info} />}
                </Suspense>
              </div>
            </div>
          )}
        </div>
        {needKey && (
          <KeyPrompt
            onSaved={() => {
              setNeedKey(false);
              refresh();
            }}
          />
        )}
      </div>
      </ToastProvider>
    </TooltipProvider>
  );
}
