import type { IncomingMessage } from 'node:http';
import path from 'node:path';
import { existsSync } from 'node:fs';
import cors from 'cors';
import express, { type Express } from 'express';
import { createAdminRouter } from './admin.js';
import { createSessionFilesRouter } from './agent/filesRouter.js';
import { createProjectsRouter } from './agent/projectsRouter.js';
import { createAgentRouter } from './agent/router.js';
import type { ChatStore } from './chats.js';
import { createAuth } from './auth.js';
import { createCrossSiteGuard } from './crossSite.js';
import type { Config } from './config.js';
import { errorHandler, notFoundHandler } from './errors.js';
import { buildGuide, gatherGuideData, type GuideData } from './guide.js';
import { createCacheMiddleware, createGate, createModelChangeWatcher, createRouterMiddleware, type HarnessMiddlewareDeps } from './harness/middleware.js';
import { createHarnessRuntime, type HarnessRuntime } from './harness/runtime.js';
import { rejectOddPaths } from './pathGuard.js';
import { createProxy } from './proxy.js';
import { PresetStore } from './presets.js';
import { createTurboRouter } from './turbo/router.js';
import type { TurboManager } from './turbo/manager.js';
import type { ProfileStore } from './turbo/profiles.js';
import { RequestLog } from './requestLog.js';
import { createBackupRouter, type BackupService } from './backup/index.js';
import { createMcpRouter } from './mcp/router.js';
import { createHfRouter } from './hf/router.js';
import { createModelsDirRouter } from './modelsDir.js';
import { createLibraryRouter, createPublicShareRouter } from './libraryRouter.js';
import type { PromptStore } from './prompts.js';
import type { ShareStore } from './shares.js';
import { createUsageRouter } from './usage/router.js';
import { createCaRouter } from './caRouter.js';
import { createVoiceRouter, type VoiceDeps } from './voice/router.js';
import type { UsageStore } from './usage/store.js';

const BODY_LIMIT = '50mb';
// Ollama reads JSON whatever the content type is (curl -d sends form-urlencoded), so we do the same.
// Only binary uploads such as /api/blobs stay a raw stream.
const isJsonBody = (req: IncomingMessage): boolean => !req.headers['content-type']?.startsWith('application/octet-stream');
const GUIDE_CACHE_MS = 30_000;
const GUIDE_CONTENT_TYPE = 'text/markdown; charset=utf-8';

export interface AppDeps {
  config: Config;
  presets: PresetStore;
  log: RequestLog;
  chats: ChatStore;
  turbo: TurboManager;
  turboProfiles: ProfileStore;
  webDist: string;
  /** Tests may leave this out. The server builds its own. */
  harness?: HarnessRuntime;
  /** Backup and restore routes. Tests may leave this out. */
  backup?: BackupService;
  /** Usage dashboard routes. Tests may leave this out. */
  usage?: UsageStore;
  /** Saved prompts and shared chat links. Tests may leave these out. */
  library?: { prompts: PromptStore; shares: ShareStore };
  /** Extra Host names this server accepts for changes (ALLOWED_HOSTS). */
  allowedHosts?: string[];
  /** Voice routes (speech to text and text to speech). Tests may leave this out. */
  voice?: VoiceDeps;
  /** The local CA certificate (PEM). The server offers it at /ca.crt so a phone can trust it. */
  caCert?: string;
}

