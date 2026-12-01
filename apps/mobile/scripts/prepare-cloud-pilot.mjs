import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {resolve} from 'node:path';
const [sourceArg,targetArg]=process.argv.slice(2);
if(!sourceArg||!targetArg||!process.env.SILKROAD_FIREBASE_PILOT_CONFIG)throw Error('Public pilot config, source and output required');
const source=resolve(sourceArg),target=resolve(targetArg);
if(source===target)throw Error('Pilot overlay must not overwrite ordinary assets');
const value=JSON.parse(readFileSync(process.env.SILKROAD_FIREBASE_PILOT_CONFIG,'utf8'));
if(Object.keys(value).some(k=>!['projectId','apiKey','databaseId','appId'].includes(k))
 ||!/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(value.projectId??'')
 ||!/^[A-Za-z0-9_-]{30,128}$/.test(value.apiKey??'')
 ||(value.databaseId??'(default)')!=='(default)')throw Error('Invalid public pilot configuration; no account or administrator credentials allowed');
const buildInfo=JSON.parse(readFileSync(resolve(source,'build-info.json'),'utf8'));
const normal=readFileSync(resolve(source,'cloud-config.js'),'utf8');
if(!/enabled:\s*false/.test(normal))throw Error('Ordinary cloud config must stay disabled');
const firebase={projectId:value.projectId,apiKey:value.apiKey,databaseId:'(default)'};
const config={enabled:true,pilot:true,provider:'firebase',envId:value.projectId,firebase,clientVersion:buildInfo.version+'-firebase-pilot',syncIntervalMs:15000};
mkdirSync(target,{recursive:true});
writeFileSync(resolve(target,'cloud-config.js'),'window.SilkRoadCloudConfig=Object.freeze('+JSON.stringify(config)+');\n');
writeFileSync(resolve(target,'privacy.html'),readFileSync(new URL('../pilot/privacy.html',import.meta.url),'utf8'));
buildInfo.profile='invited-firebase-cloud-pilot';buildInfo.baseContentSha256=buildInfo.contentSha256;delete buildInfo.contentSha256;
writeFileSync(resolve(target,'build-info.json'),JSON.stringify(buildInfo,null,2)+'\n');
console.log('Prepared isolated Firebase pilot overlay; ordinary assets remain unchanged.');
