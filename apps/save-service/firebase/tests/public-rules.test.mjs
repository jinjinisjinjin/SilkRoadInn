import assert from 'node:assert/strict';import{readFileSync}from'node:fs';import{createRequire}from'node:module';import{resolve}from'node:path';import{runInNewContext}from'node:vm';import{webcrypto}from'node:crypto';
const require=createRequire(resolve(process.env.FIREBASE_TEST_DEPS||'apps/save-service/firebase/package.json'));
const {initializeTestEnvironment,assertFails,assertSucceeds}=require('@firebase/rules-unit-testing');
const {doc,getDoc,setDoc,deleteDoc,writeBatch,serverTimestamp,getDocs,collection}=require('firebase/firestore');
const source=readFileSync(new URL('../firestore.rules',import.meta.url),'utf8');
const rules=source.replace('request.auth.uid in []',"request.auth.uid in ['pilot-user']").replace('function publicEnabled() { return false; }','function publicEnabled() { return true; }');
const env=await initializeTestEnvironment({projectId:'demo-sri-save',firestore:{host:'127.0.0.1',port:8186,rules}});
const now=Math.floor(Date.now()/1000),context=(id,age=0)=>env.authenticatedContext(id,{auth_time:now-age}).firestore();
function load(name){const module={exports:{}};runInNewContext(readFileSync(new URL('../../../../game/playable-v0.1/'+name,import.meta.url),'utf8'),{module,crypto:webcrypto,TextEncoder,AbortController,URLSearchParams,setTimeout,clearTimeout});return module.exports;}
const {createTransport}=load('firebase-cloud.js'),{inspect}=load('save-vault.js');
const token=(uid,age=0)=>[{alg:'none',typ:'JWT'},{sub:uid,user_id:uid,aud:'demo-sri-save',iss:'https://securetoken.google.com/demo-sri-save',iat:now,auth_time:now-age,exp:now+3600,firebase:{sign_in_provider:'password'}}].map(v=>Buffer.from(JSON.stringify(v)).toString('base64url')).join('.')+'.';
const makeTransport=(uid,age=0)=>createTransport({config:{projectId:'demo-sri-save',apiKey:'a'.repeat(39)},accountId:uid,publicAccounts:true,getAccessToken:async()=>token(uid,age),inspectSnapshot:inspect,fetchImpl:(url,opts)=>fetch(url.replace('https://firestore.googleapis.com','http://127.0.0.1:8186'),opts)});
try{
 await env.clearFirestore();const a=context('public-a'),b=context('public-b'),stale=context('public-a',600),pilot=context('pilot-user');const path='accounts/public-a/saves/main',marker='accountDeletions/public-a';
 await assertSucceeds(getDoc(doc(a,path)));await assertFails(getDoc(doc(b,path)));await assertFails(getDoc(doc(pilot,'accounts/pilot-user/saves/main')));await assertFails(getDocs(collection(a,'accounts/public-a/receipts')));
 const transport=makeTransport('public-a'),payload={board:['gen_mill_01',null],coins:33,gems:36,stamina:99,completedOrders:3,generationCount:7};
 const op={schemaVersion:1,baseRevision:0,operationId:'public-first-op-000',clientVersion:'accounts',payload};
 const first=await transport.write(op);assert.equal(first.revision,1);assert.equal((await transport.write(op)).revision,1);
 await assert.rejects(transport.write({...op,payload:{...payload,coins:34}}),e=>e.code==='OPERATION_ID_REUSED');
 await assertFails(deleteDoc(doc(a,path)));await assertFails(setDoc(doc(a,'accounts/public-a/receipts/16'),{}));
 const races=await Promise.allSettled(['a','b'].map(v=>transport.write({...op,baseRevision:1,operationId:'public-race-0000'+v})));assert.equal(races.filter(v=>v.status==='fulfilled').length,1);assert.equal(races.find(v=>v.status==='rejected').reason.code,'CLOUD_CONFLICT');
 for(let revision=3;revision<=20;revision++)await transport.write({...op,baseRevision:revision-1,operationId:'public-revision-'+String(revision).padStart(3,'0')});
 assert.equal((await transport.read()).revision,20);await assert.rejects(transport.write(op),e=>e.code==='CLOUD_CONFLICT');
 await env.withSecurityRulesDisabled(async c=>{const docs=await getDocs(collection(c.firestore(),'accounts/public-a/receipts'));assert.equal(docs.size,16)});
 await assertFails(setDoc(doc(stale,marker),{version:1,requestedAt:serverTimestamp()}));await assertFails(setDoc(doc(b,marker),{version:1,requestedAt:serverTimestamp()}));await assertFails(setDoc(doc(a,marker),{version:1,requestedAt:serverTimestamp(),email:'forbidden'}));
 // Receipt-only writes and forged head advances are denied.
 const old=(await getDoc(doc(a,path))).data();await assertFails(setDoc(doc(a,path),{...old,revision:21,updatedAt:serverTimestamp()}));await assertFails(setDoc(doc(a,'accounts/public-a/receipts/5'),{...old,revision:21,updatedAt:serverTimestamp()}));
 await transport.beginDeletion();await transport.beginDeletion();await assertFails(deleteDoc(doc(a,marker)));await assertFails(setDoc(doc(a,marker),{version:1,requestedAt:serverTimestamp()}));
 await assert.rejects(transport.write({...op,baseRevision:20,operationId:'frozen-write-0000'}),e=>e.code==='ACCOUNT_DELETION_PENDING');await assert.rejects(transport.read(),e=>e.code==='ACCOUNT_DELETION_PENDING');
 await assertFails(deleteDoc(doc(stale,path)));await transport.eraseCloudData();await transport.eraseCloudData();
 await env.withSecurityRulesDisabled(async c=>{for(const col of ['saves','receipts'])assert.equal((await getDocs(collection(c.firestore(),'accounts/public-a/'+col))).size,0);assert.equal((await getDoc(doc(c.firestore(),marker))).data().version,1)});
 // Even a still-valid old token cannot recreate progress after removal.
 const batch=writeBatch(a);batch.set(doc(a,path),{...old,revision:1,updatedAt:serverTimestamp()});batch.set(doc(a,'accounts/public-a/receipts/1'),{...old,revision:1,updatedAt:serverTimestamp()});await assertFails(batch.commit());
 console.log('Public rules/REST: ownership, pilot isolation, atomic concurrency, 16-receipt wrap/retry, recent authentication, bounded idempotent deletion and old-token resurrection denial passed.');
}finally{await env.cleanup()}
