import assert from 'node:assert/strict';import{mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync}from'node:fs';import{tmpdir}from'node:os';import{join,resolve}from'node:path';import{spawnSync}from'node:child_process';
const root=mkdtempSync(join(tmpdir(),'sri-cloud-build-'));
try{
 const source=join(root,'ordinary'),target=join(root,'pilot'),config=join(root,'config.json');mkdirSync(source);
 writeFileSync(join(source,'build-info.json'),JSON.stringify({version:'0.1.25',contentSha256:'ordinary-hash'}));
 const disabled='window.SilkRoadCloudConfig = Object.freeze({enabled: false});';writeFileSync(join(source,'cloud-config.js'),disabled);
 const publicConfig={projectId:'demo-sri-save',apiKey:'a'.repeat(39)};
 const run=(obj,s=source,t=target)=>{writeFileSync(config,JSON.stringify(obj));return spawnSync(process.execPath,[new URL('./prepare-cloud-pilot.mjs',import.meta.url).pathname,s,t],{env:{...process.env,SILKROAD_FIREBASE_PILOT_CONFIG:config},encoding:'utf8'});};
 assert.equal(run(publicConfig).status,0);assert.equal(readFileSync(join(source,'cloud-config.js'),'utf8'),disabled);
 const overlay=readFileSync(join(target,'cloud-config.js'),'utf8');assert(overlay.includes('"enabled":true'));assert(overlay.includes('"provider":"firebase"'));assert(!overlay.includes('password'));
 assert(readFileSync(join(target,'privacy.html'),'utf8').includes('Cloud Firestore'));
 for(const field of ['password','refreshToken','private_key','credentials'])assert.notEqual(run({...publicConfig,[field]:'must-not-bundle'}).status,0);
 assert.notEqual(run({...publicConfig,apiKey:'bad'}).status,0);assert.notEqual(run(publicConfig,source,source).status,0);
 assert.equal(JSON.parse(readFileSync(join(target,'build-info.json'),'utf8')).profile,'invited-firebase-cloud-pilot');
 console.log('Cloud pilot build: isolated overlay, disabled ordinary config, public-only settings, credential rejection and dedicated privacy notice passed.');
}finally{rmSync(root,{recursive:true,force:true});}
