import {readFile,lstat,realpath,readdir,mkdir,open} from 'node:fs/promises';
import {createHash,randomUUID} from 'node:crypto';
import {createConnection} from 'node:net';
import {spawn,execFileSync} from 'node:child_process';
import {resolve,join,relative,isAbsolute,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {publishJson,readPrivateJson,canonical} from './durable-chain.mjs';
import {acquireOwnedLock,observeProcess} from './restart-state.mjs';

const workspace=resolve(fileURLToPath(new URL('../',import.meta.url)));
const roles=['research','emulators','app'];
const ports={research:[8000],emulators:[4000,4400,5001,8081,9099,9199],app:[5173]};
const project='fyp-inventory-and-logistics',bucket=project+'.firebasestorage.app';
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const samePath=(a,b)=>typeof a==='string'&&typeof b==='string'&&resolve(a).toLowerCase()===resolve(b).toLowerCase();
const digest=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const fail=()=>{throw Error('Local parcel settings, ownership or saved test data require attention.');};
const profile=c=>hash(canonical({projectId:c.projectId,bucket:c.bucket,qaRoot:resolve(c.qaRoot),runtimeRoot:resolve(c.runtimeRoot)}));
const within=(root,path)=>{const rel=relative(resolve(root),resolve(path));return !!rel&&!rel.startsWith('..')&&!isAbsolute(rel);};
const exact=(value,keys)=>{if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!keys.includes(k))||keys.some(k=>!Object.hasOwn(value,k)))fail();};
const allowedEnv=new Set(['APPDATA','COMSPEC','HOME','HOMEDRIVE','HOMEPATH','JAVA_HOME','LANG','LC_ALL','LOCALAPPDATA','OS','PATH','PATHEXT','PROGRAMFILES','PROGRAMFILES(X86)','SYSTEMDRIVE','SYSTEMROOT','TEMP','TMP','TMPDIR','USERPROFILE','WINDIR']);
const laptopProfile='parcel_msi_laptop_v6',laptopStartupMiB=1280,laptopScript='research/serve_parcel_msi.py';
const exportName=/^firebase-export-\d{13}[A-Za-z0-9]{6}$/;

