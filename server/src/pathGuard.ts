import type { RequestHandler } from 'express';

const API_PREFIX = /^\/(api|v1|agent|admin)(\/|$)/i;
const ODD_SEGMENTS = /\/\/|(^|\/)\.\.?(\/|$)|\\/;

/**
 * Rejects `..`, `//` and backslashes in API paths (also percent-encoded). A path such as /v1/x/../chat/completions
 * must not slip past the routing, the queue and the think gate that look at the exact path.
 */
export const rejectOddPaths: RequestHandler = (req, res, next) => {
  const raw = req.originalUrl.split('?')[0] ?? '';
  if (!API_PREFIX.test(raw)) {
    next();
    return;
  }
  let decoded: string;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    res.status(400).json({ error: 'Bad request path' });
    return;
  }
  if (ODD_SEGMENTS.test(raw) || ODD_SEGMENTS.test(decoded)) {
    res.status(400).json({ error: 'Bad request path' });
    return;
  }
  next();
};
