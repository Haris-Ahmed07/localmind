import { existsSync } from 'node:fs';
import type { Express } from 'express';
import type { Server } from 'node:http';
import https from 'node:https';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BROWSER_MISSING_HINT } from './agent/web/browser.js';
import { createApp } from './app.js';
import { parseAllowedHosts } from './crossSite.js';
import { ChatStore } from './chats.js';
import { createHarnessRuntime } from './harness/runtime.js';
import { applyPendingRestore, BackupService, RESTART_EXIT_CODE } from './backup/index.js';
import { ConfigError, loadBackupConfig, loadConfig, loadHttpsConfig, loadUsageConfig, loadVoiceConfig } from './config.js';
import type { McpManager } from './mcp/manager.js';
import { PromptStore } from './prompts.js';
import { ShareStore } from './shares.js';
import { lanAddresses } from './network.js';
import { installProcessGuards } from './processGuards.js';
import { PresetStore } from './presets.js';
import { TurboManager } from './turbo/manager.js';
import { ProfileStore } from './turbo/profiles.js';
import { RequestLog } from './requestLog.js';
import { ensureTls, type TlsMaterial } from './tls.js';
import { PiperRunner } from './voice/piper.js';
import { WhisperManager } from './voice/whisper.js';
import { UsageStore } from './usage/store.js';

// This file sits in server/src or server/dist, so the project root is two folders up.
const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

