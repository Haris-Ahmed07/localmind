import express from 'express';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { errorHandler, HttpError } from './errors.js';

const servers: Array<{ close: () => void }> = [];

async function start(): Promise<string> {
  const app = express();
  app.post('/{*splat}', express.json(), (_req, res) => void res.json({ ok: true }));
  app.get('/{*splat}', () => {
    throw new HttpError(400, 'nope');
  });
  app.use(errorHandler);
  const server = app.listen(0, '127.0.0.1');
  servers.push(server);
  await new Promise((resolve) => server.once('listening', resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

afterEach(() => {
  servers.splice(0).forEach((server) => server.close());
});

describe('errorHandler', () => {
  it('keeps { error: string } outside /v1', async () => {
    const base = await start();
    const response = await fetch(`${base}/api/chat`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{bad' });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: 'Invalid request body' });
  });

  it('uses the OpenAI error shape on /v1 for a bad body and an HttpError', async () => {
    const base = await start();
    const bad = await fetch(`${base}/v1/chat/completions`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{bad' });
    expect(await bad.json()).toEqual({ error: { message: 'Invalid request body', type: 'invalid_request_error', param: null, code: null } });
    const thrown = await fetch(`${base}/v1/models`);
    expect(((await thrown.json()) as { error: { message: string } }).error.message).toBe('nope');
  });
});
