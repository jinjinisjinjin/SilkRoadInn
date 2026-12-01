import { MAX_BODY_BYTES, failure } from './contract.mjs';

export function createHttpHandler({ service, authenticate, allowedOrigins = [] }) {
  const origins = new Set(allowedOrigins);
  if (origins.has('*') || !service?.read || !service.write || typeof authenticate !== 'function') {
    throw failure('CONFIG_REQUIRED', 500);
  }
  return async function handle({ method, path, headers = {}, body = '' }) {
    const h = Object.fromEntries(Object.entries(headers).map(([key, value]) => [key.toLowerCase(), value]));
    const responseHeaders = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff', Vary: 'Origin' };
    const reply = (status, value) => ({ statusCode: status, headers: responseHeaders,
      body: value === undefined ? '' : JSON.stringify(value), isBase64Encoded: false });
    try {
      if (h.origin) {
        if (!origins.has(h.origin)) throw failure('ORIGIN_DENIED', 403);
        responseHeaders['Access-Control-Allow-Origin'] = h.origin;
      }
      if (!['/game-save', '/account'].includes(path)) return reply(404, { error: 'NOT_FOUND' });
      if (method === 'OPTIONS') {
        responseHeaders['Access-Control-Allow-Methods'] = 'GET, PUT, OPTIONS';
        responseHeaders['Access-Control-Allow-Headers'] = 'Authorization, Content-Type';
        responseHeaders['Access-Control-Max-Age'] = '600';
        return reply(204);
      }
      if (!['GET', 'PUT'].includes(method)) {
        responseHeaders.Allow = 'GET, PUT, OPTIONS';
        return reply(405, { error: 'METHOD_NOT_ALLOWED' });
      }
      const match = typeof h.authorization === 'string' && /^Bearer ([^\s]{1,8192})$/.exec(h.authorization);
      if (!match) throw failure('AUTH_REQUIRED', 401);
      const accountId = await authenticate(match[1]);
      if (!accountId) throw failure('AUTH_REQUIRED', 401);
      if (path === '/account') return method === 'GET' ? reply(200, { accountId }) : reply(405, { error: 'METHOD_NOT_ALLOWED' });
      if (method === 'GET') {
        const document = await service.read(accountId);
        return document ? reply(200, document) : reply(404, { error: 'SAVE_NOT_FOUND' });
      }
      if (!/^application\/json(?:\s*;|$)/i.test(h['content-type'] ?? '')) throw failure('JSON_REQUIRED', 415);
      if (typeof body !== 'string' || Buffer.byteLength(body) > MAX_BODY_BYTES) throw failure('BODY_TOO_LARGE', 413);
      let operation;
      try { operation = JSON.parse(body); } catch { throw failure('INVALID_JSON'); }
      return reply(200, await service.write(accountId, operation));
    } catch (cause) {
      // Do not return SDK errors, database contents, tokens or stack traces.
      const known = Number.isInteger(cause?.status) && cause.status >= 400 && cause.status <= 599;
      return reply(known ? cause.status : 503, { error: known ? cause.code : 'SERVICE_UNAVAILABLE' });
    }
  };
}

export function createNodeListener(handler) {
  return async (request, response) => {
    let body = '', size = 0;
    try {
      const chunks = [];
      for await (const chunk of request) {
        size += chunk.length;
        if (size > MAX_BODY_BYTES) {
          response.writeHead(413, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
          response.end('{"error":"BODY_TOO_LARGE"}');
          request.resume();
          return;
        }
        chunks.push(chunk);
      }
      body = Buffer.concat(chunks).toString('utf8');
      const result = await handler({ method: request.method,
        path: new URL(request.url, 'http://localhost').pathname, headers: request.headers, body });
      response.writeHead(result.statusCode, result.headers); response.end(result.body);
    } catch {
      if (!response.headersSent) response.writeHead(503, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      response.end('{"error":"SERVICE_UNAVAILABLE"}');
    }
  };
}