function installShutdown(servers: Server[], turbo: TurboManager, whisper: WhisperManager, mcp: McpManager, stopBackground: () => void, saveUsage: () => Promise<void>, closeBrowser: () => Promise<void>): (exitCode: number) => void {
  let closing = false;
  const shutdown = (signal: string, exitCode = 0): void => {
    if (closing) return;
    closing = true;
    console.log(`${signal} received. Stopping.`);
    stopBackground();
    for (const server of servers) {
      server.closeAllConnections();
      server.close();
    }
    Promise.allSettled([turbo.stop(), whisper.stop(), mcp.stop(), saveUsage(), closeBrowser()]).finally(() => process.exit(exitCode));
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  // Closing the start.bat console sends SIGHUP on Windows. SIGBREAK is Ctrl+Break. Both must stop Turbo too.
  process.on('SIGHUP', () => shutdown('SIGHUP'));
  process.on('SIGBREAK', () => shutdown('SIGBREAK'));
  // Last resort. It keeps no llama-server orphan when the process ends in another way.
  process.on('exit', () => {
    turbo.killNow();
    whisper.killNow();
    mcp.killNow();
  });
  return (exitCode) => shutdown('Restore restart', exitCode);
}

/** The local CA and the server certificate. A failure turns HTTPS off but must not stop the plain HTTP server. */
async function loadTls(dir: string): Promise<TlsMaterial | null> {
  try {
    return await ensureTls(dir);
  } catch (error) {
    console.error(`HTTPS is off: ${error instanceof Error ? error.message : String(error)}`);
    return null;
  }
}

function startHttps(app: Express, tls: TlsMaterial, port: number, host: string, httpPort: number): Server {
  const secure = https.createServer({ key: tls.key, cert: tls.cert }, app);
  secure.on('error', (error: NodeJS.ErrnoException) => console.error(`Cannot start HTTPS on port ${port}: ${error.message}`));
  secure.listen(port, host, () => {
    console.log('HTTPS (the live mic on a phone needs it):');
    for (const ip of lanAddresses()) console.log(`  https://${ip}:${port}`);
    console.log(`  Phone setup: install http://<this PC>:${httpPort}/ca.crt once (see the Phone tab).`);
  });
  return secure;
}

async function main(): Promise<void> {
  installProcessGuards();
  const envFile = path.join(projectRoot, '.env');
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  const config = loadConfig(process.env, projectRoot);
  const backupSettings = loadBackupConfig(process.env, projectRoot);
  // A staged restore must land before any store reads its file.
  const restore = await applyPendingRestore({ dataDir: config.dataDir, backupDir: backupSettings.dir, maxBytes: backupSettings.maxMb * 1024 * 1024 });
  if (restore === 'failed') {
    console.error('Restore FAILED and the rollback failed too. The data folder may be damaged. Fix it by hand (see the message above), then start again.');
    process.exit(1);
  }

  const presets = new PresetStore(path.join(config.dataDir, 'presets.json'));
  const chats = new ChatStore(path.join(config.dataDir, 'chats'));
  const turboProfiles = new ProfileStore(path.join(config.dataDir, 'turbo.json'));
  const turbo = new TurboManager(config.turbo, turboProfiles, config.ollamaUrl);
  const harness = createHarnessRuntime(config, chats, presets, turboProfiles);
  let restart = (): void => process.exit(RESTART_EXIT_CODE);
  const backup = new BackupService({
    settings: backupSettings, dataDir: config.dataDir, onRestart: () => restart(),
    isIdle: () => {
      const queue = harness.queue.snapshot();
      return queue.running.length === 0 && queue.waiting.length === 0;
    },
  });
  const log = new RequestLog();
  const usage = new UsageStore(path.join(config.dataDir, 'usage'), loadUsageConfig(process.env).keepDays);
  log.subscribe((entry) => usage.record(entry));
  const library = { prompts: new PromptStore(path.join(config.dataDir, 'prompts.json')), shares: new ShareStore(path.join(config.dataDir, 'shares')) };
  const voiceConfig = loadVoiceConfig(process.env, projectRoot);
  const httpsConfig = loadHttpsConfig(process.env, config.dataDir, config.port);
  const whisper = new WhisperManager(voiceConfig);
  const tls = httpsConfig.port === null ? null : await loadTls(httpsConfig.dir);
  // The status must not promise HTTPS when the certificate failed.
  const voice = { config: voiceConfig, https: tls === null ? { ...httpsConfig, port: null } : httpsConfig, httpPort: config.port, whisper, piper: new PiperRunner(voiceConfig) };
  const app = createApp({ config, presets, log, chats, turbo, turboProfiles, harness, backup, usage, library, allowedHosts: parseAllowedHosts(process.env.ALLOWED_HOSTS), webDist: path.join(projectRoot, 'web', 'dist'), voice, caCert: tls?.caCert });

  const server = app.listen(config.port, config.host, () => {
    console.log(`LocalMind listens on ${config.host}:${config.port}`);
    console.log(`Ollama: ${config.ollamaUrl}`);
    console.log(`Auth: ${config.apiKey === null ? 'off' : 'on'}`);
    console.log(`Turbo (llama.cpp): ${config.turbo.serverPath ?? 'off'}`);
    harness.pin.start();
    console.log('Use one of these URLs on other devices:');
    for (const ip of lanAddresses()) console.log(`  http://${ip}:${config.port}`);
    console.log(`  http://localhost:${config.port} (this PC)`);
    backup.scheduler.start();
  });
  const servers = [server];
  if (httpsConfig.port !== null && tls !== null) servers.push(startHttps(app, tls, httpsConfig.port, config.host, config.port));
  const exitWith = installShutdown(servers, turbo, whisper, harness.mcp, () => harness.pin.stop(), () => usage.flush(), () => harness.browser.close());
  restart = () => exitWith(RESTART_EXIT_CODE);
  harness.mcp.start();
  void harness.detectDocker();
  void harness.browser.status().then((status) => {
    if (status === 'missing') console.warn(`Browser search is off. ${BROWSER_MISSING_HINT}`);
  });
  void harness.ensureEmbeddingModel().catch((error: unknown) => console.warn('Embedding model check failed:', error instanceof Error ? error.message : error));
  server.on('error', (error: NodeJS.ErrnoException) => {
    console.error(`Cannot start the server: ${error.message}`);
    process.exit(1);
  });
}

try {
  await main();
} catch (error) {
  const reason = error instanceof Error ? error.message : String(error);
  console.error(error instanceof ConfigError ? `Config error: ${reason}` : `Startup error: ${reason}`);
  process.exit(1);
}
