import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {webcrypto} from 'node:crypto';
import assert from 'node:assert/strict';
const root=new URL('../../../../',import.meta.url);
function load(name){const module={exports:{}};runInNewContext(readFileSync(new URL('game/playable-v0.1/'+name,root),'utf8'),{module,crypto:webcrypto,TextEncoder,AbortController,URLSearchParams,setTimeout,clearTimeout});return module.exports;}
const {createTransport}=load('firebase-cloud.js'),{inspect}=load('save-vault.js');
const token=[{alg:'none',typ:'JWT'},{sub:'player-a',user_id:'player-a',aud:'demo-sri-save',iss:'https://securetoken.google.com/demo-sri-save',iat:Math.floor(Date.now()/1000),exp:Math.floor(Date.now()/1000)+3600,firebase:{sign_in_provider:'custom'}}].map(v=>Buffer.from(JSON.stringify(v)).toString('base64url')).join('.')+'.';
const fetchImpl=(url,opts)=>fetch(url.replace('https://firestore.googleapis.com','http://127.0.0.1:8186'),opts);
const transport=createTransport({config:{projectId:'demo-sri-save',apiKey:'a'.repeat(39)},accountId:'player-a',getAccessToken:async()=>token,inspectSnapshot:inspect,fetchImpl});
const {createRequire}=await import('node:module');
const {resolve}=await import('node:path');
const require=createRequire(resolve(process.env.FIREBASE_TEST_DEPS || 'apps/save-service/firebase/package.json'));
const {initializeTestEnvironment}=require('@firebase/rules-unit-testing');
const env=await initializeTestEnvironment({projectId:'demo-sri-save',firestore:{host:'127.0.0.1',port:8186,rules:readFileSync(new URL('../firestore.rules',import.meta.url),'utf8').replace('request.auth.uid in []',"request.auth.uid in ['player-a']")}});
try {
await env.clearFirestore();
assert.equal(await transport.read(),null);
const payload={board:['gen_mill_01',null],coins:33,gems:36,stamina:99,completedOrders:3,generationCount:7,rewardItems:['gem_1']};
const op={schemaVersion:1,baseRevision:0,operationId:'transport-first-op',clientVersion:'pilot',payload};
const first=await transport.write(op); assert.equal(first.revision,1);
assert.equal((await transport.read()).payload.coins,33);
assert.deepEqual(JSON.parse(JSON.stringify(await transport.write(op))),JSON.parse(JSON.stringify(first)));
await assert.rejects(transport.write({...op,payload:{...payload,coins:34}}),e=>e.code==='OPERATION_ID_REUSED');
const results=await Promise.allSettled([transport.write({...op,baseRevision:1,operationId:'transport-race-a',payload:{...payload,coins:44}}),transport.write({...op,baseRevision:1,operationId:'transport-race-b',payload:{...payload,coins:55}})]);
assert.equal(results.filter(v=>v.status==='fulfilled').length,1);assert.equal(results.find(v=>v.status==='rejected').reason.code,'CLOUD_CONFLICT');
assert.equal((await transport.read()).revision,2);
assert.deepEqual(JSON.parse(JSON.stringify(await transport.write(op))),JSON.parse(JSON.stringify(first)));
console.log('Firebase REST transport on official emulator: missing save, full snapshot, exact retry, reused operation rejection, atomic concurrent conflict and old receipt retry passed.');

} finally {await env.cleanup();}
