import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
const require=createRequire(resolve(process.env.FIREBASE_TEST_DEPS || 'apps/save-service/firebase/package.json'));
const {initializeTestEnvironment,assertFails,assertSucceeds}=require('@firebase/rules-unit-testing');
const {doc,getDoc,setDoc,updateDoc,deleteDoc,writeBatch,serverTimestamp,collection,getDocs}=require('firebase/firestore');
const rules=readFileSync(new URL('../firestore.rules',import.meta.url),'utf8').replace('request.auth.uid in []',"request.auth.uid in ['player-a', 'player-b']");
const env=await initializeTestEnvironment({projectId:'demo-sri-save',firestore:{host:'127.0.0.1',port:8186,rules}});
try {
 await env.clearFirestore();
 const a=env.authenticatedContext('player-a').firestore(),b=env.authenticatedContext('player-b').firestore(),
  stranger=env.authenticatedContext('not-invited').firestore(),anon=env.unauthenticatedContext().firestore();
 const path='players/player-a/saves/main',receipt=id=>`players/player-a/operations/${id}`;
 const make=(rev,id)=>({schemaVersion:1,revision:rev,updatedAt:serverTimestamp(),clientVersion:'pilot',operationId:id,
  payloadDigest:'a'.repeat(64),fingerprint:'b'.repeat(64),payload:{board:['gen_mill_01',null],coins:33,gems:36,stamina:99,completedOrders:3,generationCount:7,rewardItems:['gem_1']}});
 const atomic=(db,d)=>{const batch=writeBatch(db);batch.set(doc(db,path),d);batch.set(doc(db,receipt(d.operationId)),d);return batch.commit();};
 assert.equal((await assertSucceeds(getDoc(doc(a,path)))).exists(),false);
 await assertFails(getDoc(doc(b,path)));await assertFails(getDoc(doc(anon,path)));
 await assertFails(getDoc(doc(stranger,'players/not-invited/saves/main')));
 await assertFails(setDoc(doc(a,path),make(1,'initial-only-head')));
 await assertFails(setDoc(doc(a,receipt('receipt-only-one')),make(1,'receipt-only-one')));
 const first=make(1,'initial-valid-op');await assertSucceeds(atomic(a,first));
 const head=(await getDoc(doc(a,path))).data();const retained=(await getDoc(doc(a,receipt(first.operationId)))).data();assert.deepEqual(head,retained);
 await assertFails(getDocs(collection(a,'players/player-a/saves')));
 await assertFails(deleteDoc(doc(a,path)));await assertFails(deleteDoc(doc(a,receipt(first.operationId))));
 await assertFails(updateDoc(doc(a,receipt(first.operationId)),{'payload.coins':999}));
 await assertFails(atomic(a,make(3,'skipped-revision')));
 await assertFails(atomic(a,{...make(2,'invalid-resource'),payload:{...first.payload,coins:-1}}));
 await assertFails(atomic(a,{...make(2,'extra-field-test'),extra:true}));
 await assertFails(atomic(a,make(2,first.operationId)));
 const outcomes=await Promise.allSettled([atomic(a,make(2,'concurrent-first')),atomic(a,make(2,'concurrent-second'))]);
 assert.equal(outcomes.filter(v=>v.status==='fulfilled').length,1,'Exactly one writer may advance the same revision');
 assert.equal((await getDoc(doc(a,path))).data().revision,2);
 assert.equal((await getDoc(doc(a,receipt(first.operationId)))).data().revision,1,'Original retry receipt survives later revisions');
 console.log('Official Firestore emulator: atomic head+receipt, initial/next revision, cross-account/anonymous/invitation denial, no listing/deletion/receipt edits, malformed writes and concurrent writers passed.');
} finally {await env.cleanup();}
