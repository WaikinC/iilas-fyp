import {useCallback,useEffect,useLayoutEffect,useRef,useState,type FormEvent} from 'react';
import {getActiveWorkspace} from '../../../../lib/workspace';
import type {Membership} from '../../workspace/WorkspaceGate';
import Field from '../../../components/FormField';
import EvidenceUpload from '../EvidenceUpload';
import DeliveryRiskDemo from '../DeliveryRiskDemo';
import {deliverySignals} from '../deliverySignals';
import DeliveryDetailView from './DeliveryDetailView';
import LatestLocationMap from './LatestLocationMap';
import {canUpdateDelivery,deliveryWorkspaceKey,nextDeliveryStatuses,recordedLocation,type DeliveryQueueEntry,type DeliveryRow,type DeliveryStatus,type DeliveryTask} from './deliveryPresentation';
import {blocksDeliveryNavigation,deliveryContextCurrent,deliveryOutcomeCurrent,type DeliveryContextIdentity,type EvidenceActivity} from './deliveryActivity';

type ProofChoice={contextKey:string;proofId:string;source:'manual'|'reused'};

export default function DeliveryShipmentContext({entry,location,evidence,member,visible,busy,onBack,command,onActivityChange,onRecoveryChange,refreshKey}:{entry:DeliveryQueueEntry;location?:DeliveryRow;evidence:DeliveryRow[];member:Membership;visible:boolean;busy:boolean;onBack:()=>void;command:(action:string,input:object,current:()=>boolean,publish?:()=>boolean)=>Promise<boolean>;onActivityChange:(key:string,activity:EvidenceActivity|null)=>void;onRecoveryChange:()=>void;refreshKey:number}){
 const {shipment,delivery,status}=entry;
 const [tasks,setTasks]=useState<ReadonlySet<DeliveryTask>>(()=>new Set(['progress']));
 const [activity,setActivity]=useState<EvidenceActivity|null>(null),[geoError,setGeoError]=useState(''),[currentTime,setCurrentTime]=useState(()=>Date.now());
 const [geoPending,setGeoPending]=useState(false);
 const geoRequest=useRef<symbol|null>(null);
 const activityCallback=useCallback((key:string,next:EvidenceActivity|null)=>{setActivity(old=>next===null&&old?.contextKey!==key?old:next);onActivityChange(key,next);},[onActivityChange]);
 const current=useRef<DeliveryContextIdentity|null>(null),generation=useRef(0);
 useLayoutEffect(()=>{const activation=++generation.current;return()=>{generation.current=activation+1;};},[member.uid,member.workspaceId,member.role,member.version,shipment.id,shipment.version,shipment.driverUid,visible]);
 useLayoutEffect(()=>{current.current={workspaceKey:deliveryWorkspaceKey(member),shipmentId:shipment.id,shipmentVersion:shipment.version,deliveryVersion:delivery?.version??0,driverUid:String(shipment.driverUid??''),visible,generation:generation.current};return()=>{current.current=null;};},[member,shipment.id,shipment.version,shipment.driverUid,delivery?.version,visible]);
 useEffect(()=>{const timer=setInterval(()=>setCurrentTime(Date.now()),60000);return()=>clearInterval(timer);},[]);
 const capture=()=>{const identity=current.current;return ()=>{const workspace=getActiveWorkspace();return !!identity&&identity===current.current&&workspace?.uid===member.uid&&workspace.workspaceId===member.workspaceId&&deliveryContextCurrent(identity,current.current);};};
 const capturePublication=(expectedVersion:number)=>{const identity=current.current;return ()=>{const workspace=getActiveWorkspace();return !!identity&&workspace?.uid===member.uid&&workspace.workspaceId===member.workspaceId&&deliveryOutcomeCurrent(identity,current.current,expectedVersion);};};
 const allowed=canUpdateDelivery(member,shipment,delivery),signals=deliverySignals(shipment,delivery,currentTime);
 const [proofChoice,setProofChoice]=useState<ProofChoice|null>(null);
 const workspaceKey=deliveryWorkspaceKey(member);
 const driverUid=String(shipment.driverUid??'');
 const proofContext=JSON.stringify([workspaceKey,shipment.id,shipment.version,driverUid]);
 const statusContext=JSON.stringify([proofContext,delivery?.version??0]);
 const [statusChoice,setStatusChoice]=useState<{context:string;value:DeliveryStatus}|null>(null);
 const nextStatuses=nextDeliveryStatuses(status);
 const nextStatus=statusChoice?.context===statusContext?statusChoice.value:nextStatuses[0];
 const returning=nextStatus==='Returned';
 const proofOptions=evidence.filter(record=>record.ownerId===member.workspaceId&&record.shipmentId===shipment.id&&record.type==='Proof of Delivery');
 const currentChoice=proofChoice?.contextKey===proofContext?proofChoice:null;
 const selectedProof=currentChoice?proofOptions.find(record=>record.id===currentChoice.proofId&&
  (currentChoice.source==='manual'||record.stage==='Delivery'&&record.ownerId===member.workspaceId)):undefined;
 const waitingForProof=currentChoice?.source==='reused'&&!selectedProof;
 const onProofReady=useCallback((proofId:string)=>{
  if(!/^[A-Za-z0-9_-]{1,128}$/.test(proofId))return;
  const identity=current.current;
  if(!identity?.visible||identity.workspaceKey!==workspaceKey||identity.shipmentId!==shipment.id||
   identity.shipmentVersion!==shipment.version||identity.driverUid!==driverUid)return;
  setProofChoice({contextKey:proofContext,proofId,source:'reused'});
 },[workspaceKey,shipment.id,shipment.version,driverUid,proofContext]);

 function recordProgress(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  const fields=Object.fromEntries(new FormData(event.currentTarget));
  const version=delivery?.version??0;
  if(!nextStatus||fields.status!==nextStatus||!nextStatuses.includes(nextStatus))return;
  const proofId=nextStatus==='Delivered'?selectedProof?.id??'':'';
  const isCurrent=capture(),publish=capturePublication(version+1);
  if(isCurrent())void command('delivery',{...fields,proofId,shipmentId:shipment.id,version},isCurrent,publish);
 }

 function task(key:DeliveryTask,open:boolean){if(key==='evidence'&&!open&&blocksDeliveryNavigation(activity))return;setTasks(old=>{const next=new Set(old);if(open)next.add(key);else next.delete(key);return next;});}
 function submitPosition(){
  if(geoRequest.current)return;
  const isCurrent=capture();
  setGeoError('');
  const geolocation=navigator.geolocation;
  if(!geolocation){
   setGeoError('This browser does not provide location. Open IILAS in Chrome or Edge on your phone.');
   return;
  }
  const request=Symbol('location request');
  geoRequest.current=request;
  setGeoPending(true);
  function finish(){
   if(geoRequest.current!==request)return false;
   geoRequest.current=null;
   setGeoPending(false);
   return isCurrent();
  }
  function found({coords}:GeolocationPosition){
   if(!finish())return;
   void command('location',{shipmentId:shipment.id,latitude:coords.latitude,longitude:coords.longitude,accuracy:coords.accuracy},isCurrent);
  }
  function failed(error:GeolocationPositionError){
   if(!finish())return;
   if(error.code===1){
    setGeoError('Location access was denied. Allow Location for IILAS in your browser site settings, then try again.');
   }else if(error.code===3){
    setGeoError('Finding your location timed out. Turn on Wi-Fi or try from your phone, then share again.');
   }else{
    setGeoError('This device could not find its location. Check device location and Wi-Fi, or use your phone.');
   }
  }
  geolocation.getCurrentPosition(found,error=>{
   if(error.code===1||!isCurrent()){failed(error);return;}
   geolocation.getCurrentPosition(found,failed,{enableHighAccuracy:false,timeout:12000,maximumAge:0});
  },{enableHighAccuracy:true,timeout:8000,maximumAge:0});
 }
 return <div hidden={!visible}><DeliveryDetailView entry={entry} active={visible} onBack={onBack} openTasks={tasks} onTaskChange={task} blockingActivity={activity} sections={{
 progress:<>
  {signals.length>0&&<p className="delivery-attention">Review alerts: {signals.join(' · ')}. These are rule checks, not AI predictions.</p>}
  {allowed?<form className="operations-form" onSubmit={recordProgress}>
   <Field label="Next delivery status">
    <select name="status" value={nextStatus??''} required
     onChange={event=>setStatusChoice({context:statusContext,value:event.target.value as DeliveryStatus})}>
     {nextStatuses.map(value=><option key={value}>{value}</option>)}
    </select>
   </Field>
   <Field label={returning?'Return reason':'Delivery notes'}>
    <input name="notes" minLength={3} maxLength={500} required
     placeholder={returning?'Describe the damage and why the recipient refused the parcel.':undefined}/>
   </Field>
   {returning&&<div className="delivery-return-guidance">
    <strong>Return to warehouse</strong>
    <p>Keep the damage photo under Proof &amp; parcel records and include its name in the return reason. Warehouse staff inspect the goods before Inventory records a receipt for units cleared for resale.</p>
   </div>}
   {!returning&&<Field label="Proof of delivery">
    <select name="proofId" value={selectedProof?.id??''} onChange={event=>setProofChoice({
     contextKey:proofContext,proofId:event.target.value,source:'manual',
    })}>
     <option value="">Choose evidence when delivered</option>
     {proofOptions.map(record=><option key={record.id} value={record.id}>{String(record.name??record.id)}</option>)}
    </select>
   </Field>}
   {waitingForProof&&!returning&&<p role="status">Waiting for the saved proof to appear.</p>}
   {nextStatus==='Delivered'&&!selectedProof&&!waitingForProof&&<p className="delivery-return-guidance">Choose a saved proof or add one under Proof &amp; parcel records.</p>}
   <button className="primary" disabled={busy||(nextStatus==='Delivered'&&!selectedProof)}>Record delivery event</button>
  </form>:<p>{status==='Delivered'||status==='Returned'?'This delivery is closed. Its saved records remain available.':'Your current role or recorded status allows viewing only.'}</p>}
 </>,
 evidence:<EvidenceUpload shipment={shipment} member={member} stage="Delivery" evidence={evidence} showParcelAi onActivityChange={activityCallback} onProofReady={allowed?onProofReady:undefined}/>,
 risk:<DeliveryRiskDemo member={member} shipment={shipment} delivery={delivery} showLocalRecovery={false} onRecoveryChange={onRecoveryChange} refreshKey={refreshKey}/>,
 location:<>{allowed&&<button disabled={busy||geoPending} onClick={submitPosition}>Share my current location</button>}{geoPending&&<p role="status">Finding your current location…</p>}{geoError&&<p role="alert">{geoError}</p>}{visible&&tasks.has('location')&&(location&&recordedLocation(location)?<LatestLocationMap location={location}/>:<p>No valid recorded location is available.</p>)}</>
 }}/></div>;
}
