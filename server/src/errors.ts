import type { ErrorRequestHandler, RequestHandler } from 'express';

export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

interface BodyParserError {
  status: number;
  type: string;
}

function isBodyParserError(error: unknown): error is BodyParserError {
  return (
    typeof error === 'object' &&
    error !== null &&
    'status' in error &&
    typeof error.status === 'number' &&
    'type' in error &&
    typeof error.type === 'string'
  );
}

export const notFoundHandler: RequestHandler = (_req, res) => {
  res.status(404).json({ error: 'Not found' });
};

/** OpenAI clients read error.message, so /v1 gets that shape. Other paths keep { error: string }. */
function errorBody(path: string, message: string): { error: string | { message: string; type: string; param: null; code: null } } {
  return path.startsWith('/v1/') ? { error: { message, type: 'invalid_request_error', param: null, code: null } } : { error: message };
}

export const errorHandler: ErrorRequestHandler = (error: unknown, req, res, next) => {
  if (res.headersSent) {
    next(error);
    return;
  }
  if (error instanceof HttpError) {
    res.status(error.status).json(errorBody(req.originalUrl, error.message));
    return;
  }
  if (isBodyParserError(error)) {
    const message = error.type === 'entity.too.large' ? 'Request body is too large' : 'Invalid request body';
    res.status(error.status).json(errorBody(req.originalUrl, message));
    return;
  }
  console.error('Unhandled error:', error);
  res.status(500).json({ error: 'Internal server error' });
};
