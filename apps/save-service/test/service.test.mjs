import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { createSaveService, hash } from '../src/contract.mjs';
import { createHttpHandler, createNodeListener } from '../src/http.mjs';
import { createCloudBaseAuthenticator } from '../src/cloudbase-auth.mjs';

const vault = { exports: {} };
runInNewContext(readFileSync(new URL('../../../game/playable-v0.1/save-vault.js', import.meta.url), 'utf8'),
  { module: vault, TextEncoder });
const inspectSnapshot = raw => {
  const value = vault.exports.inspect(raw);
  return value ? JSON.parse(JSON.stringify(value)) : null;
};
const clone = value => value == null ? value : structuredClone(value);
const fixture = { board: ['gen_mill_01', 'hubing_02_lubing', null], coins: 7, gems: 36, stamina: 99,
  completedOrders: 4, generationCount: 20, rewardItems: [{ itemId: 'material_mill_01', quantity: 2 }],
  bag: [null], giftPacks: [], completedOrderIds: ['order_001_guard_lubing'],
  claimedGeneratorProgressRewards: ['mill:lv2'], pendingGeneratorProgressGifts: [],
  weeklyCheckinRewardReceipts: { 'round:day1': true }, storyFlags: { materialMergeLearned: true },
  renovationChoices: { tutorial_complete: 'completed' }, repairProgress: { tutorial_complete: { completedParts: [0, 1] } } };
let sequence = 0;
const operation = (baseRevision = 0, payload = fixture) => ({ schemaVersion: 1, baseRevision,
  operationId: `test-operation-${String(++sequence).padStart(8, '0')}`, clientVersion: 'service-test', payload: clone(payload) });

// Transactional test repository, not a substitute for the real CloudBase DB
// acceptance. Staged writes become visible only when the callback succeeds.
function repository() {
  let state = { saves: new Map(), operations: new Map() }, tail = Promise.resolve();
  let failCommit = false;
  return {
    read: async key => clone(state.saves.get(key) ?? null),
    failNextCommit() { failCommit = true; },
    transaction(accountKey, operationKey, callback) {
      const task = tail.then(async () => {
        const next = { saves: new Map(state.saves), operations: new Map(state.operations) };
        const result = await callback({ readSave: async () => clone(next.saves.get(accountKey) ?? null),
          readOperation: async () => clone(next.operations.get(operationKey) ?? null),
          writeSave: async value => { next.saves.set(accountKey, clone(value)); },
          writeOperation: async value => { next.operations.set(operationKey, clone(value)); } });
        if (failCommit) { failCommit = false; throw Error('injected database failure'); }
        state = next; return clone(result);
      });
      tail = task.catch(() => {}); return task;
    },
    operationCount: () => state.operations.size,
  };
}
function setup() {
  const store = repository();
  const service = createSaveService({ repository: store, inspectSnapshot });
  return { store, service };
}

