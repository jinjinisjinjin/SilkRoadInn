import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { webcrypto } from 'node:crypto';
import { runInNewContext } from 'node:vm';
function load(name, globals = {}) {
  const module = { exports: {} };
  runInNewContext(readFileSync(new URL(`../${name}`, import.meta.url), 'utf8'),
    { module, TextEncoder, crypto: webcrypto, AbortSignal, URL, setTimeout, clearTimeout, ...globals });
  return module.exports;
}
const { createSlots } = load('account-save-slots.js');
const { createVault } = load('save-vault.js');
const { createAuth, createSessionStore } = load('cloud-auth.js');
const clone = value => value == null ? value : JSON.parse(JSON.stringify(value));
function disk() {
  const values = new Map();
  return { values, getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), removeItem: key => values.delete(key) };
}
const BASE = 'silkroad_tavern_proto_v02';
const fixture = { board: ['gen_mill_01', null], coins: 0, gems: 36, stamina: 100, completedOrders: 4,
  generationCount: 7, weeklyCheckinRewardReceipts: { day1: true }, claimedGeneratorProgressRewards: ['mill:lv2'] };
const storage = disk(), native = new Map();
const vault = createVault({ storage, nativeProvider: () => ({
  read: async ({ key }) => ({ snapshots: native.has(key) ? [native.get(key)] : [], hasFiles: native.has(key) }),
  write: async ({ key, payload }) => native.set(key, { payload, revision: JSON.parse(payload)._saveVault.revision }),
}) });
const slots = createSlots({ storage, vault, namespace: 'pilot-env' });
assert.equal((await slots.prepare()).key, BASE);
vault.write(BASE, JSON.stringify(fixture)); await vault.flush();
const guest = vault.read(BASE), selectionA = await slots.select('player-a', { useGuestProgress: true });
assert.equal(selectionA.reloadRequired, true); assert.equal(slots.current().key, BASE, 'Old game keeps the old slot until reload');
assert.equal(vault.read(BASE), guest, 'Linking never removes or rewrites the guest save');
assert.deepEqual(clone(vault.inspect(vault.read(selectionA.key)).data), fixture);
const restarted = createSlots({ storage, vault, namespace: 'pilot-env' });
assert.equal((await restarted.prepare()).accountId, 'player-a');
vault.write(selectionA.key, JSON.stringify({ ...fixture, coins: 8 }));
const selectionB = await restarted.select('player-b');
assert.equal(vault.read(selectionB.key), null, 'New account cannot inherit another account progress');
assert.notEqual(selectionA.key, selectionB.key);
await assert.rejects(restarted.select('player-b', { useGuestProgress: true }), error => error.code === 'GUEST_ALREADY_BOUND');
assert.equal(vault.read(selectionB.key), null);
await restarted.select('player-a');
assert.equal(vault.inspect(vault.read(selectionA.key)).data.coins, 8);
await assert.rejects(restarted.select('player-a', { useGuestProgress: true }), error => error.code === 'ACCOUNT_SLOT_OCCUPIED');
const namespaceB = createSlots({ storage, vault, namespace: 'production-env' });
assert.notEqual(await namespaceB.keyFor('player-a'), selectionA.key, 'Test and production environments use separate account slots');
await restarted.select(null);
const returnedGuest = createSlots({ storage, vault, namespace: 'pilot-env' });
assert.equal((await returnedGuest.prepare()).key, BASE); assert.equal(vault.read(BASE), guest);
const broken = disk(); broken.setItem('silkroad_account_selection_v1:pilot-env', '{invalid');
await assert.rejects(createSlots({ storage: broken, vault, namespace: 'pilot-env' }).prepare(), error => error.code === 'ACCOUNT_SELECTION_UNREADABLE');

let stored = null, time = 100000, calls = [], account = 'player-a', failStore = false, release = null;
const secure = { get: async () => stored, put: async value => { if (failStore) throw Error('quota'); stored = value; }, remove: async () => { stored = null; } };
const provider = async (url, options) => {
  const body = JSON.parse(options.body); calls.push({ url, body, headers: options.headers });
  if (release) await new Promise(resolve => { release.resolve = resolve; });
  return new Response(JSON.stringify({ token_type: 'Bearer', sub: account, access_token: `access-${calls.length}`,
    refresh_token: `refresh-${calls.length}`, expires_in: 7200 }), { status: 200 });
};
const auth = createAuth({ envId: 'pilot-env', sessionStore: secure, now: () => time, fetchImpl: provider });
assert.equal(await auth.restore(), null);
assert.equal(await auth.signIn({ username: 'player', password: 'only-a-test-password' }), 'player-a');
assert.equal(calls[0].url, 'https://pilot-env.api.tcloudbasegateway.com/auth/v1/signin');
assert.equal(JSON.parse(stored).refreshToken, 'refresh-1'); assert.equal(stored.includes('only-a-test-password'), false);
assert.equal(stored.includes('access-1'), false, 'Access token stays in memory');
assert.equal(await auth.getAccessToken('player-a'), 'access-1');
await assert.rejects(auth.getAccessToken('player-b'), error => error.code === 'AUTH_REQUIRED');
assert.equal(calls.length, 1, 'An old client cannot obtain a token for another account');
time += 7200 * 1000;
const renewed = await Promise.all([auth.getAccessToken('player-a'), auth.getAccessToken('player-a')]);
assert.equal(renewed[0], renewed[1]); assert.equal(calls.length, 2, 'Rotating refresh credentials are used only once');
assert.equal(calls[1].body.grant_type, 'refresh_token'); assert.equal(calls[1].body.refresh_token, 'refresh-1');
const authRestart = createAuth({ envId: 'pilot-env', sessionStore: secure, now: () => time, fetchImpl: provider });
assert.equal(await authRestart.restore(), 'player-a'); assert.equal(await authRestart.getAccessToken('player-a'), 'access-3');
account = 'player-b'; time += 7200 * 1000;
await assert.rejects(authRestart.getAccessToken('player-a'), error => error.code === 'AUTH_IDENTITY_CHANGED');
assert.equal(JSON.parse(stored).accountId, 'player-a');
account = 'player-a'; failStore = true;
await assert.rejects(auth.signIn({ username: 'player', password: 'x' }), error => error.code === 'SESSION_UNWRITABLE');
failStore = false;
release = {};
const pending = auth.signIn({ username: 'player', password: 'x' });
for (let i = 0; i < 100 && !release.resolve; i++) await new Promise(resolve => setTimeout(resolve, 1));
const logout = auth.signOut(); release.resolve();
await assert.rejects(pending, error => error.code === 'AUTH_CANCELLED'); await logout;
assert.equal(stored, null); assert.equal(auth.accountId(), null);
const browserDisk = disk(), browserSession = createSessionStore({ namespace: 'pilot-env', capacitor: null, storage: browserDisk });
await browserSession.put('opaque-test-session'); assert.equal(await browserSession.get(), 'opaque-test-session');
await browserSession.remove(); assert.equal(await browserSession.get(), null);
assert.throws(() => createSessionStore({ namespace: 'pilot-env', capacitor: { isNativePlatform: () => true, isPluginAvailable: () => false } }),
  error => error.code === 'SECURE_SESSION_UNAVAILABLE');
console.log('Cloud accounts: separate environment/account slots, explicit guest claim, original guest preservation, no cross-account copying, native slot mirroring, occupied slot protection, damaged selection, token renewal/restart, refresh serialization, identity mismatch, credential write failure, logout race and native secure-store requirement passed.');
