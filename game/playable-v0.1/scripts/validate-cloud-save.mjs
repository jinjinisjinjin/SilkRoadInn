import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { webcrypto } from 'node:crypto';
import { runInNewContext } from 'node:vm';
const source=readFileSync(new URL('../cloud-save.js',import.meta.url),'utf8');
const vaultModule={exports:{}};
runInNewContext(readFileSync(new URL('../save-vault.js',import.meta.url),'utf8'),{module:vaultModule,TextEncoder,console});
const inspect=vaultModule.exports.inspect;
const module={exports:{}};
runInNewContext(source,{module,crypto:webcrypto,TextEncoder,AbortController,URL,fetch,setTimeout,clearTimeout});
const {createClient,createHttpTransport}=module.exports;
const clone=x=>x==null?x:JSON.parse(JSON.stringify(x));
const fixture={board:['gen_mill_01','hubing_02_lubing',null],bag:[null],rewardItems:[{itemId:'material_mill_01',quantity:2}],giftPacks:[],coins:20,gems:36,stamina:64,completedOrders:4,generationCount:20,completedOrderIds:['order_001_guard_lubing'],renovationChoices:{tutorial_complete:'completed'},repairProgress:{tutorial_complete:{completedParts:[0,1]}},storyFlags:{materialMergeLearned:true},claimedGeneratorProgressRewards:['mill:lv2'],pendingGeneratorProgressGifts:[],weeklyCheckinRewardReceipts:{one:true},regularCustomerGifts:{version:2,assignment:null}};
const normalized=x=>x==null?null:clone(inspect(typeof x==='string'?x:JSON.stringify(x)).data);
function localStore(initial=fixture) {
 let current=clone(initial),writes=0;
 return { read:()=>clone(current),compareAndSwap({expected,payload}){
   if(JSON.stringify(normalized(current))!==JSON.stringify(expected))return false;
   current=clone(payload);writes++;return true;
 },set:value=>{current=clone(value);},get:()=>clone(current),writes:()=>writes};
}
function memory() { const values=new Map();return {getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value),values}; }
const documents=new Map(),operations=new Map(),writes=new Map(),tokens=new Map([['test-token-a','player-a'],['test-token-b','player-b']]);
let invalidRemote=false;
const server=createServer(async(req,res)=>{
 const account=tokens.get(req.headers.authorization?.replace(/^Bearer /,''));
 const reply=(code,value)=>{res.writeHead(code,{'Content-Type':'application/json'});res.end(JSON.stringify(value));};
 if(!account)return reply(401,{error:'unauthorized'});
 if(req.url!=='/game-save')return reply(404,{error:'not-found'});
 if(req.method==='GET')return invalidRemote?reply(200,{schemaVersion:1,revision:100,updatedAt:new Date().toISOString(),payload:{}}):documents.has(account)?reply(200,documents.get(account)):reply(404,{error:'empty'});
 if(req.method!=='PUT')return reply(405,{});
 let text='';for await(const chunk of req)text+=chunk;
 const request=JSON.parse(text),id=account+':'+request.operationId;
 if(operations.has(id)){
   const prior=operations.get(id);
   if(JSON.stringify(prior.request)!==JSON.stringify(request))return reply(409,{error:'operation-reused'});
   return reply(200,prior.response);
 }
 const revision=documents.get(account)?.revision??0;
 if(request.baseRevision!==revision)return reply(409,{error:'stale'});
 if(request.schemaVersion!==1||!inspect(JSON.stringify(request.payload)))return reply(400,{error:'invalid'});
 const response={schemaVersion:1,revision:revision+1,updatedAt:new Date().toISOString(),clientVersion:request.clientVersion,payload:clone(request.payload)};
 documents.set(account,response);operations.set(id,{request:clone(request),response:clone(response)});writes.set(account,(writes.get(account)??0)+1);
 reply(200,response);
});
await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
const endpoint=`http://127.0.0.1:${server.address().port}/game-save`;
const clients=[];
function transport(token='test-token-a') { return createHttpTransport({endpoint,getAccessToken:async()=>token,allowInsecureLocalhost:true}); }
function client({accountId='player-a',disk=memory(),local=localStore(),http=transport(),...rest}={}) {
 const c=createClient({profile:'formal',accountId,storage:disk,local,transport:http,inspectSnapshot:inspect,clientVersion:'cloud-contract-test',...rest});clients.push(c);return c;
}
try {
 const disk=memory(),local=localStore(),a=client({disk,local});
 assert.equal((await a.sync()).phase,'synced');assert.equal(writes.get('player-a'),1);
 assert.deepEqual(documents.get('player-a').payload,fixture,'Entire snapshot, including all reward receipts, is preserved');
 const duplicate=client({disk,local});assert.equal((await duplicate.sync()).phase,'synced');assert.equal(writes.get('player-a'),1);
 const newDevice=localStore(null),b=client({local:newDevice});assert.equal((await b.sync()).phase,'synced');
 assert.deepEqual(newDevice.get(),fixture);assert.equal(newDevice.writes(),1,'A new device restores the same account snapshot');
 const otherLocal=localStore({...fixture,coins:7}),other=client({accountId:'player-b',local:otherLocal,http:transport('test-token-b')});
 assert.equal((await other.sync()).phase,'synced');assert.equal(documents.get('player-a').payload.coins,20);assert.equal(documents.get('player-b').payload.coins,7);

 // Offline progress stays in the authoritative local store until reconnection.
 let offline=true;
 const baseHttp=transport(),offlineHttp={read:args=>offline?Promise.reject(new TypeError('offline')):baseHttp.read(args),write:(...args)=>baseHttp.write(...args)};
 const disconnected=client({disk,local,http:offlineHttp});local.set({...fixture,coins:0,completedOrders:5});
 assert.equal((await disconnected.sync()).phase,'offline');assert.equal(local.get().coins,0);assert.equal(documents.get('player-a').payload.coins,20);
 offline=false;assert.equal((await disconnected.sync()).phase,'synced');assert.equal(documents.get('player-a').payload.completedOrders,5);

 // A committed PUT whose response is lost is retried with the same operation.
 const retryDisk=memory(),retryLocal=localStore(null),initial=client({disk:retryDisk,local:retryLocal});await initial.sync();
 retryLocal.set({...retryLocal.get(),gems:29});let lose=true;
 const lossy={read:args=>baseHttp.read(args),write:async(...args)=>{const result=await baseHttp.write(...args);if(lose){lose=false;throw new TypeError('response lost');}return result;}};
 const loss=client({disk:retryDisk,local:retryLocal,http:lossy}),writesBefore=writes.get('player-a');
 assert.equal((await loss.sync()).phase,'offline');assert.equal(writes.get('player-a'),writesBefore+1);loss.dispose();
 retryLocal.set({...retryLocal.get(),coins:11});const restart=client({disk:retryDisk,local:retryLocal});
 assert.equal((await restart.sync()).phase,'synced');assert.equal(writes.get('player-a'),writesBefore+2,'Retry never duplicates the committed operation');
 assert.equal(documents.get('player-a').payload.gems,29);assert.equal(documents.get('player-a').payload.coins,11);

 // Two branches must remain separate, even if one has more coins or orders.
 const leftDisk=memory(),rightDisk=memory(),leftLocal=localStore(null),rightLocal=localStore(null);
 const left=client({disk:leftDisk,local:leftLocal}),right=client({disk:rightDisk,local:rightLocal});await left.sync();await right.sync();
 leftLocal.set({...leftLocal.get(),completedOrders:8,coins:0});rightLocal.set({...rightLocal.get(),gems:10,coins:500});
 await left.sync();const beforeConflict=clone(documents.get('player-a'));
 assert.equal((await right.sync()).phase,'conflict');assert.equal(rightLocal.get().gems,10);assert.deepEqual(documents.get('player-a'),beforeConflict);
 const conflict=right.getConflict();assert.equal(conflict.local.coins,500);assert.equal(conflict.cloud.coins,0);conflict.local.coins=999;
 assert.equal(right.getConflict().local.coins,500,'Conflict UI receives a copy, not a mutable internal save');
 const firstBindLocal=localStore({...fixture,coins:999}),firstBind=client({local:firstBindLocal});
 assert.equal((await firstBind.sync()).phase,'conflict','Existing local progress is not silently replaced when binding an occupied account');
 assert.equal(firstBindLocal.writes(),0);

 // Local play during a download cannot be replaced by the late response.
 const raceDisk=memory(),raceLocal=localStore(null),race=client({disk:raceDisk,local:raceLocal});await race.sync();
 leftLocal.set({...leftLocal.get(),completedOrders:9});await left.sync();
 const guarded={read:raceLocal.read,compareAndSwap(args){raceLocal.set({...raceLocal.get(),stamina:1});return raceLocal.compareAndSwap(args);}};
 const duringDownload=client({disk:raceDisk,local:guarded});assert.equal((await duringDownload.sync()).phase,'pending');assert.equal(raceLocal.get().stamina,1);
 assert.equal((await duringDownload.sync()).phase,'conflict');

 invalidRemote=true;const intact=clone(leftLocal.get());assert.equal((await left.sync()).phase,'error');assert.deepEqual(leftLocal.get(),intact);invalidRemote=false;
 const currentDoc=clone(documents.get('player-a'));documents.get('player-a').revision=1;
 assert.equal((await left.sync()).lastError,'CLOUD_REVISION_ROLLED_BACK');assert.deepEqual(leftLocal.get(),intact);documents.set('player-a',currentDoc);
 const unauthLocal=localStore(),unauth=client({local:unauthLocal,http:transport('bad-token')});
 assert.equal((await unauth.sync()).phase,'auth-required');assert.deepEqual(unauthLocal.get(),fixture);assert.equal(unauthLocal.writes(),0);
 const brokenLocal=client({local:{read(){throw Error('disk');},compareAndSwap(){throw Error('unexpected');}}});
 assert.equal((await brokenLocal.sync()).lastError,'LOCAL_SAVE_UNREADABLE');

 const quotaDisk=memory(),quotaLocal=localStore(null),quota=client({disk:quotaDisk,local:quotaLocal});await quota.sync();quotaLocal.set({...quotaLocal.get(),gems:1});
 quotaDisk.setItem=()=>{throw Error('quota');};const beforeQuota=writes.get('player-a');
 assert.equal((await quota.sync()).lastError,'CLOUD_QUEUE_UNWRITABLE');assert.equal(writes.get('player-a'),beforeQuota);assert.equal(quotaLocal.get().gems,1);
 const corrupt=memory();corrupt.setItem('silkroad_cloud_sync_v1:player-a:silkroad_tavern_proto_v02','{bad');
 assert.throws(()=>client({disk:corrupt}),e=>e.code==='SYNC_METADATA_UNREADABLE');
 for(const options of [{profile:'manual'},{saveKey:'silkroad_tavern_proto_v02_trial_full_game_v1'},{saveKey:'silkroad_tavern_proto_v02_qa_test'}])assert.throws(()=>client(options),e=>e.code==='TEST_SAVE_BLOCKED');
 assert.throws(()=>createHttpTransport({endpoint:'http://example.com/game-save',getAccessToken:async()=>''}),e=>e.code==='HTTPS_REQUIRED');

 // Account disposal while a GET is pending prevents a late local restore.
 let release;const lateLocal=localStore(null);
 const late=client({local:lateLocal,http:{read:()=>new Promise(resolve=>{release=resolve;}),write(){throw Error('unexpected');}}});
 const pending=late.sync();await new Promise(resolve=>setTimeout(resolve,0));late.dispose();release(clone(currentDoc));
 assert.equal((await pending).phase,'closed');assert.equal(lateLocal.writes(),0);
  // A local save notified during snapshot comparison remains pending, rather
  // than presenting an old acknowledgement as the latest uploaded progress.
  const notifyDisk=memory(),notifyLocal=localStore(null),notified=client({disk:notifyDisk,local:notifyLocal});await notified.sync();
  let notifyClient,changeDuringRead=true;
  const changingRead={read(){const value=notifyLocal.read();if(changeDuringRead){changeDuringRead=false;queueMicrotask(()=>{notifyLocal.set({...notifyLocal.get(),gems:3});notifyClient.notifyLocalSaved();});}return value;},compareAndSwap:notifyLocal.compareAndSwap};
  notifyClient=client({disk:notifyDisk,local:changingRead});assert.equal((await notifyClient.sync()).phase,'pending');
  assert.equal((await notifyClient.sync()).phase,'synced');assert.equal(documents.get('player-a').payload.gems,3);
  // Started clients retry a temporary outage, without a player pressing save.
  const autoDisk=memory(),autoLocal=localStore(null),autoSeed=client({disk:autoDisk,local:autoLocal});await autoSeed.sync();
  autoLocal.set({...autoLocal.get(),coins:4});let down=true;
  const auto=client({disk:autoDisk,local:autoLocal,debounceMs:5,retryMs:5,http:{read:args=>down?Promise.reject(new TypeError('offline')):baseHttp.read(args),write:(...args)=>baseHttp.write(...args)}});
  auto.start();await new Promise(resolve=>setTimeout(resolve,20));assert.equal(auto.status().phase,'offline');
  down=false;
  for(let i=0;i<100&&auto.status().phase!=='synced';i++)await new Promise(resolve=>setTimeout(resolve,5));
  assert.equal(auto.status().phase,'synced');assert.equal(documents.get('player-a').payload.coins,4);auto.dispose();
 // Explicit conflict choices preserve both original branches before applying
 // a complete snapshot. A changed choice screen must not overwrite new play.
 function selectionScenario(name) {
   const accountId=`selection-${name}`,token=`token-${accountId}`;tokens.set(token,accountId);
   documents.set(accountId,{schemaVersion:1,revision:1,updatedAt:new Date().toISOString(),clientVersion:'selection-test',payload:clone(fixture)});
   const disk=memory(),local=localStore({...fixture,coins:99,gems:5}),http=transport(token);
   const subject=client({accountId,disk,local,http});return {accountId,disk,local,http,subject};
 }
 const chooseCloud=selectionScenario('cloud');assert.equal((await chooseCloud.subject.sync()).phase,'conflict');
 assert.equal((await chooseCloud.subject.resolveConflict({choice:'cloud',expectedCloudRevision:1})).phase,'synced');
 assert.deepEqual(chooseCloud.local.get(),fixture);assert.equal(documents.get(chooseCloud.accountId).revision,1);
 const cloudBackups=[...chooseCloud.disk.values.entries()].filter(([key])=>key.startsWith('silkroad_cloud_conflict_v1:'));
 assert.equal(cloudBackups.length,1);assert.equal(JSON.parse(cloudBackups[0][1]).local.coins,99);
 assert.equal(JSON.parse(cloudBackups[0][1]).cloud.coins,20);
 assert.equal((await chooseCloud.subject.sync()).phase,'synced','Cloud choice cannot be uploaded back as the discarded local branch');
 const chooseLocal=selectionScenario('local');await chooseLocal.subject.sync();
 assert.equal((await chooseLocal.subject.resolveConflict({choice:'local',expectedCloudRevision:1})).phase,'synced');
 assert.equal(documents.get(chooseLocal.accountId).revision,2);assert.equal(documents.get(chooseLocal.accountId).payload.gems,5);
 assert.deepEqual(documents.get(chooseLocal.accountId).payload.weeklyCheckinRewardReceipts,fixture.weeklyCheckinRewardReceipts);
 const changed=selectionScenario('changed');await changed.subject.sync();
 changed.local.set({...changed.local.get(),coins:97});
 assert.equal((await changed.subject.resolveConflict({choice:'cloud',expectedCloudRevision:1})).phase,'conflict');
 assert.equal(changed.local.get().coins,97);assert.equal(changed.subject.getConflict().local.coins,97);
 documents.get(changed.accountId).revision=2;documents.get(changed.accountId).payload.gems=31;
 assert.equal((await changed.subject.resolveConflict({choice:'local',expectedCloudRevision:1})).phase,'conflict');
 assert.equal(changed.subject.getConflict().cloudRevision,2);assert.equal(documents.get(changed.accountId).payload.gems,31);
 await assert.rejects(changed.subject.resolveConflict({choice:'local',expectedCloudRevision:1}),e=>e.code==='STALE_CONFLICT');
 const backupFailure=selectionScenario('quota');await backupFailure.subject.sync();
 const beforeBackupFailure=clone(documents.get(backupFailure.accountId));
 backupFailure.disk.setItem=()=>{throw Error('quota');};
 assert.equal((await backupFailure.subject.resolveConflict({choice:'cloud',expectedCloudRevision:1})).lastError,'CONFLICT_BACKUP_UNWRITABLE');
 assert.equal(backupFailure.local.get().coins,99);assert.deepEqual(documents.get(backupFailure.accountId),beforeBackupFailure);
 const chooseRetry=selectionScenario('retry');await chooseRetry.subject.sync();let dropSelectionResponse=true;
 chooseRetry.subject.dispose();
 const chooseLoss=client({accountId:chooseRetry.accountId,disk:chooseRetry.disk,local:chooseRetry.local,http:{
   read:args=>chooseRetry.http.read(args),write:async(...args)=>{const result=await chooseRetry.http.write(...args);
     if(dropSelectionResponse){dropSelectionResponse=false;throw Error('response lost');}return result;}}});
 await chooseLoss.sync();assert.equal((await chooseLoss.resolveConflict({choice:'local',expectedCloudRevision:1})).phase,'offline');
 chooseLoss.dispose();const selectionRestart=client({accountId:chooseRetry.accountId,disk:chooseRetry.disk,local:chooseRetry.local,http:chooseRetry.http});
 assert.equal((await selectionRestart.sync()).phase,'synced');assert.equal(documents.get(chooseRetry.accountId).revision,2);
 console.log('Cloud save foundation: real local HTTP contract, account isolation, full snapshot/receipts, new-device restore, offline retry, lost-response idempotency, concurrent conflict retention, first binding conflict, download/local-play race, corrupt/rolled-back remote, expired login, local I/O/quota failure, damaged metadata, QA/manual isolation, HTTPS and disposed-account protection passed.');
 console.log('Conflict selection: local/cloud choices, retained complete backups, stale local/remote selection, backup quota failure and lost-response restart passed.');
} finally {for(const c of clients)c.dispose();await new Promise(resolve=>server.close(resolve));}
