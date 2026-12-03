import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {webcrypto} from 'node:crypto';
function load(name){const module={exports:{}};runInNewContext(readFileSync(new URL('../../../../game/playable-v0.1/'+name,import.meta.url),'utf8'),{module,crypto:webcrypto,TextEncoder,AbortController,URLSearchParams,setTimeout,clearTimeout});return module.exports;}
function disk(){const m=new Map();return {m,get length(){return m.size},key:i=>[...m.keys()][i]??null,getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k)};}
const {createAuth}=load('firebase-cloud.js'),{createLifecycle}=load('account-deletion.js');
let credential=null, uid='alpha', password='eight-or-more', removed=false, resetExists=true;
const calls=[],sessionStore={get:async()=>credential,put:async v=>{credential=v},remove:async()=>{credential=null}};
const authOptions={config:{projectId:'demo-sri-save',apiKey:'a'.repeat(39)},sessionStore,fetchImpl:async(url,opts)=>{
 const b=url.includes('securetoken')?Object.fromEntries(new URLSearchParams(opts.body)):JSON.parse(opts.body);calls.push({url,b});let value,status=200;
 if(url.includes('securetoken')){value=removed?{error:{message:'USER_NOT_FOUND'}}:{token_type:'Bearer',user_id:uid,id_token:'only-memory-access',refresh_token:'encrypted-refresh',expires_in:'3600'};status=removed?400:200;}
 else if(url.includes('sendOobCode')){value=resetExists?{}:{error:{message:'EMAIL_NOT_FOUND'}};status=resetExists?200:400;}
 else if(url.includes('accounts:delete')){value=removed?{error:{message:'USER_NOT_FOUND'}}:{};status=removed?400:200;removed=true;}
 else if(b.password!==password){value={error:{message:'INVALID_LOGIN_CREDENTIALS'}};status=400;}
 else value={localId:uid,email:b.email,idToken:'only-memory-access',refreshToken:'encrypted-refresh',expiresIn:'3600'};
 return new Response(JSON.stringify(value),{status});
}};
let auth=createAuth(authOptions);await auth.restore();
await assert.rejects(auth.signUp({username:'qa@example.test',password:'short'}),e=>e.code==='WEAK_PASSWORD');
await auth.signUp({username:'qa@example.test',password});assert(calls.at(-1).url.includes('accounts:signUp'));
assert.equal(auth.profile().email,'qa@example.test');assert(!credential.includes(password));assert(!credential.includes('only-memory-access'));
await auth.sendPasswordReset('qa@example.test');assert.equal(calls.at(-1).b.requestType,'PASSWORD_RESET');resetExists=false;await auth.sendPasswordReset('missing@example.test');
uid='beta';await assert.rejects(auth.reauthenticate({password,expectedAccountId:'alpha'}),e=>e.code==='AUTH_IDENTITY_CHANGED');assert.equal(auth.accountId(),'alpha');uid='alpha';
await assert.rejects(auth.reauthenticate({password:'wrong',expectedAccountId:'alpha'}),e=>e.code==='AUTH_REQUIRED');

