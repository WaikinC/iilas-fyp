import {useEffect,useState} from 'react';
import {doc,getDoc,Timestamp} from 'firebase/firestore';
import {db} from '../../../lib/firebase';
import {completionCanonical} from '../../../lib/completionWorkflow';
import type {DataRecord} from './Operations';

type Selection={kind:'check'|'exception';row:DataRecord};
type Props={selection:Selection;scope:string;isCurrent:()=>boolean};
type Context={observation:DataRecord|null;shipmentId:string|null;evidenceType:string|null;reference:string|null;transactionHash:string|null;registrationMessage:string};
const identifier=(value:unknown):value is string=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(value);
const hex=(value:unknown):value is string=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const object=(value:unknown):Record<string,unknown>|null=>value!==null&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:null;
const unavailableRegistration='Original registration is unavailable or has changed.';

function capturedDelivery(observation:DataRecord,scope:string){
 const source=object(observation.source),snapshot=object(source?.snapshot);
 if(observation.kind!=='delivery'||snapshot?.kind!=='delivery'||snapshot.ownerId!==scope||snapshot.recordId!==observation.recordId||typeof source?.canonical!=='string')return null;
 try{
  const canonical=JSON.parse(source.canonical);
  if(!Array.isArray(canonical))return null;
  if(snapshot.protocol!==undefined&&snapshot.protocol!==canonical[0])return null;
  const core=canonical[0]==='IILAS-DELIVERY-v1'&&canonical.length===10?canonical.slice(1):canonical[0]==='IILAS-DELIVERY-v2'&&canonical.length===6&&Array.isArray(canonical[1])?canonical[1]:null;
  if(!core||core.length!==9||core[0]!==scope||core[1]!==observation.recordId||!identifier(core[2])||typeof core[3]!=='string'||!core[3].trim()||core[3].length>128)return null;
  return {shipmentId:core[2],evidenceType:core[3]};
 }catch{return null;}
}

// registrationSnapshot hashes Admin SDK JSON. The web SDK serialises the same
// Timestamp differently, so reproduce the Admin representation before hashing.
function adminTimestampJSON(value:unknown):unknown{
 if(value instanceof Timestamp)return {_seconds:value.seconds,_nanoseconds:value.nanoseconds};
 if(Array.isArray(value))return value.map(adminTimestampJSON);
 const fields=object(value);
 return fields?Object.fromEntries(Object.entries(fields).map(([key,item])=>[key,adminTimestampJSON(item)])):value;
}

async function originalTransaction(observation:DataRecord,scope:string){
 const registration=object(observation.registration),source=object(observation.source);
 if(!registration)return {transactionHash:null,registrationMessage:observation.registration===null?'No registration was retained for this observation.':unavailableRegistration};
 if(!db||!hex(registration.sha256)||!hex(source?.referenceHash))return {transactionHash:null,registrationMessage:unavailableRegistration};
 try{
  const snapshot=await getDoc(doc(db,'verificationRecords',source.referenceHash)),row=snapshot.data();
  if(!row||row.ownerId!==scope||row.kind!==observation.kind||row.recordId!==observation.recordId||row.referenceHash!==source.referenceHash||typeof row.transactionHash!=='string'||!/^0x[0-9a-fA-F]{64}$/.test(row.transactionHash))return {transactionHash:null,registrationMessage:unavailableRegistration};
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(completionCanonical(adminTimestampJSON(row))));
  const fingerprint=Array.from(new Uint8Array(bytes),byte=>byte.toString(16).padStart(2,'0')).join('');
  return fingerprint===registration.sha256?{transactionHash:row.transactionHash,registrationMessage:''}:{transactionHash:null,registrationMessage:unavailableRegistration};
 }catch{return {transactionHash:null,registrationMessage:unavailableRegistration};}
}

async function currentShipmentReference(shipmentId:string,scope:string){
 if(!db)return null;
 try{
  const snapshot=await getDoc(doc(db,'shipments',shipmentId)),row=snapshot.data();
  return row?.ownerId===scope&&typeof row.reference==='string'&&row.reference.trim()?row.reference:null;
 }catch{return null;}
}