export function validateLocalParcelConfig(value){
 exact(value,['schema','enabled','projectId','bucket','appRoot','qaRoot','pythonPath','manifestMain','manifestQA','manifestSha256','token','runtimeRoot','qaPins',...(value&&Object.hasOwn(value,'researchProfileSha256')?['researchProfileSha256']:[])]);
 if(value.schema!=='iilas-local-parcel-launcher-1.0'||value.enabled!==true||value.projectId!==project||value.bucket!==bucket||
 !samePath(value.appRoot,join(workspace,'iilas-fyp'))||!samePath(value.qaRoot,'C:/Users/Home/iilas-qa-20261106')||
 !samePath(value.pythonPath,'C:/Users/Home/.venvs/iilas-fyp/Scripts/python.exe')||!samePath(value.runtimeRoot,'C:/Users/Home/IILAS-parcel-runtime')||
 !within(join(value.appRoot,'outputs'),value.manifestMain)||!within(join(value.qaRoot,'outputs'),value.manifestQA)||
 !digest(value.manifestSha256)||!digest(value.token))fail();
 if(Object.hasOwn(value,'researchProfileSha256')&&!digest(value.researchProfileSha256))fail();
 if(!value.qaPins||typeof value.qaPins!=='object'||Array.isArray(value.qaPins)||Object.keys(value.qaPins).length>512)fail();
 for(const [path,pin]of Object.entries(value.qaPins)){
  if(!/^(?:(?:src|lib|scripts|app|vendor)\/[A-Za-z0-9_./-]+|(?:firebase-config|demo-environment|demo-allowlist|firebase|package(?:-lock)?|tsconfig(?:\.app)?)\.json|vite\.config\.ts)$/.test(path)||path.split('/').some(p=>!p||p==='.'||p==='..')||!digest(pin))fail();
 }
 return value;
}
async function regular(root,path,max=16*1024*1024){
 if(!within(root,path))fail();let current=resolve(root);
 for(const part of relative(current,resolve(path)).split(/[\\/]/)){current=join(current,part);if((await lstat(current)).isSymbolicLink())fail();}
 const info=await lstat(path);if(!info.isFile()||info.nlink!==1||info.size<1||info.size>max||!samePath(await realpath(path),path))fail();
 return readFile(path);
}
async function loadConfig({configPath,configSha256}){
 if(process.platform!=='win32'||Number(process.versions.node.split('.')[0])!==22||!digest(configSha256))fail();
 const bytes=await readFile(configPath);if(hash(bytes)!==configSha256||bytes.length>512*1024)fail();
 const c=validateLocalParcelConfig(JSON.parse(bytes));await regular(c.runtimeRoot,configPath,512*1024);
 const main=await regular(c.appRoot,c.manifestMain,65536),qa=await regular(c.qaRoot,c.manifestQA,65536);
 if(hash(main)!==c.manifestSha256||!main.equals(qa))fail();
 const manifest=JSON.parse(main);
 if(manifest.kind!=='parcel_local_evaluation_bundle_v1'||manifest.contract?.operationally_approved!==false||manifest.contract?.acceptance_sha256!==null||!manifest.code||Object.keys(manifest.code).length!==82)fail();
 for(const [name,pin]of Object.entries(manifest.code)){
  if(!digest(pin)||hash(await regular(c.appRoot,join(c.appRoot,name),1024*1024))!==pin||hash(await regular(c.qaRoot,join(c.qaRoot,name),1024*1024))!==pin)fail();
 }
 for(const key of ['warmBundle','descriptor']){
  const value=manifest[key];if(!value||!digest(value.sha256))fail();
  for(const root of [c.appRoot,c.qaRoot])if(hash(await regular(root,join(root,value.repo_path),1024*1024))!==value.sha256)fail();
 }
 for(const [name,pin]of Object.entries(c.qaPins))if(hash(await regular(c.qaRoot,join(c.qaRoot,name)))!==pin)fail();
 if(c.researchProfileSha256&&hash(await regular(c.appRoot,join(c.appRoot,laptopScript),65536))!==c.researchProfileSha256)fail();
 const web=JSON.parse(await regular(c.qaRoot,join(c.qaRoot,'demo-environment.json'),65536));
 const options=JSON.parse(await regular(c.qaRoot,join(c.qaRoot,'firebase-config.json'),65536));
 const firebase=JSON.parse(await regular(c.qaRoot,join(c.qaRoot,'firebase.json'),65536));
 if(web.mode!=='local-emulator'||options.projectId!==project||options.storageBucket!==bucket)fail();
 for(const [name,port]of Object.entries({auth:9099,firestore:8081,functions:5001,storage:9199}))if(firebase.emulators?.[name]?.host!=='127.0.0.1'||firebase.emulators[name].port!==port)fail();
 return c;
}
function occupancy(port){return new Promise(done=>{const socket=createConnection({host:'127.0.0.1',port});socket.setTimeout(1000);socket.once('connect',()=>{socket.destroy();done('occupied');});socket.once('timeout',()=>{socket.destroy();done('blocked');});socket.once('error',e=>done(e.code==='ECONNREFUSED'?'absent':'blocked'));});}
async function request(url,options={},timeout=10000){return fetch(url,{...options,redirect:'error',signal:AbortSignal.timeout(timeout)});}
async function json(url,options={},timeout){const r=await request(url,options,timeout);if(!r.ok)fail();return r.json();}
const ps=source=>execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',source],{encoding:'utf8',windowsHide:true,timeout:15000,stdio:['ignore','pipe','pipe']}).trim();
function args(command){const values=command.trim().match(/"[^"]*"|[^\s"]+/g)??[];if(values.join(' ').replaceAll(/\s+/g,' ')!==command.trim().replaceAll(/\s+/g,' '))fail();return values.map(v=>v.startsWith('"')?v.slice(1,-1):v);}
function sameArgs(actual,expected){return actual.length===expected.length&&actual.every((v,i)=>v===expected[i]||samePath(v,expected[i]));}
export function validateParcelListeners(rows,wantedPorts,ids){
 if(!Array.isArray(rows))fail();
 for(const port of wantedPorts){const listeners=rows.filter(p=>p.port===port),owners=new Set(listeners.map(p=>p.pid));
  if(listeners.length<1||listeners.length>2||!listeners.some(p=>p.address==='127.0.0.1')||new Set(listeners.map(p=>p.address)).size!==listeners.length||owners.size!==1||listeners.some(p=>!['127.0.0.1','::1'].includes(p.address)||!ids.has(p.pid)))fail();
 }
 return true;
}
function family(owner,wantedPorts){
 const query=`$ErrorActionPreference='Stop';$all=@(Get-CimInstance Win32_Process);$root=@($all|Where-Object {$_.ProcessId -eq ${owner.pid}});if($root.Count -ne 1){throw 'Root missing'};$ids=New-Object 'System.Collections.Generic.HashSet[int]';$null=$ids.Add(${owner.pid});do{$added=$false;foreach($p in $all){if($ids.Contains([int]$p.ParentProcessId)-and -not $ids.Contains([int]$p.ProcessId)){$null=$ids.Add([int]$p.ProcessId);$added=$true}}}while($added);$related=@($all|Where-Object {$ids.Contains([int]$_.ProcessId)}|ForEach-Object {$p=Get-Process -Id $_.ProcessId -ErrorAction Stop;[pscustomobject]@{pid=[int]$_.ProcessId;parent=[int]$_.ParentProcessId;exe=$_.ExecutablePath;command=$_.CommandLine;startTicks=$p.StartTime.ToUniversalTime().Ticks.ToString()}});$listeners=@(Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue|Where-Object {$_.LocalPort -in @(${wantedPorts.join(',')})}|ForEach-Object {[pscustomobject]@{pid=[int]$_.OwningProcess;port=[int]$_.LocalPort;address=$_.LocalAddress}});[pscustomobject]@{related=$related;listeners=$listeners}|ConvertTo-Json -Compress -Depth 4`;
 const result=JSON.parse(ps(query)),root=result.related.find(p=>p.pid===owner.pid);
 if(!root||root.startTicks!==owner.startTicks||!samePath(root.exe,owner.exe)||!sameArgs(args(root.command).slice(1),owner.args)||result.related.length>64)fail();
 const ids=new Set(result.related.map(p=>p.pid));
 for(const p of result.related)if(BigInt(p.startTicks)<BigInt(owner.startTicks))fail();
 validateParcelListeners(result.listeners,wantedPorts,ids);
 if(canonical(observeProcess(owner.pid))!==canonical({pid:owner.pid,startTicks:owner.startTicks}))fail();
 return result;
}
const ownerPath=(c,role)=>join(c.runtimeRoot,'owners',role+'.private.json');
async function ownerRecord(c,role,configSha256){
 const owner=await readPrivateJson(ownerPath(c,role),65536);
 if(owner.schema!=='iilas-parcel-owned-service-1.0'||owner.role!==role||owner.configSha256!==configSha256||!within(join(c.runtimeRoot,'runs'),owner.runDirectory)||!Number.isSafeInteger(owner.pid)||!/^\d{17,19}$/.test(owner.startTicks))fail();
 const expected=recipe(c,role,owner.runDirectory,owner.checkpointDirectory);
 if(!samePath(owner.exe,expected.exe)||!samePath(owner.cwd,expected.cwd)||!sameArgs(owner.args,expected.args))fail();
 return owner;
}
function parcelOwnerProcessState(owner,observe){
 if(!Number.isSafeInteger(owner.pid)||owner.pid<1||typeof owner.startTicks!=='string'||!/^\d{17,19}$/.test(owner.startTicks))fail();
 const current=observe(owner.pid);if(current!==null&&(!current||current.pid!==owner.pid||typeof current.startTicks!=='string'||!/^\d{17,19}$/.test(current.startTicks)))fail();
 return current!==null&&current.startTicks===owner.startTicks?'alive':'dead';
}
export async function inspectAbsentParcelOwner({readOwner,observe=observeProcess}){
 let owner;try{owner=await readOwner();}catch(error){return {state:error.code==='ENOENT'?'absent':'blocked'};}
 try{return {state:parcelOwnerProcessState(owner,observe)==='alive'?'blocked':'absent'};}catch{return {state:'blocked'};}
}
async function hub(c,owner){
 const familyInfo=family(owner,ports.emulators);
 const info=await json('http://127.0.0.1:4400/'),locator=await readPrivateJson(join(process.env.TEMP||process.env.TMP,'hub-'+project+'.json'),65536);
 if(info.pid!==owner.pid||locator.pid!==owner.pid||!info.origins?.includes('http://127.0.0.1:4400'))fail();
 const emulators=await json('http://127.0.0.1:4400/emulators');
 for(const [name,port]of Object.entries({auth:9099,firestore:8081,functions:5001,storage:9199}))if(emulators[name]?.host!=='127.0.0.1'||emulators[name].port!==port)fail();
 return {familyInfo,emulators};
}
async function researchHealth(c){
 const h=await json('http://127.0.0.1:8000/health',{headers:{Authorization:'Bearer '+c.token}},30000);
 if(h.parcel?.operationallyApproved!==false||
 h.parcel.resourceProfile!==(c.researchProfileSha256?laptopProfile:undefined))fail();
 return h.parcel.status;
}
async function inspect(c,role,configSha256){
 const occupied=await Promise.all(ports[role].map(occupancy));
 if(occupied.every(v=>v==='absent'))return inspectAbsentParcelOwner({readOwner:()=>ownerRecord(c,role,configSha256)});
 if(occupied.some(v=>v!=='occupied'))return {state:'blocked'};
 try{
  const owner=await ownerRecord(c,role,configSha256);family(owner,ports[role]);
  if(role==='research'){if(!['artifact_ready','busy'].includes(await researchHealth(c)))fail();}
  else if(role==='emulators')await hub(c,owner);
  else if((await request('http://127.0.0.1:5173')).status!==200)fail();
  return {state:'ready'};
 }catch{return {state:'blocked'};}
}
function environment(c,role){
 const env=Object.fromEntries(Object.entries(process.env).filter(([key])=>allowedEnv.has(key.toUpperCase())));
 if(role==='research')Object.assign(env,{IILAS_RESEARCH_TOKEN:c.token,IILAS_PARCEL_LOCAL_EVAL_MANIFEST:c.manifestMain,IILAS_PARCEL_LOCAL_EVAL_MANIFEST_SHA256:c.manifestSha256});
 if(role==='emulators')Object.assign(env,{GCLOUD_PROJECT:project,GOOGLE_CLOUD_PROJECT:project,IILAS_FYP_COMPLETION_MODE:'local-demo',IILAS_BOOTSTRAP_ADMIN_EMAIL:'choongkin6@gmail.com',FUNCTIONS_EMULATOR:'true',FIREBASE_AUTH_EMULATOR_HOST:'127.0.0.1:9099',FIRESTORE_EMULATOR_HOST:'127.0.0.1:8081',FIREBASE_STORAGE_EMULATOR_HOST:'127.0.0.1:9199',STORAGE_BUCKET_URL:bucket,RESEARCH_API_URL:'http://127.0.0.1:8000',RESEARCH_API_TOKEN:c.token,IILAS_PARCEL_LOCAL_EVAL_MANIFEST:c.manifestQA,IILAS_PARCEL_LOCAL_EVAL_MANIFEST_SHA256:c.manifestSha256,XDG_CONFIG_HOME:join(c.runtimeRoot,'cli-config'),JAVA_TOOL_OPTIONS:'-Xmx768m'});
 return env;
}
function recipe(c,role,runDirectory,checkpointDirectory){
 if(role==='research')return {exe:c.pythonPath,cwd:c.appRoot,args:['-X','utf8',join(c.appRoot,c.researchProfileSha256?laptopScript:'research/serve_parcel_local_eval.py'),'serve','--port','8000']};
 if(role==='app')return {exe:process.execPath,cwd:c.qaRoot,args:[join(c.qaRoot,'node_modules/vite/bin/vite.js'),'--config','vite.config.ts','--host','127.0.0.1','--port','5173','--strictPort']};
 if(!within(join(c.runtimeRoot,'checkpoints'),checkpointDirectory))fail();
 return {exe:process.execPath,cwd:c.qaRoot,args:[join(c.qaRoot,'node_modules/firebase-tools/lib/bin/firebase.js'),'emulators:start','--non-interactive','--project',project,'--only','auth,functions,firestore,storage','--import',checkpointDirectory,'--export-on-exit',join(runDirectory,'exit-export')]};
}
async function tree(root){
 const files={};let count=0,total=0;
 async function walk(folder){const d=await lstat(folder);if(!d.isDirectory()||d.isSymbolicLink()||!samePath(await realpath(folder),folder))fail();
  for(const name of (await readdir(folder)).sort()){const path=join(folder,name),s=await lstat(path);if(s.isSymbolicLink())fail();if(s.isDirectory())await walk(path);else{if(!s.isFile()||s.nlink!==1||s.size>64*1024*1024||++count>10000||(total+=s.size)>512*1024*1024)fail();files[relative(root,path).replaceAll('\\','/')]={bytes:s.size,sha256:hash(await readFile(path))};}}}
 await walk(root);return files;
}
async function nativeExportFiles(directory,root){
 if(!within(root,directory))fail();
 const meta=JSON.parse(await regular(directory,join(directory,'firebase-export-metadata.json'),65536));
 validateParcelExportMetadata(meta);
 for(const name of ['auth_export','firestore_export','storage_export']){const path=join(directory,name),info=await lstat(path);if(!info.isDirectory()||info.isSymbolicLink()||!samePath(await realpath(path),path))fail();}
 if((await readdir(directory)).some(name=>!['firebase-export-metadata.json','auth_export','firestore_export','storage_export'].includes(name)))fail();
 for(const path of ['auth_export/accounts.json','auth_export/config.json',meta.firestore.metadata_file])await regular(directory,join(directory,path),16*1024*1024);
 return tree(directory);
}
const checkpointMetadata=(c,directory)=>nativeExportFiles(directory,join(c.runtimeRoot,'checkpoints'));
export function validateParcelExportMetadata(meta){
 exact(meta,['version','auth','firestore','storage']);
 if(typeof meta.version!=='string'||!meta.version)fail();
 for(const name of ['auth','firestore','storage']){exact(meta[name],name==='firestore'?['version','path','metadata_file']:['version','path']);if(typeof meta[name].version!=='string'||!meta[name].version||meta[name].path!==name+'_export')fail();}
 if(meta.firestore.metadata_file!=='firestore_export/firestore_export.overall_export_metadata')fail();
 return true;
}
async function nativeExportNames(qaRoot){return (await readdir(qaRoot)).filter(name=>exportName.test(name)).sort();}
export async function findNewParcelExport({qaRoot,before}){
 if(!Array.isArray(before))fail();const names=(await nativeExportNames(qaRoot)).filter(name=>!before.includes(name));
 if(names.length!==1)fail();const source=join(qaRoot,names[0]);await nativeExportFiles(source,qaRoot);return source;
}
export async function copyVerifiedParcelExport({source,directory,sourceRoot,destinationRoot,beforeCopy}){
 source=resolve(source);directory=resolve(directory);
 if(!samePath(dirname(source),sourceRoot)||!exportName.test(relative(sourceRoot,source)))fail();
 return copyExportTree({source,directory,sourceRoot,destinationRoot,beforeCopy});
}
async function copyExportTree({source,directory,sourceRoot,destinationRoot,beforeCopy}){
 source=resolve(source);directory=resolve(directory);
 if(!samePath(dirname(directory),destinationRoot)||!within(destinationRoot,directory))fail();
 for(const root of [sourceRoot,destinationRoot]){const info=await lstat(root);if(!info.isDirectory()||info.isSymbolicLink()||!samePath(await realpath(root),root))fail();}
 const files=await nativeExportFiles(source,sourceRoot);if(beforeCopy)await beforeCopy();
 if(canonical(await nativeExportFiles(source,sourceRoot))!==canonical(files))fail();
 await mkdir(directory);for(const name of ['auth_export','firestore_export','storage_export'])await mkdir(join(directory,name));
 for(const [name,pin]of Object.entries(files)){
  const input=join(source,name),output=join(directory,name),info=await lstat(input);
  if(!info.isFile()||info.isSymbolicLink()||info.nlink!==1||info.size!==pin.bytes)fail();const bytes=await readFile(input);if(hash(bytes)!==pin.sha256)fail();
  await mkdir(dirname(output),{recursive:true});const handle=await open(output,'wx',0o600);try{await handle.writeFile(bytes);await handle.sync();}finally{await handle.close();}
 }
 if(canonical(await nativeExportFiles(source,sourceRoot))!==canonical(files)||canonical(await nativeExportFiles(directory,destinationRoot))!==canonical(files))fail();
 return {copied:true,directory,files:Object.keys(files).length};
}
export async function copyParcelCheckpointFromExport(options){
 const c=await loadConfig(options);await copyVerifiedParcelExport({source:options.source,directory:options.directory,sourceRoot:c.qaRoot,destinationRoot:join(c.runtimeRoot,'checkpoints')});return seal(c,options.directory);
}
async function seal(c,directory){
 directory=resolve(directory);const files=await checkpointMetadata(c,directory),sealPath=directory+'.seal.private.json';
 const receipt={schema:'iilas-parcel-checkpoint-1.0',profileSha256:profile(c),directory,createdAt:new Date().toISOString(),files};
 if(canonical(await tree(directory))!==canonical(files))fail();
 await publishJson(sealPath,receipt,{exclusive:true});
 const index={schema:'iilas-parcel-checkpoint-index-1.0',profileSha256:profile(c),directory,sealPath,sealSha256:hash(await readFile(sealPath))};
 await publishJson(join(c.runtimeRoot,'checkpoint.private.json'),index);
 return {saved:true,directory,files:Object.keys(files).length};
}
async function readCheckpoint(c){
 const index=await readPrivateJson(join(c.runtimeRoot,'checkpoint.private.json'),65536);
 if(index.schema!=='iilas-parcel-checkpoint-index-1.0'||index.profileSha256!==profile(c)||!within(join(c.runtimeRoot,'checkpoints'),index.directory)||index.sealPath!==index.directory+'.seal.private.json'||!digest(index.sealSha256))fail();
 const bytes=await regular(c.runtimeRoot,index.sealPath,2*1024*1024);if(hash(bytes)!==index.sealSha256)fail();
 const receipt=JSON.parse(bytes);if(receipt.schema!=='iilas-parcel-checkpoint-1.0'||receipt.profileSha256!==profile(c)||receipt.directory!==index.directory||canonical(await checkpointMetadata(c,index.directory))!==canonical(receipt.files))fail();
 return index.directory;
}
export async function sealParcelCheckpoint(options){const c=await loadConfig(options);return seal(c,options.directory);}
async function checkpoint(c,configSha256){
 const owner=await ownerRecord(c,'emulators',configSha256);await hub(c,owner);
 const status=await researchHealth(c);
 if(status==='busy')return {saved:false,reason:'busy'};
 if(status!=='artifact_ready')fail();
 const directory=join(c.runtimeRoot,'checkpoints','snapshot-'+new Date().toISOString().replace(/[:.]/g,'-')+'-'+randomUUID());
 if(!within(join(c.runtimeRoot,'checkpoints'),directory))fail();
 try{await lstat(directory);fail();}catch(error){if(error.code!=='ENOENT')throw error;}
 await mkdir(dirname(directory),{recursive:true});
 const before=await nativeExportNames(c.qaRoot);
 const response=await request('http://127.0.0.1:4400/_admin/export',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({path:directory,targets:['auth','firestore','storage'],initiatedBy:'iilas-parcel-launcher'})},60000);
 if(!response.ok){
  if(response.status!==500)fail();const body=await response.text();if(body.length>16384)fail();const message=JSON.parse(body).message;
  if(typeof message!=='string')fail();const match=message.match(/^EPERM:[^\r\n]*\brename '([^']+)' -> '([^']+)'$/);if(!match||!samePath(resolve(c.qaRoot,match[2]),directory))fail();
  await hub(c,owner);const source=await findNewParcelExport({qaRoot:c.qaRoot,before});if(!samePath(resolve(c.qaRoot,match[1]),source))fail();
  // Firebase's completed temporary export stays intact; protected snapshots are copied, never moved or deleted.
  await copyVerifiedParcelExport({source,directory,sourceRoot:c.qaRoot,destinationRoot:join(c.runtimeRoot,'checkpoints')});
 }
 await hub(c,owner);return seal(c,directory);
}
export async function checkpointLocalParcel(options){
 const c=await loadConfig(options),lock=await acquireOwnedLock({path:join(c.runtimeRoot,'launch.lock'),archiveDirectory:join(c.runtimeRoot,'retired-locks'),role:'parcel-launcher'});
 try{return await checkpoint(c,options.configSha256);}finally{await lock.release();}
}
export async function chooseParcelRestartCheckpoint({readOwner,observe=observeProcess,hasExitExport,promoteExitExport,readLatestCheckpoint}){
 let owner;try{owner=await readOwner();}catch(error){if(error.code==='ENOENT')return readLatestCheckpoint();throw error;}
 if(parcelOwnerProcessState(owner,observe)!=='dead')fail();
 if(!await hasExitExport(owner))return readLatestCheckpoint();
 const saved=await promoteExitExport(owner);
 if(parcelOwnerProcessState(owner,observe)!=='dead'||typeof saved?.directory!=='string')fail();
 return saved.directory;
}
async function restartCheckpoint(c,configSha256){
 return chooseParcelRestartCheckpoint({
  readOwner:()=>ownerRecord(c,'emulators',configSha256),
  hasExitExport:async owner=>{try{await lstat(join(owner.runDirectory,'exit-export'));return true;}catch(error){if(error.code==='ENOENT')return false;throw error;}},
  promoteExitExport:async owner=>{
   if(canonical(await ownerRecord(c,'emulators',configSha256))!==canonical(owner)||parcelOwnerProcessState(owner,observeProcess)!=='dead')fail();
   const source=join(owner.runDirectory,'exit-export'),directory=join(c.runtimeRoot,'checkpoints','exit-'+new Date().toISOString().replace(/[:.]/g,'-')+'-'+randomUUID());
   await copyExportTree({source,directory,sourceRoot:owner.runDirectory,destinationRoot:join(c.runtimeRoot,'checkpoints')});
   if(canonical(await ownerRecord(c,'emulators',configSha256))!==canonical(owner)||parcelOwnerProcessState(owner,observeProcess)!=='dead')fail();
   return seal(c,directory);
  },
  readLatestCheckpoint:()=>readCheckpoint(c)
 });
}
async function start(c,role,configSha256){
 for(const port of ports[role])if(await occupancy(port)!=='absent')fail();
 if((await inspectAbsentParcelOwner({readOwner:()=>ownerRecord(c,role,configSha256)})).state!=='absent')fail();
 if(role==='research'){
  const free = Number(ps('(Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory'));
  if(!Number.isFinite(free)||free<=0)fail();
  if(free<(c.researchProfileSha256?laptopStartupMiB:3072)*1024){
   throw Object.assign(Error('Insufficient RAM for Parcel AI'),{code:'IILAS_LOW_RAM'});
  }
 }
 const checkpointDirectory=role==='emulators'?await restartCheckpoint(c,configSha256):null;
 const runDirectory=join(c.runtimeRoot,'runs',role+'-'+new Date().toISOString().replace(/[:.]/g,'-')+'-'+randomUUID());await mkdir(runDirectory,{recursive:true});
 const env=environment(c,role),command=recipe(c,role,runDirectory,checkpointDirectory);
 if(role==='emulators'){await mkdir(env.XDG_CONFIG_HOME,{recursive:true});execFileSync(process.execPath,['scripts/prepare-functions.mjs'],{cwd:c.qaRoot,env,windowsHide:true,stdio:'ignore',timeout:30000});await loadConfig({configPath:c._path,configSha256});}
 const out=await open(join(runDirectory,'stdout.private.log'),'wx'),err=await open(join(runDirectory,'stderr.private.log'),'wx');let child;
 try{child=spawn(command.exe,command.args,{cwd:command.cwd,env,detached:true,windowsHide:true,stdio:['ignore',out.fd,err.fd]});await new Promise((ok,no)=>{child.once('spawn',ok);child.once('error',no);});const actual=observeProcess(child.pid);if(!actual)fail();
  const previous=await readFile(ownerPath(c,role)).catch(error=>{if(error.code==='ENOENT')return null;throw error;});if(previous)await publishJson(join(runDirectory,'previous-owner.private.json'),JSON.parse(previous),{exclusive:true});
  await publishJson(ownerPath(c,role),{schema:'iilas-parcel-owned-service-1.0',role,...actual,...command,configSha256,runDirectory,checkpointDirectory});
  child.unref();
 }finally{await out.close();await err.close();}
 for(let attempt=0;attempt<45;attempt++){if((await inspect(c,role,configSha256)).state==='ready')return;if(!observeProcess(child.pid))fail();await delay(2000);}
 fail();
}
export async function runLocalParcelStartup({services,checkOnly=false,report=()=>{},target,checkAll=false}){
 if(target&&!roles.includes(target))fail();
 if(checkAll&&!checkOnly)fail();
 const started=[],states={};
 let blockedAt;
 for(const role of target?[target]:roles){
  let state;
  try{state=await services[role].inspect();}catch{state={state:'blocked'};}
  if(state.state==='ready'){states[role]='ready';report(role,'Ready');continue;}
  if(checkAll){
   blockedAt??=role;
   states[role]=state.state;
   report(role,state.state==='absent'?'Stopped':'Needs attention');
   continue;
  }
  if(state.state!=='absent'||checkOnly){
   report(role,'Needs attention');
   return {ready:false,blockedAt:role,started,services:states};
  }
  report(role,'Starting');
  try{
   await services[role].start();
   if((await services[role].inspect()).state!=='ready')fail();
   started.push(role);
   states[role]='ready';
   report(role,'Ready');
  }catch(error){
   report(role,error.code==='IILAS_LOW_RAM'?'Needs more available RAM':'Needs attention');
   return {ready:false,blockedAt:role,started,services:states};
  }
 }
 return blockedAt?{ready:false,blockedAt,started,services:states}:{ready:true,started,services:states};
}
export async function ensureLocalParcel(options){
 const c=await loadConfig(options);Object.defineProperty(c,'_path',{value:options.configPath,enumerable:false});
 let lock;if(!options.checkOnly){await mkdir(join(c.runtimeRoot,'owners'),{recursive:true});await mkdir(join(c.runtimeRoot,'checkpoints'),{recursive:true});lock=await acquireOwnedLock({path:join(c.runtimeRoot,'launch.lock'),archiveDirectory:join(c.runtimeRoot,'retired-locks'),role:'parcel-launcher'});}
 try{
  const services=Object.fromEntries(roles.map(role=>[role,{inspect:()=>inspect(c,role,options.configSha256),start:()=>start(c,role,options.configSha256)}]));
  const result=await runLocalParcelStartup({services,checkOnly:options.checkOnly,report:options.report,target:options.target,checkAll:options.checkAll});
  if(result.ready&&!options.checkOnly&&!options.target)await checkpoint(c,options.configSha256);
  return {...result,localUrl:'http://127.0.0.1:5173/'};
 }finally{if(lock)await lock.release();}
}

