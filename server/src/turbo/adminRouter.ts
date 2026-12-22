import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { Router } from 'express';
import type { TurboConfig } from '../config.js';
import { HttpError } from '../errors.js';
import type { TurboManager } from './manager.js';
import type { ProfileStore } from './profiles.js';
import { validateAlias, validateProfile } from './profiles.js';

const VERSION_TIMEOUT_MS = 5000;

function readVersion(serverPath: string): Promise<string | null> {
  return new Promise((resolve) => {
    // llama-server prints its version to stderr, so both streams are read.
    execFile(serverPath, ['--version'], { timeout: VERSION_TIMEOUT_MS, windowsHide: true }, (error, stdout, stderr) => {
      const text = `${stdout}\n${stderr}`.trim();
      resolve(text === '' && error ? null : text.split('\n').slice(0, 5).join('\n'));
    });
  });
}

export function createTurboAdminRouter(config: TurboConfig, manager: TurboManager, profiles: ProfileStore): Router {
  const router = Router();

  router.get('/check', async (_req, res) => {
    const serverPath = config.serverPath;
    const exists = serverPath !== null && existsSync(serverPath);
    res.json({
      configured: serverPath !== null,
      path: serverPath,
      exists,
      version: exists && serverPath !== null ? await readVersion(serverPath) : null,
      modelsDir: config.modelsDir,
      modelsDirExists: existsSync(config.modelsDir),
      port: config.port,
      idleMinutes: config.idleMinutes,
    });
  });

  router.get('/profiles', (_req, res) => {
    res.json(profiles.all());
  });

  router.put('/profiles/:alias', async (req, res) => {
    const alias = validateAlias(req.params.alias);
    const profile = validateProfile(req.body);
    await profiles.set(alias, profile);
    res.json(profile);
  });

  router.delete('/profiles/:alias', async (req, res) => {
    const alias = validateAlias(req.params.alias);
    if (manager.status().alias === alias && manager.status().state !== 'stopped') await manager.stop();
    if (!(await profiles.remove(alias))) throw new HttpError(404, `No turbo profile "${alias}"`);
    res.status(204).end();
  });

  router.get('/status', (_req, res) => {
    res.json(manager.status());
  });

  router.post('/start/:alias', async (req, res) => {
    // An explicit start by the user skips the crash cooldown.
    await manager.ensure(validateAlias(req.params.alias), true);
    res.json(manager.status());
  });

  router.post('/stop', async (_req, res) => {
    await manager.stop();
    res.json(manager.status());
  });

  return router;
}
