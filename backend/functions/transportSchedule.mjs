import {getFirestore} from 'firebase-admin/firestore';
import {completionReceiptId} from './completionOperations.mjs';
import {malaysiaDay,validDay} from './procurementValidation.js';
import {validateTransportRevision} from './transportPlanning.js';

export function requireCurrentTransportDate(value,today=malaysiaDay()){
 const date=validDay(value,'Planned date');
 if(date<today){
  const message='Planned date must be today or later (Malaysia time).';
  throw Object.assign(Error(message),{code:'invalid-argument',publicMessage:message});
 }
 return date;
}

export function guardTransportRevision(revise,{database=getFirestore,clock=Date.now}={}){
 return async(auth,scope,raw)=>{
  const today=malaysiaDay(clock());
  if(typeof raw?.plannedDate!=='string'||raw.plannedDate.trim()>=today)return revise(auth,scope,raw);

  const input=validateTransportRevision(raw);
  const db=database();
  const receiptId=completionReceiptId({scope,actor:auth.uid,action:'reviseTransportPlan',operationId:input.operationId});
  const [snapshot,receipt]=await db.getAll(
   db.collection('transportPlans').doc(input.shipmentId),
   db.collection('completionRequests').doc(receiptId),
  );
  const old=snapshot.data();
  const unchanged=old?.ownerId===scope&&old.shipmentId===input.shipmentId&&
   old.status==='Scheduled'&&old.version===input.expectedPlanVersion&&old.plannedDate===input.plannedDate;
  // The original revision transaction rechecks this version and independently validates any replayed receipt.
  if(!unchanged&&!receipt.exists)requireCurrentTransportDate(input.plannedDate,today);
  return revise(auth,scope,raw);
 };
}

