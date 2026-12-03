import assert from 'node:assert/strict';import{mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync,copyFileSync}from'node:fs';import{tmpdir}from'node:os';import{join}from'node:path';import{spawnSync}from'node:child_process';import{runInNewContext}from'node:vm';
const root=mkdtempSync(join(tmpdir(),'sri-public-build-'));
try{
 const source=join(root,'source'),target=join(root,'standard'),scripts=join(root,'scripts'),pub=join(root,'public');for(const p of [source,scripts,pub])mkdirSync(p);
 const disabled='window.SilkRoadCloudConfig = Object.freeze({ enabled: false });';writeFileSync(join(source,'cloud-config.js'),disabled);writeFileSync(join(source,'build-info.json'),JSON.stringify({version:'0.1.26',contentSha256:'base'}));
 copyFileSync(new URL('./prepare-public-accounts.mjs',import.meta.url),join(scripts,'prepare-public-accounts.mjs'));
 const settings={projectId:'demo-sri-save',apiKey:'a'.repeat(39)};
 const run=(config,s=source,t=target)=>{writeFileSync(join(pub,'firebase.json'),JSON.stringify(config));return spawnSync(process.execPath,[join(scripts,'prepare-public-accounts.mjs'),s,t],{encoding:'utf8'})};
 assert.equal(run(settings).status,0);assert.equal(readFileSync(join(source,'cloud-config.js'),'utf8'),disabled);
 const window={};runInNewContext(readFileSync(join(target,'cloud-config.js'),'utf8'),{window});assert.equal(window.SilkRoadCloudConfig.accountManagement,true);assert.equal(window.SilkRoadCloudConfig.envId,'demo-sri-save-public');assert.equal(window.SilkRoadCloudConfig.pilot,undefined);
 for(const name of ['password','refreshToken','private_key','credentials'])assert.notEqual(run({...settings,[name]:'forbidden'}).status,0);
 assert.notEqual(run(settings,source,source).status,0);assert.equal(JSON.parse(readFileSync(join(target,'build-info.json'),'utf8')).profile,'standard-public-accounts');
 const gradle=readFileSync(new URL('../android/app/build.gradle',import.meta.url),'utf8');assert(gradle.includes("standard.assets.srcDir(layout.buildDirectory.dir('generated/publicAccountAssets'))"));assert(gradle.includes("task.name == 'mergeStandardReleaseAssets'"));
 console.log('Public account build: standard debug/release overlay, separate namespace, disabled preview/manual source and credential rejection passed.');
}finally{rmSync(root,{recursive:true,force:true})}
