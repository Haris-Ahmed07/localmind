import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { Router, type Request } from 'express';
import { HttpError } from '../errors.js';
import type { RestoreMode } from './apply.js';
import { parseGroups } from './groups.js';
import { downloadName } from './names.js';
import type { BackupService } from './service.js';

const UPLOAD_TYPES = ['application/octet-stream', 'application/zip', 'application/x-zip-compressed'];

function parseMode(raw: unknown): RestoreMode {
  if (raw === undefined || raw === '' || raw === 'merge') return 'merge';
  if (raw === 'replace') return 'replace';
  throw new HttpError(400, 'mode must be "merge" or "replace"');
}

/** Restore may name groups. No value means every group in the backup. */
const restoreGroups = (raw: unknown): ReturnType<typeof parseGroups> => (raw === undefined || raw === '' ? [] : parseGroups(raw));

/** Streams the raw body to a temp file and stops as soon as it passes the limit. */
async function receiveUpload(req: Request, destination: string, maxBytes: number): Promise<void> {
  const type = (req.headers['content-type'] ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
  if (!UPLOAD_TYPES.includes(type)) throw new HttpError(415, 'Send the zip as the raw body with Content-Type application/octet-stream');
  const declared = Number(req.headers['content-length']);
  if (Number.isFinite(declared) && declared > maxBytes) throw new HttpError(413, 'The upload is bigger than BACKUP_MAX_MB');
  let received = 0;
  const limiter = new Transform({
    transform(chunk: Buffer, _encoding, done) {
      received += chunk.length;
      if (received > maxBytes) done(new HttpError(413, 'The upload is bigger than BACKUP_MAX_MB'));
      else done(null, chunk);
    },
  });
  await pipeline(req, limiter, createWriteStream(destination, { flags: 'wx' }));
  if (received === 0) throw new HttpError(400, 'The upload is empty');
}

export function createBackupRouter(service: BackupService): Router {
  const router = Router();

  router.get('/backup', async (req, res) => {
    const groups = parseGroups(req.query.groups);
    await service.withDownload(groups, async (file, size) => {
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Length', size);
      res.setHeader('Content-Disposition', `attachment; filename="${downloadName(new Date())}"`);
      await pipeline(createReadStream(file), res);
    });
  });

  router.get('/backups', async (_req, res) => {
    res.json({ backups: await service.list(), ...(await service.status()) });
  });

  router.post('/backups', async (req, res) => {
    res.status(201).json(await service.createStored('manual', parseGroups(req.query.groups)));
  });

  router.get('/backups/:name', async (req, res) => {
    const file = await service.storedPath(req.params.name);
    res.download(file, req.params.name);
  });

  router.delete('/backups/:name', async (req, res) => {
    await service.remove(req.params.name);
    res.status(204).end();
  });

  router.post('/backups/:name/restore', async (req, res) => {
    const mode = parseMode(req.query.mode);
    const groups = restoreGroups(req.query.groups);
    const result = await service.restore(await service.storedPath(req.params.name), mode, groups);
    res.json(result);
    service.scheduleRestart();
  });

  router.post('/restore', async (req, res) => {
    const mode = parseMode(req.query.mode);
    const groups = restoreGroups(req.query.groups);
    await mkdir(service.uploadDir, { recursive: true });
    const upload = path.join(service.uploadDir, `.upload-${randomUUID()}.tmp`);
    try {
      await receiveUpload(req, upload, service.maxBytes);
      const result = await service.restore(upload, mode, groups);
      res.json(result);
      service.scheduleRestart();
    } finally {
      await rm(upload, { force: true });
    }
  });

  return router;
}

