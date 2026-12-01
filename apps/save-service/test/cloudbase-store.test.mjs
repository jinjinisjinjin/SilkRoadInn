import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createCloudBaseRepository } from '../src/cloudbase-store.mjs';

// Drive the installed official SDK's document decoder with a local request
// stub. This verifies SDK response shapes; it does not exercise a cloud DB.
test('installed SDK normal and transaction get shapes both retain document values', async () => {
  // The SDK installs background refresh timers. Probe it in an isolated
  // process and stop that process after its awaited, stubbed requests finish.
  const probe = spawnSync(process.execPath, ['--input-type=module', '-e', `
    import sdk from '@cloudbase/node-sdk';
    const db = sdk.init({env:'sdk-shape-test'}).database();
    const result = {};
    for (const tx of [false,true]) for (const exists of [false,true]) {
      const doc = db.collection('check').doc('check');
      if (tx) doc._transactionId='local-test';
      doc.request.send=async()=>({data:{list:exists?[JSON.stringify({_id:'check',value:{revision:7}})]:[]},requestId:'local-test'});
      result[tx+':'+exists] = await doc.get();
    }
    console.log(JSON.stringify(result)); process.exit(0);
  `], { cwd: new URL('../', import.meta.url), encoding: 'utf8', timeout: 15000 });
  assert.equal(probe.status, 0, probe.stderr);
  const decoded = JSON.parse(probe.stdout.trim());
  assert.ok(Array.isArray(decoded['false:true'].data));
  assert.equal(decoded['true:true'].data.value.revision, 7);
  assert.equal(decoded['true:false'].data, null);
  function collection(name, transactional) {
    return { doc(id) {
      return { get: async () => structuredClone(decoded[transactional + ':' + (id === 'existing')]) };
    } };
  }
  const fakeDatabase = { collection: name => collection(name, false),
    runTransaction: callback => callback({ collection: name => collection(name, true) }) };
  const repository = createCloudBaseRepository(fakeDatabase);
  assert.equal(await repository.read('new'), null);
  assert.equal(await repository.transaction('new', 'new-operation', tx => tx.readSave()), null);
  const value = { revision: 7 };
  assert.deepEqual(await repository.read('existing'), value);
  assert.deepEqual(await repository.transaction('existing', 'operation', tx => tx.readSave()), value);
});
test('database errors and malformed records can never become an empty new account', async () => {
  for (const result of [{ code: 'DATABASE_ERROR' }, {}, { data: [{ _id: 'existing' }] }, { data: { value: null } }]) {
    const collection = () => ({ doc: () => ({ get: async () => result }) });
    const repository = createCloudBaseRepository({ collection });
    await assert.rejects(repository.read('existing'), /INVALID_DATABASE_RESPONSE/);
  }
});