// Cloud removal succeeds, identity deletion response is lost, then the app restarts.
const storage=disk(),events=[];let loseResponse=true,localFails=true;
const transportFor=()=>({beginDeletion:async()=>events.push('freeze-cloud'),eraseCloudData:async()=>events.push('erase-cloud')});
const wrapped={accountId:()=>auth.accountId(),reauthenticate:v=>auth.reauthenticate(v),signOut:v=>auth.signOut(v),deleteAccount:async(...args)=>{await auth.deleteAccount(...args);if(loseResponse){loseResponse=false;throw Object.assign(Error(),{code:'NETWORK_UNAVAILABLE'})}}};
const options={namespace:'accounts-test',storage,auth:wrapped,transportFor,freeze:()=>events.push('freeze-local'),completeLocal:async()=>{if(localFails)throw Error('disk unavailable');events.push('erase-local');return {reloadRequired:true}}};
let lifecycle=createLifecycle(options);
await assert.rejects(lifecycle.run({accountId:'alpha',password:'wrong'}),e=>e.code==='AUTH_REQUIRED');assert.equal(lifecycle.pending(),null);assert.equal(events.length,0);
await assert.rejects(lifecycle.run({accountId:'alpha',password}),e=>e.code==='NETWORK_UNAVAILABLE');assert.equal(lifecycle.pending().stage,'identity');assert(credential,'Refresh credential survives lost response');
assert(!JSON.stringify([...storage.m]).includes(password));assert(!JSON.stringify([...storage.m]).includes('encrypted-refresh'));
auth=createAuth(authOptions);await auth.restore();lifecycle=createLifecycle(options);
await assert.rejects(lifecycle.run({accountId:'beta',password}),e=>e.code==='ACCOUNT_CHANGED');
await assert.rejects(lifecycle.run({accountId:'alpha',password}),/disk unavailable/);assert.equal(lifecycle.pending().stage,'local');assert.equal(credential,null);
// A different signed-in account must survive retrying the already-deleted account.
uid='beta';await auth.signIn({username:'b@example.test',password});localFails=false;
assert.equal((await lifecycle.run({accountId:'alpha'})).reloadRequired,true);assert.equal(auth.accountId(),'beta');assert.equal(lifecycle.pending(),null);
assert.equal(events.filter(e=>e==='erase-cloud').length,1);
// A fresh auth object must read the protected session before scoped sign-out.
const unread=createAuth(authOptions);await assert.rejects(unread.signOut('alpha'),e=>e.code==='AUTH_CANCELLED');assert(credential);
const unreadable=createAuth({...authOptions,sessionStore:{...sessionStore,get:async()=>{throw Error('unreadable')}}});await assert.rejects(unreadable.signOut('alpha'),e=>e.code==='SESSION_UNREADABLE');assert(credential);

// Delete account A's queue/backups, native generations and guide, preserving B and guest.
const {createVault}=load('save-vault.js'),{createSlots}=load('account-save-slots.js'),{eraseAccountStorage}=load('cloud-save.js');
const base='silkroad_tavern_proto_v02',state=JSON.stringify({board:['gen_mill_01',null],coins:15,gems:36,stamina:99,completedOrders:2,generationCount:5});
const sd=disk(),nativeDisk=new Map();sd.setItem(base,state);
const native={read:async({key})=>({hasFiles:nativeDisk.has(key),snapshots:nativeDisk.get(key)??[]}),write:async({key,payload})=>{nativeDisk.set(key,[{payload,revision:JSON.parse(payload)._saveVault.revision}])},eraseAccount:async({key})=>nativeDisk.delete(key)};
const vault=createVault({storage:sd,nativeProvider:()=>native});const slots=createSlots({storage:sd,vault,namespace:'scope'});await slots.prepare();
const a=await slots.keyFor('alpha'),b=await slots.keyFor('beta');await slots.select('alpha',{useGuestProgress:true});await vault.prepare(b);vault.write(b,state);await vault.flush();
const guide='silkroad_new_player_guide_v1_'+a.slice((base+'_').length);sd.setItem(guide,'{"dismissed":true}');
const ac='scope:alpha',bc='scope:beta';for(const id of [ac,bc]){sd.setItem(`silkroad_cloud_sync_v1:${encodeURIComponent(id)}:${base}`,'queue');sd.setItem(`silkroad_cloud_conflict_v1:${encodeURIComponent(id)}:backup`,'backup');}
eraseAccountStorage({storage:sd,accountId:ac});await slots.forgetAccount('alpha');assert.equal(sd.getItem(a),null);assert.equal(sd.getItem(guide),null);assert(!nativeDisk.has(a));assert(sd.getItem(b));assert(nativeDisk.has(b));assert(sd.getItem(base));assert(sd.getItem(`silkroad_cloud_sync_v1:${encodeURIComponent(bc)}:${base}`));
await assert.rejects(vault.eraseAccount(base));await assert.rejects(vault.eraseAccount(base+'_qa'));

// A delayed native read cannot resurrect a deleted account.
let release;const racing=createVault({storage:disk(),nativeProvider:()=>({...native,read:()=>new Promise(r=>{release=r})})});
const preparing=racing.prepare(a);await racing.eraseAccount(a);release({hasFiles:false,snapshots:[]});await assert.rejects(preparing,/removed during loading/);assert.equal(racing.read(a),null);
console.log('Public accounts: signup/reset, wrong-password and UID protection, lost delete response/restart, local cleanup retry, account isolation and delayed native-read deletion race passed.');
