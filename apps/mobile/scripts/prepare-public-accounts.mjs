import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
const [sourceArg,targetArg]=process.argv.slice(2);
const configFile=fileURLToPath(new URL('../public/firebase.json',import.meta.url));
if(!sourceArg||!targetArg)throw Error('Source and output required');
const source=resolve(sourceArg),target=resolve(targetArg);
if(source===target)throw Error('Public overlay must not overwrite source assets');
const firebase=JSON.parse(readFileSync(configFile,'utf8'));
if(Object.keys(firebase).some(k=>!['projectId','apiKey','databaseId','appId'].includes(k))
 ||!/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(firebase.projectId??'')
 ||!/^[A-Za-z0-9_-]{30,128}$/.test(firebase.apiKey??'')
 ||(firebase.databaseId??'(default)')!=='(default)')throw Error('Only public Firebase project settings may be bundled');
if(!/enabled:\s*false/.test(readFileSync(resolve(source,'cloud-config.js'),'utf8')))throw Error('Source preview config must stay disabled');
const info=JSON.parse(readFileSync(resolve(source,'build-info.json'),'utf8'));
const config={enabled:true,accountManagement:true,provider:'firebase',envId:firebase.projectId+'-public',firebase,clientVersion:info.version,syncIntervalMs:15000};
mkdirSync(target,{recursive:true});
writeFileSync(resolve(target,'cloud-config.js'),'window.SilkRoadCloudConfig=Object.freeze('+JSON.stringify(config)+');\n');
info.profile='standard-public-accounts';info.baseContentSha256=info.contentSha256;delete info.contentSha256;
writeFileSync(resolve(target,'build-info.json'),JSON.stringify(info,null,2)+'\n');
console.log('Prepared optional public accounts for the standard application only.');
