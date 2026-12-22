import express, { Router } from 'express';
import { HttpError } from '../errors.js';
import { isChatId } from '../chats.js';
import type { ChatUploads } from '../knowledge/chatUpload.js';
import { MAX_UPLOAD_BYTES } from '../knowledge/extract.js';

/**
 * POST /agent/sessions/:id/files?filename=a.pdf. The file is the raw body, so no multipart parser is needed.
 * This router is mounted before the JSON parser of /agent, so a .json file is not parsed as a request body.
 */
export function createSessionFilesRouter(uploads: ChatUploads): Router {
  const router = Router();
  router.post('/sessions/:id/files', express.raw({ type: () => true, limit: MAX_UPLOAD_BYTES }), async (req, res) => {
    if (!isChatId(req.params.id)) throw new HttpError(400, 'Session id must be a UUID');
    const filename = typeof req.query.filename === 'string' ? req.query.filename : '';
    const { result } = await uploads.upload(req.params.id, filename, Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0));
    res.status(201).json(result);
  });
  return router;
}
