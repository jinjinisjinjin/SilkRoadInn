import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { webcrypto } from 'node:crypto';
const module = {exports:{}};
runInNewContext(readFileSync(new URL('../../../../game/playable-v0.1/firebase-cloud.js', import.meta.url),'utf8'),
 {module,crypto:webcrypto,TextEncoder,AbortController,URLSearchParams,setTimeout,clearTimeout});
const {createAuth,encode,decode,digest} = module.exports;
const config={projectId:'silkroadinn-save-pilot',apiKey:'a'.repeat(39)};
let stored=null,time=100000,uid='player-a',calls=[],blocked=null,broken=false;
const sessionStore={get:async()=>stored,put:async s=>{if(broken)throw Error('disk');stored=s;},remove:async()=>{stored=null;}};
const fetchImpl=async(url,opts)=>{
 const body=opts.headers['Content-Type'].includes('urlencoded')?Object.fromEntries(new URLSearchParams(opts.body)):JSON.parse(opts.body);
 calls.push({url,body});if(blocked)await new Promise(r=>{blocked.release=r;});
 let result=url.includes('accounts:lookup')?{users:[{localId:uid}]}:url.includes('securetoken')?
 {token_type:'Bearer',user_id:uid,id_token:`access-${calls.length}`,refresh_token:`refresh-${calls.length}`,expires_in:'3600'}:
 {localId:uid,idToken:`access-${calls.length}`,refreshToken:`refresh-${calls.length}`,expiresIn:'3600'};
 return new Response(JSON.stringify(result));
};
const auth=createAuth({config,sessionStore,fetchImpl,now:()=>time});
assert.equal(await auth.restore(),null);
await assert.rejects(auth.signIn({username:'invalid',password:'x'}),e=>e.code==='LOGIN_INPUT_REQUIRED');
assert.equal(await auth.signIn({username:'pilot@example.invalid',password:'test-only-secret'}),'player-a');
assert.equal(await auth.verifyIdentity('player-a'),'player-a');
assert(!stored.includes('test-only-secret'));assert(!stored.includes('access-'));
assert.equal(await auth.getAccessToken('player-a'),'access-1');
await assert.rejects(auth.getAccessToken('player-b'),e=>e.code==='AUTH_REQUIRED');
time+=3600000;
const tokens=await Promise.all([auth.getAccessToken('player-a'),auth.getAccessToken('player-a')]);
assert.equal(tokens[0],tokens[1]);assert.equal(calls.filter(c=>c.url.includes('securetoken')).length,1);
assert.equal(calls.at(-1).body.refresh_token,'refresh-1');
const restarted=createAuth({config,sessionStore,fetchImpl,now:()=>time});
assert.equal(await restarted.restore(),'player-a');await restarted.getAccessToken('player-a');
uid='player-b';time+=3600000;
await assert.rejects(restarted.getAccessToken('player-a'),e=>e.code==='AUTH_IDENTITY_CHANGED');
assert.equal(JSON.parse(stored).accountId,'player-a');uid='player-a';broken=true;
await assert.rejects(auth.signIn({username:'pilot@example.invalid',password:'x'}),e=>e.code==='SESSION_UNWRITABLE');
broken=false;blocked={};const pending=auth.signIn({username:'pilot@example.invalid',password:'x'});
while(!blocked.release)await new Promise(r=>setTimeout(r,1));
const logout=auth.signOut();blocked.release();
await assert.rejects(pending,e=>e.code==='AUTH_CANCELLED');await logout;blocked=null;
assert.equal(stored,null);assert.equal(auth.accountId(),null);
const slow=createAuth({config,sessionStore,timeoutMs:5,fetchImpl:async(_url,opts)=>new Promise((_,reject)=>{
 opts.signal.addEventListener('abort',()=>reject(new DOMException('timeout','AbortError')),{once:true});
})});
await assert.rejects(slow.signIn({username:'pilot@example.invalid',password:'x'}),e=>e.code==='REQUEST_TIMEOUT');
const disconnected=createAuth({config,sessionStore,fetchImpl:async()=>{throw Object.assign(Error('unreachable'),{code:'ENOTFOUND'});}});
await assert.rejects(disconnected.signIn({username:'pilot@example.invalid',password:'x'}),e=>e.code==='NETWORK_UNAVAILABLE');
for(const value of [null,true,42,1.5,'汉字',{a:[1,null,{b:['nested inside map']}]}])
 assert.equal(JSON.stringify(decode(encode(value))),JSON.stringify(value));
assert.throws(()=>encode([[1]]),e=>e.code==='INVALID_SNAPSHOT');
assert.throws(()=>decode({integerValue:'9007199254740992'}),e=>e.code==='INVALID_CLOUD_SAVE');
assert.equal(await digest({a:1,b:2}),await digest({b:2,a:1}));
assert.notEqual(await digest({a:1}),await digest({a:2}));
console.log('Firebase provider: login, refresh serialization/restart, identity change, storage failure, logout race, typed values and canonical digest passed.');