export default function IntegrityObservationDetails({selection,scope,isCurrent}:Props){
 const key=JSON.stringify([selection.kind,selection.row.id,selection.row.checkId,scope]);
 const [context,setContext]=useState<{key:string;value:Context}|null>(null);
 useEffect(()=>{
  let active=true;
  const current=()=>active&&isCurrent();
  async function load(){
   let observation=selection.kind==='check'?selection.row:null;
   if(selection.row.ownerId!==scope){
    if(current())setContext({key,value:{observation:null,shipmentId:null,evidenceType:null,reference:null,transactionHash:null,registrationMessage:unavailableRegistration}});
    return;
   }
   if(selection.kind==='exception'&&db&&identifier(selection.row.checkId)){
    try{
     const snapshot=await getDoc(doc(db,'integrityChecks',selection.row.checkId)),row=snapshot.data();
     if(current()&&row?.ownerId===scope&&row.kind===selection.row.kind&&row.recordId===selection.row.recordId)observation={...row,id:snapshot.id} as DataRecord;
    }catch{/* The review remains usable when its historical check is unavailable. */}
   }
   if(!current())return;
   const captured=observation?capturedDelivery(observation,scope):null;
   const [registration,reference]=await Promise.all([
    observation?originalTransaction(observation,scope):Promise.resolve({transactionHash:null,registrationMessage:unavailableRegistration}),
    captured?currentShipmentReference(captured.shipmentId,scope):Promise.resolve(null),
   ]);
   if(current())setContext({key,value:{observation,shipmentId:captured?.shipmentId??null,evidenceType:captured?.evidenceType??null,reference,...registration}});
  }
  void load();return()=>{active=false;};
 },[selection.kind,selection.row,scope,isCurrent,key]);
 const details=context?.key===key?context.value:null;
 if(!details)return <p role="status">Loading saved observation details…</p>;
 if(!details.observation)return <p>Original observation details unavailable.{selection.kind==='exception'?' The retained review remains available below.':''}</p>;
 const observation=details.observation;
 const delivery=observation.kind==='delivery';
 const outcome=outcomes.find(entry=>entry.code===observation.outcome)??unknownOutcome;
 const source=object(observation.source),snapshot=object(source?.snapshot),chain=object(observation.chain);
 return <section className="integrity-observation" aria-label="Saved observation context">
  <section className="integrity-observation-result">
   <h4>Verification result</h4>
   <span className={`integrity-status integrity-status--${outcome.code}`}>{outcome.label}</span>
   <p>{outcome.description}</p>
  </section>
  <section className="integrity-observation-reference">
   <h4>Record reference</h4>
   <dl className="integrity-observation-grid">
    <div><dt>Record type</dt><dd>{delivery?details.evidenceType??'Delivery evidence':'Inventory movement'}</dd></div>
    <div><dt>Checked on</dt><dd>{formatObservationTime(observation.observedAtMs)}</dd></div>
    {delivery&&details.reference&&<div><dt>Current shipment reference</dt><dd>{details.reference}</dd></div>}
    <div className="integrity-observation-id"><dt>Record ID</dt><dd>{display(observation.recordId)}</dd></div>
   </dl>
  </section>
  <details className="integrity-technical integrity-observation-technical">
   <summary>Technical details</summary>
   <dl className="integrity-observation-grid">
    <div className="integrity-observation-wide"><dt>Blockchain transaction hash</dt><dd>{details.transactionHash?<code>{details.transactionHash}</code>:details.registrationMessage}</dd></div>
    <div className="integrity-observation-wide"><dt>Record hash at the time of the check</dt><dd><code>{display(source?.digest)}</code></dd></div>
    <div className="integrity-observation-wide"><dt>Hash found on the blockchain</dt><dd><code>{display(observation.observedDigest)}</code></dd></div>
    <div><dt>Source version</dt><dd>{display(snapshot?.sourceVersion)}</dd></div>
    <div><dt>Chain ID</dt><dd>{display(chain?.chainId)}</dd></div>
    <div><dt>Block number</dt><dd>{display(observation.blockNumber)}</dd></div>
    <div><dt>Failure code</dt><dd>{display(observation.failureCode)}</dd></div>
    {delivery&&<div><dt>Shipment ID at the time of the check</dt><dd>{display(details.shipmentId)}</dd></div>}
    <div className="integrity-observation-wide"><dt>Registry contract address</dt><dd><code>{display(chain?.address)}</code></dd></div>
    <div className="integrity-observation-wide"><dt>Original canonical record</dt><dd><pre>{display(source?.canonical,'Unsupported legacy source')}</pre></dd></div>
   </dl>
  </details>
 </section>;
}

const outcomes=[
 {code:'Verified',label:'Verified',description:'The record matched its registered blockchain hash at the time of this check.'},
 {code:'Unmatched',label:'Unmatched',description:'The record and its registered blockchain hash differed at the time of this check.'},
 {code:'NotRegistered',label:'Not registered',description:'The blockchain had no registered hash for this record at the time of this check.'},
 {code:'Unavailable',label:'Unavailable',description:'IILAS could not complete the comparison. See Technical details for any saved failure code.'},
];
const unknownOutcome={code:'Unknown',label:'Unknown',description:'This observation has no recognized verification result.'};

function display(value:unknown,fallback='Unavailable'){
 return typeof value==='string'&&value.trim()||typeof value==='number'&&Number.isFinite(value)?String(value):fallback;
}

const observationDate=new Intl.DateTimeFormat('en-MY',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Kuala_Lumpur'});
function formatObservationTime(milliseconds:unknown){
 return typeof milliseconds==='number'&&Number.isFinite(new Date(milliseconds).getTime())?observationDate.format(milliseconds)+' MYT':'Unavailable';
}
