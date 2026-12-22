import { Router } from 'express';
import { HttpError } from '../errors.js';
import { HfQuantClient } from './client.js';
import { parseHfRepo } from './names.js';

export function createHfRouter(client: HfQuantClient = new HfQuantClient()): Router {
  const router = Router();

  router.get('/hf/quants', async (req, res) => {
    const raw = req.query.repo;
    const repo = typeof raw === 'string' ? parseHfRepo(raw) : null;
    if (repo === null) throw new HttpError(400, 'repo must look like user/repo or hf.co/user/repo');
    res.json({ repo: `${repo.owner}/${repo.repo}`, quants: await client.quants(repo) });
  });

  return router;
}
