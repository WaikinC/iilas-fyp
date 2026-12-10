import {getFirestore,FieldValue} from 'firebase-admin/firestore';
import {createHash} from 'node:crypto';
import {createSparkIntegrityRPC} from './sparkIntegrity.mjs';
import {approvedTransaction,ROLES} from './access.mjs';
import {assertCompletionLocal} from './completionOperations.mjs';
import {completionCanonical,completionExact,validateCompletionOutcome} from './completionWorkflow.js';
import {validateIntegrityInput} from './integrityWorkflow.js';
import {integrityConfiguration,localIntegrityRPC} from './integrityWorkflow.mjs';
import {validateHybridChainBinding} from './hybridIntegrity.mjs';
const sha=value=>createHash('sha256').update(value).digest('hex');
const stamp=()=>FieldValue.serverTimestamp();
const address=/^0x[0-9a-f]{40}$/i;
const hex=/^[a-f0-9]{64}$/;
const ref=(kind,id)=>getFirestore().collection(kind).doc(id);

const key=(scope,actor,action,input)=>sha(completionCanonical({scope,actor,action,operationId:input.operationId}));
async function deadline(work){let timer;try{return await Promise.race([Promise.resolve().then(work),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Local integrity IO exceeded 15 seconds.')),15000);})]);}finally{clearTimeout(timer);}}
async function safeIO(work,message){try{return await deadline(work);}catch{fail(message,'unavailable');}}

function validConfiguration(value){
 if(['cloud-demo','spark-msi','spark-loopback-test'].includes(process.env.IILAS_DEMO_MODE))return validateHybridChainBinding(value);
 const c=completionExact(value,['rpcUrl','chainId','address','deploymentBlock','deploymentTransactionHash','runtimeCodeSha256']);
 if(c.rpcUrl!=='http://127.0.0.1:8545'||c.chainId!==31337||!address.test(c.address)||!Number.isSafeInteger(c.deploymentBlock)||c.deploymentBlock<0||!/^0x[0-9a-f]{64}$/.test(c.deploymentTransactionHash)||!hex.test(c.runtimeCodeSha256))fail('A pinned local integrity deployment is required.','unavailable');return c;
}
const configHash=c=>sha(completionCanonical(c));

async function callRPC(config,work){
 const {JsonRpcProvider,FetchRequest}=await import('ethers');
 const request=new FetchRequest(config.rpcUrl);request.timeout=15000;
 const provider=new JsonRpcProvider(request,undefined,{batchMaxCount:1});
 try{return await work(provider);}finally{provider.destroy();}
}
function canonicalNonce(value){
 if(typeof value!=='string'||!/^0x[0-9a-f]{1,64}$/i.test(value)||BigInt(value)>=2n**64n)
  throw Error('The local chain returned an invalid wallet nonce.');
 return '0x'+BigInt(value).toString(16);
}
const pendingNonce=(config,wallet)=>callRPC(config,provider=>provider.send('eth_getTransactionCount',[wallet,'pending']));
async function walletHasPending(config,wallet){
 return callRPC(config,async provider=>{
  const quantity=/^0x[0-9a-f]{1,64}$/i;
  const [latest,pending,block]=await Promise.all([
   provider.send('eth_getTransactionCount',[wallet,'latest']),
   provider.send('eth_getTransactionCount',[wallet,'pending']),
   provider.send('eth_getBlockByNumber',['pending',true]),
  ]);
  if(typeof latest!=='string'||!quantity.test(latest)||typeof pending!=='string'||!quantity.test(pending)||
     BigInt(latest)>=2n**64n||BigInt(pending)>=2n**64n||BigInt(pending)<BigInt(latest)||
     !Array.isArray(block?.transactions)||block.transactions.some(tx=>typeof tx?.from!=='string'||!address.test(tx.from)))
   throw Error('The local chain returned incomplete pending wallet data.');
  return BigInt(pending)>BigInt(latest)||block.transactions.some(tx=>tx.from.toLowerCase()===wallet.toLowerCase());
 });
}

const runtimeRPC=()=>({
 ...(['spark-msi','spark-loopback-test'].includes(process.env.IILAS_DEMO_MODE)?createSparkIntegrityRPC():localIntegrityRPC),
 walletHasPending,pendingNonce,
});
const fail=(message,code='failed-precondition')=>{throw Object.assign(Error(message),{code,publicMessage:message});};
export function createIntegrityRegistrationRecovery({rpc=runtimeRPC(),clock=Date.now,configuration=integrityConfiguration}={}){
 const configured=()=>validConfiguration(configuration());
 const sameConfig=c=>{try{return configHash(configured())===configHash(c);}catch{return false;}};

 async function access(auth,scope,work){assertCompletionLocal();return approvedTransaction(auth,ROLES,async(tx,c,member)=>{if(c.dataScopeId!==scope)fail('The integrity data scope cannot be changed.','permission-denied');return work(tx,member);});}

 function requestIdentity(saved,auth,scope,action,input){if(saved.actor!==auth.uid||saved.ownerId!==scope||saved.action!==action||saved.commandHash!==sha(completionCanonical(input))||completionCanonical(saved.input)!==completionCanonical(input))fail('The saved integrity operation belongs to different input.');}
 function terminal(saved,action,input){return {...validateCompletionOutcome(saved.result,{action,input}),replayed:true};}
 const result=(state,action,input,id=null)=>({state,operationId:input.operationId,action,recordId:id,version:id?1:null,replayed:false});

 async function inspect(c){const info=await rpc.inspect(c);if(info.chainId!==31337||info.runtimeCodeSha256!==c.runtimeCodeSha256||info.deploymentTransactionHash!==c.deploymentTransactionHash||c.deploymentGeneration&&info.deploymentGeneration!==c.deploymentGeneration||!Number.isSafeInteger(info.blockNumber)||info.blockNumber<c.deploymentBlock||!address.test(info.authorisedWallet))throw Error('Local deployment identity differs.');return info;}

 function matchesSource(a,b){return completionCanonical(a)===completionCanonical(b);}

 async function resetExpiredIntegrityRegistration(auth,scope,value){
  if(process.env.IILAS_DEMO_MODE==='cloud-demo')fail('Reset requires the local demo chain.','unavailable');
  const input=validateIntegrityInput(value),action='registerIntegrityTransaction';
  const id=key(scope,auth.uid,action,input),request=ref('integrityRequests',id);
  const lockId=sha(scope+':'+input.kind+':'+input.recordId),lock=ref('integrityLocks',lockId);
  async function readResetCandidate(tx,member){
   if(member.role!=='Admin')fail('An Admin must reset a saved registration.','permission-denied');
   const saved=(await tx.get(request)).data();
   if(!saved)fail('The saved registration was not found for this administrator.','not-found');
   requestIdentity(saved,auth,scope,action,input);
   if(saved.result)return {outcome:terminal(saved,action,input)};
   if(saved.state!=='Pending'||saved.phase!=='Prepared'||saved.transactionHash!==null||
      !Number.isSafeInteger(saved.expiresAtMs)||clock()<saved.expiresAtMs||saved.lockId!==lockId)
    fail('Only an expired attempt without a saved transaction is eligible for reset.');
   if(!sameConfig(saved.chain)||saved.configurationSha256!==configHash(saved.chain)||
      typeof saved.wallet!=='string'||!address.test(saved.wallet)||!Number.isSafeInteger(saved.startingBlock))
    fail('The original chain could not be verified for reset.');
   const held=(await tx.get(lock)).data();
   if(held?.requestId!==id||held.ownerId!==scope||held.actor!==auth.uid||held.state!=='Pending'||held.expiresAtMs!==saved.expiresAtMs)
    fail('The saved registration lock changed. Run Check registration again.');
   const retained=await tx.get(ref('verificationRecords',saved.source.referenceHash));
   if(retained.exists)fail('A registration is already retained. Use Check registration.');
   return {saved};
  }
  const initial=await access(auth,scope,readResetCandidate);
  if(initial.outcome)return initial.outcome;
  const {saved}=initial;
  const clear=await safeIO(async()=>{
   const before=await inspect(saved.chain);
   if(before.authorisedWallet.toLowerCase()!==saved.wallet.toLowerCase()||
      before.blockNumber<saved.startingBlock||before.blockNumber-saved.startingBlock>255)
    throw Error('The original wallet or block range changed.');
   const [digest,events]=await Promise.all([rpc.lookup(saved.chain,saved.source),
    rpc.events(saved.chain,saved.source,saved.startingBlock,before.blockNumber)]);
   if(digest!==null||!Array.isArray(events)||events.length!==0)return false;
   if(await rpc.walletHasPending(saved.chain,saved.wallet)!==false)return false;
   const after=await inspect(saved.chain);
   return after.blockNumber===before.blockNumber&&after.authorisedWallet.toLowerCase()===saved.wallet.toLowerCase();
  },'The original chain and wallet could not be checked. Keep the saved registration and try Check registration again.');
  if(!clear)fail('The chain or wallet may have transaction activity. Use Check registration and keep the saved request.');
  return access(auth,scope,async(tx,member)=>{
   const latest=await readResetCandidate(tx,member);
   if(latest.outcome)return latest.outcome;
   const current=latest.saved;
   if(current.wallet!==saved.wallet||current.startingBlock!==saved.startingBlock||
      current.expiresAtMs!==saved.expiresAtMs||current.configurationSha256!==saved.configurationSha256||
      !matchesSource(current.source,saved.source))fail('The saved registration changed during reset.');
   const outcome=result('Cancelled',action,input),at=stamp();
   tx.update(request,{state:'Cancelled',phase:'Cancelled',result:outcome,reason:'ExpiredWithoutTransaction',reconciledAt:at});
   tx.update(lock,{state:'Cancelled'});
   tx.create(ref('auditLogs','integrity_recovery_'+id),{ownerId:scope,actor:auth.uid,kind:'integrityRequests',
    recordId:id,action:'resetExpiredIntegrityRegistration',version:1,label:'Expired blockchain registration reset',at});
   return outcome;
  });
 }

 async function getIntegritySigningNonce(auth,scope,value){
  if(process.env.IILAS_DEMO_MODE==='cloud-demo')fail('Nonce lookup requires the local demo chain.','unavailable');
  const input=validateIntegrityInput(value),action='registerIntegrityTransaction';
  const id=key(scope,auth.uid,action,input),request=ref('integrityRequests',id);
  const lockId=sha(scope+':'+input.kind+':'+input.recordId),lock=ref('integrityLocks',lockId);
  const readSigningClaim=async(tx,member)=>{
   if(!['Admin','Manager'].includes(member.role))fail('An Admin or Manager must sign.','permission-denied');
   const saved=(await tx.get(request)).data();
   if(!saved)fail('The saved signing request was not found.','not-found');
   requestIdentity(saved,auth,scope,action,input);
   if(saved.result||saved.state!=='Pending'||saved.phase!=='Prepared'||saved.transactionHash!==null||
      !Number.isSafeInteger(saved.expiresAtMs)||clock()>=saved.expiresAtMs||saved.lockId!==lockId)
    fail('The saved signing request is no longer ready. Use Check registration.');
   if(!sameConfig(saved.chain)||saved.configurationSha256!==configHash(saved.chain)||
      typeof saved.wallet!=='string'||!address.test(saved.wallet)||!Number.isSafeInteger(saved.startingBlock))
    fail('The original signing chain or wallet changed. Use Check registration.');
   const held=(await tx.get(lock)).data();
   if(held?.requestId!==id||held.ownerId!==scope||held.actor!==auth.uid||held.state!=='Pending'||held.expiresAtMs!==saved.expiresAtMs)
    fail('The saved registration lock changed. Use Check registration.');
   return saved;
  };
  const saved=await access(auth,scope,readSigningClaim);
  const observed=await safeIO(async()=>{
   const info=await inspect(saved.chain);
   if(info.blockNumber<saved.startingBlock||info.authorisedWallet.toLowerCase()!==saved.wallet.toLowerCase())
    throw Error('The original signing wallet or chain changed.');
   const [digest,nonce]=await Promise.all([rpc.lookup(saved.chain,saved.source),rpc.pendingNonce(saved.chain,saved.wallet)]);
   return digest===null?canonicalNonce(nonce):null;
  },'MSI could not read the nonce from the original demo chain. Retry the saved registration.');
  if(observed===null)fail('This record is already on the chain. Use Check registration.');
  const current=await access(auth,scope,readSigningClaim);
  if(current.wallet!==saved.wallet||current.configurationSha256!==saved.configurationSha256||
     current.expiresAtMs!==saved.expiresAtMs||!matchesSource(current.source,saved.source))
   fail('The saved signing request changed. Use Check registration.');
  return {operationId:input.operationId,nonce:observed};
 }
 return {resetExpiredIntegrityRegistration,getIntegritySigningNonce};
}