test('whole snapshot and reward receipts survive retry and later saves', async () => {
  const { service, store } = setup(), first = operation();
  const saved = await service.write('account-a', first);
  assert.deepEqual(saved.payload, fixture);
  assert.equal(saved.revision, 1);
  await service.write('account-a', operation(1, { ...fixture, coins: 0, gems: 30, completedOrders: 5 }));
  assert.deepEqual(await service.write('account-a', first), saved, 'Old retry returns the original response');
  assert.equal((await service.read('account-a')).revision, 2);
  assert.equal(store.operationCount(), 2);
  await assert.rejects(service.write('account-a', { ...first, payload: { ...fixture, gems: 100 } }),
    { code: 'OPERATION_ID_REUSED', status: 422 });
});
test('concurrent first writes and later writes have exactly one winner', async () => {
  const { service } = setup();
  const first = await Promise.allSettled([service.write('account-a', operation()), service.write('account-a', operation())]);
  assert.equal(first.filter(r => r.status === 'fulfilled').length, 1);
  assert.equal(first.find(r => r.status === 'rejected').reason.code, 'CLOUD_CONFLICT');
  const next = await Promise.allSettled([service.write('account-a', operation(1, { ...fixture, coins: 0 })),
    service.write('account-a', operation(1, { ...fixture, coins: 100 }))]);
  assert.equal(next.filter(r => r.status === 'fulfilled').length, 1);
  assert.equal((await service.read('account-a')).revision, 2);
});
test('failed transaction never publishes a head or a success receipt', async () => {
  const { service, store } = setup(), request = operation();
  store.failNextCommit();
  await assert.rejects(service.write('account-a', request));
  assert.equal(await service.read('account-a'), null); assert.equal(store.operationCount(), 0);
  assert.equal((await service.write('account-a', request)).revision, 1);
});
test('one operation ID is isolated per account and invalid snapshots never write', async () => {
  const { service, store } = setup(), request = operation();
  await service.write('account-a', request);
  await service.write('account-b', { ...request, payload: { ...fixture, coins: 2 } });
  assert.equal((await service.read('account-a')).payload.coins, 7);
  assert.equal((await service.read('account-b')).payload.coins, 2);
  for (const bad of [{ ...request, payload: {} }, { ...request, payload: { ...fixture, gems: -1 } },
    { ...request, accountId: 'account-a' }, { ...request, baseRevision: -1 },
    { ...request, operationId: 'x' }, { ...request, schemaVersion: 2 }]) {
    await assert.rejects(service.write('account-c', bad));
  }
  assert.equal(await service.read('account-c'), null); assert.equal(store.operationCount(), 2);
  assert.equal(hash('account-a').length, 64);
});
test('actual HTTP requests enforce auth, account ownership, CORS and input limits', async () => {
  const { service } = setup();
  const handler = createHttpHandler({ service, allowedOrigins: ['https://localhost'],
    authenticate: async token => ({ 'token-a': 'account-a', 'token-b': 'account-b' })[token] });
  const server = createServer(createNodeListener(handler));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const endpoint = `http://127.0.0.1:${server.address().port}/game-save`;
  const call = (method, body, token = 'token-a', origin = 'https://localhost') => fetch(endpoint, {
    method, headers: { Authorization: `Bearer ${token}`, Origin: origin, 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }) });
  try {
    assert.equal((await call('GET', undefined, 'forged')).status, 401);
    assert.equal((await call('GET')).status, 404);
    assert.equal((await call('PUT', operation())).status, 200);
    assert.equal((await call('GET', undefined, 'token-b')).status, 404);
    assert.equal((await call('PUT', { ...operation(1), accountId: 'account-b' })).status, 400);
    const a = await call('GET');
    assert.deepEqual((await a.json()).payload, fixture); assert.equal(a.headers.get('cache-control'), 'no-store');
    assert.equal(a.headers.get('access-control-allow-origin'), 'https://localhost');
    assert.equal((await call('GET', undefined, 'token-a', 'https://evil.example')).status, 403);
    const preflight = await call('OPTIONS', undefined, '');
    assert.equal(preflight.status, 204); assert.match(preflight.headers.get('access-control-allow-headers'), /Authorization/);
    assert.equal((await call('PUT', '{broken')).status, 400);
    assert.equal((await call('PUT', 'x'.repeat(2 * 1024 * 1024 + 1))).status, 413);
    assert.equal((await call('DELETE')).status, 405);
    assert.equal((await fetch(endpoint, { method: 'PUT', headers: { Authorization: 'Bearer token-a' }, body: '{}' })).status, 415);
  } finally { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
});
test('upstream provider validates tokens; blocked users, malformed responses and outages fail closed', async () => {
  let result = { status: 'ACTIVE', sub: 'account-a' }, status = 200, unreachable = false, calls = [];
  const authenticate = createCloudBaseAuthenticator({
    identityEndpoint: 'https://test-env.api.tcloudbasegateway.com/auth/v1/user/me', allowedUserIds: ['account-a'],
    fetchImpl: async (url, options) => { calls.push({ url, options }); if (unreachable) throw Error('offline');
      return new Response(JSON.stringify(result), { status }); },
  });
  assert.equal(await authenticate('provider-token'), 'account-a');
  assert.equal(calls[0].options.headers.Authorization, 'Bearer provider-token');
  assert.equal(calls[0].options.redirect, 'error');
  result = { status: 'ACTIVE', sub: 'account-b' }; await assert.rejects(authenticate('token'), { status: 403 });
  result = { status: 'BLOCKED', sub: 'account-a' }; await assert.rejects(authenticate('token'), { status: 401 });
  result = { status: 'ACTIVE' }; await assert.rejects(authenticate('token'), { status: 401 });
  status = 401; await assert.rejects(authenticate('token'), { status: 401 });
  status = 500; await assert.rejects(authenticate('token'), { status: 503 });
  unreachable = true; await assert.rejects(authenticate('token'), { status: 503 });
  assert.throws(() => createCloudBaseAuthenticator({ identityEndpoint: 'https://attacker.example/auth/v1/user/me', allowedUserIds: null }));
  assert.throws(() => createCloudBaseAuthenticator({ identityEndpoint: 'https://test-env.api.tcloudbasegateway.com/auth/v1/user/me', allowedUserIds: [] }));
});
