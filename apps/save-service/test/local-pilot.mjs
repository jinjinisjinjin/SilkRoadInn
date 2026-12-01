// Loopback-only browser integration fixture. Never bundle or deploy this file.
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile, rename, open } from 'node:fs/promises';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import { createSaveService, hash } from '../src/contract.mjs';
import { createHttpHandler } from '../src/http.mjs';
import { createCloudBaseAuthenticator } from '../src/cloudbase-auth.mjs';

const output = resolve(process.argv[2]); await mkdir(output, { recursive: true });
const vault = { exports: {} };
runInNewContext(await readFile(new URL('../../../game/playable-v0.1/save-vault.js', import.meta.url), 'utf8'), { module: vault, TextEncoder });
let state = { saves: {}, operations: {} }, tail = Promise.resolve(), readyEndpoint;
try { state = JSON.parse(await readFile(resolve(output, 'local-server-data.json'), 'utf8')); } catch (cause) { if (cause.code !== 'ENOENT') throw cause; }
const clone = value => value == null ? value : structuredClone(value);
async function persist(next) {
  const temporary = resolve(output, 'local-server-data.tmp'), final = resolve(output, 'local-server-data.json');
  await writeFile(temporary, JSON.stringify(next));
  const file = await open(temporary, 'r+'); try { await file.sync(); } finally { await file.close(); }
  await rename(temporary, final); state = next;
}
const repository = {
  read: async key => clone(state.saves[key] ?? null),
  transaction(accountKey, operationKey, callback) {
    const task = tail.then(async () => {
      const next = clone(state);
      const result = await callback({ readSave: async () => clone(next.saves[accountKey] ?? null),
        readOperation: async () => clone(next.operations[operationKey] ?? null),
        writeSave: async value => { next.saves[accountKey] = clone(value); },
        writeOperation: async value => { next.operations[operationKey] = clone(value); } });
      await persist(next); return result;
    });
    tail = task.catch(() => {}); return task;
  },
};
const tokens = new Map(), refresh = new Map(), log = [], control = randomUUID();
const service = createSaveService({ repository, inspectSnapshot: vault.exports.inspect });
const authenticate = createCloudBaseAuthenticator({
  identityEndpoint: 'https://sri-cloud-local-pilot.api.tcloudbasegateway.com/auth/v1/user/me',
  allowedUserIds: ['pilot-a', 'pilot-b'],
  fetchImpl: (url, options) => fetch(readyEndpoint + '/auth/v1/user/me', options),
});
const handler = createHttpHandler({ service, authenticate, allowedOrigins: ['http://127.0.0.1:4199'] });
function mint(accountId) {
  const accessToken = 'access-' + randomUUID(), refreshToken = 'refresh-' + randomUUID();
  tokens.set(accessToken, accountId); refresh.set(refreshToken, accountId);
  return { token_type: 'Bearer', sub: accountId, access_token: accessToken, refresh_token: refreshToken, expires_in: 7200 };
}
const server = createServer(async (request, response) => {
  const path = new URL(request.url, 'http://localhost').pathname;
  const reply = (status, value) => { response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); response.end(JSON.stringify(value)); };
  try {
    const chunks = []; let size = 0;
    for await (const chunk of request) { size += chunk.length; if (size > 3 * 1024 * 1024) return reply(413, {}); chunks.push(chunk); }
    const body = Buffer.concat(chunks).toString('utf8');
    if (path.startsWith('/__control/')) {
      if (request.headers['x-local-test-secret'] !== control) return reply(403, {});
      if (path === '/__control/state') return reply(200, { state, log });
      if (path === '/__control/seed' && request.method === 'POST') {
        const { accountId, document } = JSON.parse(body);
        if (!['pilot-a', 'pilot-b'].includes(accountId) || !vault.exports.inspect(JSON.stringify(document.payload))) return reply(400, {});
        await tail; const next = clone(state); next.saves[hash(accountId)] = document; await persist(next); return reply(200, { seeded: true });
      }
      return reply(404, {});
    }
    const token = request.headers.authorization?.replace(/^Bearer /, '');
    if (path === '/auth/v1/user/me') {
      const accountId = tokens.get(token); return reply(accountId ? 200 : 401, accountId ? { status: 'ACTIVE', sub: accountId } : { error: 'invalid_token' });
    }
    if (path === '/auth/v1/signin' && request.method === 'POST') {
      const { username, password } = JSON.parse(body);
      if (!['pilot-a', 'pilot-b'].includes(username) || password !== 'browser-test-only') return reply(401, { error: 'invalid_credentials' });
      log.push({ method: 'POST', path, accountId: username }); return reply(200, mint(username));
    }
    if (path === '/auth/v1/token' && request.method === 'POST') {
      const operation = JSON.parse(body), accountId = refresh.get(operation.refresh_token);
      if (operation.grant_type !== 'refresh_token' || !accountId) return reply(401, { error: 'invalid_grant' });
      refresh.delete(operation.refresh_token); log.push({ method: 'POST', path, accountId }); return reply(200, mint(accountId));
    }
    if (path.startsWith('/api/')) {
      const result = await handler({ method: request.method, path: path.slice(4), headers: request.headers, body });
      log.push({ method: request.method, path, accountId: tokens.get(token) ?? null, status: result.statusCode,
        revision: result.statusCode === 200 && path.endsWith('game-save') ? JSON.parse(result.body).revision : null });
      response.writeHead(result.statusCode, result.headers); response.end(result.body); return;
    }
    reply(404, {});
  } catch { reply(500, { error: 'LOCAL_FIXTURE_FAILED' }); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
readyEndpoint = `http://127.0.0.1:${server.address().port}`;
await writeFile(resolve(output, 'local-server.json'), JSON.stringify({ endpoint: readyEndpoint, control,
  provider: 'local HTTP simulation, not a deployed CloudBase environment' }, null, 2));
console.log(`Local pilot fixture ready on ${readyEndpoint}; no real cloud connected.`);
process.on('SIGTERM', () => { server.closeAllConnections(); server.close(() => process.exit(0)); });