export function createApp({ config, presets, log, chats, turbo, turboProfiles, webDist, harness = createHarnessRuntime(config, chats, presets, turboProfiles), backup, usage, library, allowedHosts = [], voice, caCert }: AppDeps): Express {
  const app = express();
  app.disable('x-powered-by');
  // /API/tags is not /api/tags. The routing, the auth prefixes and the queue all compare exact lowercase paths.
  app.set('case sensitive routing', true);
  app.use(rejectOddPaths);
  app.use(cors({ origin: config.corsOrigins === '*' ? '*' : config.corsOrigins }));

  // The guide holds no secrets (only "auth on/off"), so it stays public.
  // The gather step calls /api/show for each model. Keep its answer for a short time.
  let gathered: { at: number; data: Promise<GuideData> } | null = null;
  const sendGuide: express.RequestHandler = async (_req, res) => {
    if (gathered === null || Date.now() - gathered.at > GUIDE_CACHE_MS) {
      gathered = {
        at: Date.now(),
        data: gatherGuideData({ ollamaUrl: config.ollamaUrl, port: config.port, authEnabled: config.apiKey !== null, presets: {} }),
      };
    }
    const cached = gathered;
    const data = await cached.data.catch((error: unknown) => {
      if (gathered === cached) gathered = null;
      throw error;
    });
    res.type(GUIDE_CONTENT_TYPE).send(buildGuide({ ...data, presets: presets.all() }));
  };
  app.get(['/guide.md', '/llms.txt'], sendGuide);
  // A shared chat link works without the API key. It serves one read-only snapshot by its random id.
  if (library) app.use('/public', createPublicShareRouter(library.shares));

  // The CA certificate is public. A phone downloads it here and installs it as trusted.
  if (caCert) app.use(createCaRouter(caCert));

  const protectedPrefixes = ['/api', '/v1', '/admin', '/agent'];
  app.use(protectedPrefixes, createAuth(config.apiKey));
  app.use(['/admin', '/agent'], createCrossSiteGuard({ apiKey: config.apiKey, extraHosts: allowedHosts }));
  // Before the admin router: that one ends with a 404 handler. The raw zip upload must skip its JSON parser.
  if (backup) app.use('/admin', createBackupRouter(backup));
  if (usage) app.use('/admin', createUsageRouter(usage, config.ollamaUrl));
  if (library) app.use('/admin', createLibraryRouter({ ...library, chats }));
  app.use('/admin', createMcpRouter({ manager: harness.mcp, authEnabled: config.apiKey !== null }));
  app.use('/admin', createHfRouter());
  app.use('/admin', createModelsDirRouter(config.turbo.modelsDir, config.ollamaUrl));
  app.use('/admin', createAdminRouter({
    config, presets, log, chats, turbo, turboProfiles, projects: harness.projects,
    harness: { settings: harness.store, queue: harness.queue, cache: harness.cache, registry: harness.registry, knowledge: harness.knowledge, memory: harness.memory, embed: harness.embed, pin: harness.pin, reindex: harness.reindex, ensureEmbeddingModel: harness.ensureEmbeddingModel },
  }), notFoundHandler);
  const turboRouter = createTurboRouter({
    turbo, profiles: turboProfiles, presets, log, ollamaUrl: config.ollamaUrl, modelsDir: config.turbo.modelsDir,
    routerReady: () => harness.store.get().router.fast !== '',
  });
  const middlewareDeps: HarnessMiddlewareDeps = {
    settings: harness.store.get.bind(harness.store), queue: harness.queue, cache: harness.cache, capabilities: harness.capabilities,
    presets, log, ollamaUrl: config.ollamaUrl,
  };
  const agentRouter = createAgentRouter({
    chats, settings: harness.store.get.bind(harness.store), presets, registry: harness.registry, sessions: harness.sessions,
    capabilities: harness.capabilities, queue: harness.queue, extractor: harness.extractor, log, ollamaUrl: config.ollamaUrl,
    projects: harness.projects, pickMemories: (query, projectId) => harness.sessions.pickMemories(query, projectId), autoKnowledge: harness.autoKnowledge,
  });
  // Order: body, model change watch, router/auto, cache (a hit needs no queue slot), queue and think gate, then the handlers.
  const harnessChain = [
    createModelChangeWatcher(harness.capabilities), createRouterMiddleware(middlewareDeps), createCacheMiddleware(middlewareDeps), createGate(middlewareDeps),
  ];
  // Before the JSON parser: the file is a raw body.
  app.use('/agent', createSessionFilesRouter(harness.uploads));
  if (voice) app.use('/agent', createVoiceRouter(voice));
  app.use('/agent', createProjectsRouter({ projects: harness.projects, chats, uploads: harness.projectUploads }));
  app.use('/agent', express.json({ limit: BODY_LIMIT }), ...harnessChain, agentRouter, notFoundHandler);
  app.use(['/api', '/v1'], express.json({ limit: BODY_LIMIT, type: isJsonBody }), ...harnessChain, turboRouter, createProxy({ ollamaUrl: config.ollamaUrl, presets, log }));

  if (existsSync(path.join(webDist, 'index.html'))) {
    app.use(express.static(webDist));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(webDist, 'index.html'));
    });
  }
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
