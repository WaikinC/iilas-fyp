import{createHash,randomUUID}from'node:crypto';import{getFirestore,FieldValue}from'firebase-admin/firestore';import{approvedTransaction,ROLES}from'./access.mjs';import{completionIdentifier}from'./completionWorkflow.js';import{recordCreationCanonical,validateRecordCreationInput,validateRecordCreationResolveInput,validateRecordCreationOutcome}from'./recordCreation.js';import{prepareBusinessCode}from'./businessCodeAllocation.mjs';
const fail=(message,code='failed-precondition')=>{throw Object.assign(Error(message),{code});},hash=x=>createHash('sha256').update(recordCreationCanonical(x)).digest('hex'),roles={products:['Admin','Manager','Inventory'],shipments:['Admin','Manager','Logistics'],purchaseOrders:['Admin','Manager','Inventory']};
async function prepareProductBarcode(db, tx, scope, sequence) {
 const prefix = '29' + String(sequence).padStart(6, '0');
 // Existing rows may predate uniqueness reservations, so check both.
 for (let attempt = 0; attempt < 16; attempt++) {
  const barcode = prefix + String(attempt).padStart(5, '0');
  const [key, products] = await Promise.all([
   tx.get(db.doc('uniqueKeys/' + scope + '_barcode_' + barcode)),
   tx.get(db.collection('products').where('ownerId', '==', scope).where('barcode', '==', barcode).limit(1)),
  ]);
  if (!key.exists && products.empty) return barcode;
 }
 fail('Automatic barcode allocation conflicts with existing barcodes. Contact the administrator.', 'already-exists');
}
export const recordCreationReceiptId=({scope,actor,kind,operationId})=>hash([scope,actor,kind,operationId]);
export function createRecordCreationCommands({prepareRecordSave,preparePurchaseCreate}){if(typeof prepareRecordSave!=='function'||typeof preparePurchaseCreate!=='function')throw Error('Trusted creation preparation is required.');
 async function run(auth,scope,raw,resolution){completionIdentifier(auth?.uid);completionIdentifier(scope);const request=resolution?validateRecordCreationResolveInput(raw).creation:validateRecordCreationInput(raw),intent=resolution?raw.intent:null,inputSha256=hash(request),receiptId=recordCreationReceiptId({scope,actor:auth.uid,kind:request.kind,operationId:request.operationId}),db=getFirestore(),receiptRef=db.doc('recordCreationRequests/'+receiptId),recordId=randomUUID();
 const outcome=(state,{code=null,replayed=false,id=null}={})=>validateRecordCreationOutcome({schema:'iilas-record-create-outcome-1.0',state,kind:request.kind,operationId:request.operationId,recordId:id,code,version:state==='Created'?1:null,replayed},request);
 return approvedTransaction(auth,ROLES,async(tx,system,member)=>{if(system.dataScopeId!==scope)fail('The shared system cannot be selected by a caller.','permission-denied');const saved=await tx.get(receiptRef);if(saved.exists){const r=saved.data();if(r.schema!=='iilas-record-create-receipt-1.0'||r.ownerId!==scope||r.actor!==auth.uid||r.kind!==request.kind||r.operationId!==request.operationId||r.inputSha256!==inputSha256||recordCreationCanonical(r.input)!==recordCreationCanonical(request))fail('This operation belongs to different original input.');const result=validateRecordCreationOutcome(r.result,request);if(!['Created','Cancelled'].includes(r.state)||r.state!==result.state)fail('The saved creation needs reconciliation.');return{...result,replayed:true};}
 const save=result=>{tx.create(receiptRef,{schema:'iilas-record-create-receipt-1.0',ownerId:scope,actor:auth.uid,kind:request.kind,operationId:request.operationId,inputSha256,input:request,state:result.state,result,createdAt:FieldValue.serverTimestamp()});return result;};
 if(intent==='Check')return outcome('NotFound');if(intent==='Cancel')return save(outcome('Cancelled'));if(!roles[request.kind].includes(member.role))fail('Your current role cannot create this record.','permission-denied');
 const allocation=await prepareBusinessCode(tx,{scope,kind:request.kind,recordId,actor:auth.uid,operationId:request.operationId});
 const data = { ...request.data };
 if (request.kind === 'products' && !Object.hasOwn(data, 'barcode')) {
  data.barcode = await prepareProductBarcode(db, tx, scope, allocation.sequence);
 }
 const prepared=request.kind==='purchaseOrders'?await preparePurchaseCreate(tx,{scope,actor:auth.uid,member,recordId,data,allocation}):await prepareRecordSave(tx,{scope,actor:auth.uid,kind:request.kind,recordId,data:{...data,[request.kind==='products'?'sku':'reference']:allocation.code},existing:null});
 const result=prepared.apply();if(result?.id!==recordId)fail('The prepared record identity changed.');allocation.apply();return save(outcome('Created',{code:allocation.code,id:recordId}));});
 }
 return{createBusinessRecord:(auth,scope,input)=>run(auth,scope,input,false),resolveBusinessRecordCreation:(auth,scope,input)=>run(auth,scope,input,true)};
}
