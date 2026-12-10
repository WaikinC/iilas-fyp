import {useCallback,useEffect,useRef,useState} from 'react';
import {signOut} from 'firebase/auth';
import {MapContainer,Marker,Popup,TileLayer} from 'react-leaflet';
import {ArrowLeft,ArrowRight,CalendarDays,ChevronLeft,ChevronRight,Clock3,Download,FileText,MapPin,Package,RefreshCw,Truck} from 'lucide-react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {auth,demoEnvironment} from '../../../lib/firebase';
import {workspaceCommand} from '../../../lib/workspace';
import {fetchCustomerProof,validateCustomerDetail,validateCustomerList,type CustomerDetail,type CustomerPage,type CustomerProof} from '../../../lib/customerPortal';
import type {Membership} from '../workspace/WorkspaceGate';
import './customerPortalScreen.css';
import './customerOrders.css';
import CustomerOrders from './CustomerOrders';
import {RoleRouteBoundary,useAppNavigation} from '../navigation/AppNavigation';
import {customerShipmentProgress,type OrderExitGuard} from './OrderElements';
type Profile=Omit<Membership,'workspaceId'>;
const malaysia='Asia/Kuala_Lumpur';
const dateFormat=new Intl.DateTimeFormat('en-MY',{dateStyle:'medium',timeZone:malaysia});
const timeFormat=new Intl.DateTimeFormat('en-MY',{dateStyle:'medium',timeStyle:'short',timeZone:malaysia});
const time=(ms:number|null)=>ms===null||!Number.isFinite(new Date(ms).valueOf())?'Time unavailable':`${timeFormat.format(ms)} MYT`;
const expectedDate=(day:string|null)=>day?dateFormat.format(Date.parse(day+'T00:00:00+08:00')):'Date unavailable';
const activeStatuses=['Dispatched','In Transit','Attempt Failed'];
const driverPin=L.divIcon({className:'customer-driver-pin',html:'',iconSize:[22,22],iconAnchor:[11,11]});

function ShipmentStatus({status}:{status:string}){
 const tone=status==='Delivered'?'delivered':status==='Attempt Failed'?'attention':
  activeStatuses.includes(status)?'active':'neutral';
 return <span className="customer-status" data-tone={tone}>{customerShipmentProgress(status).label}</span>;
}

function DriverLocation({location,observedAtMs}:{location:CustomerDetail['location'];observedAtMs:number}){
 const older=location&&observedAtMs-(location.capturedAtMs??location.submittedAtMs)>120000;
 return <section className="customer-location" aria-labelledby="customer-driver-location">
  <div className="customer-section-title"><MapPin aria-hidden="true" size={19}/><h3 id="customer-driver-location">Driver location</h3></div>
  {location?<><div className="customer-location-meta">
    <div><strong>Last shared location</strong><p>Received {time(location.submittedAtMs)}</p></div>
    {older&&<span className="customer-status" data-tone="attention">Older update</span>}
   </div>
   <div role="region" aria-label="Driver location map" className="customer-map-frame">
    <MapContainer key={`${location.latitude}:${location.longitude}:${location.submittedAtMs}`}
      center={[location.latitude,location.longitude]} zoom={13} className="customer-location-map"
      scrollWheelZoom={false} zoomAnimation={false} fadeAnimation={false} markerZoomAnimation={false}>
     <TileLayer attribution="&copy; OpenStreetMap contributors" url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"/>
     <Marker position={[location.latitude,location.longitude]} icon={driverPin} title="Last shared driver location">
      <Popup>Last shared driver location</Popup>
     </Marker>
    </MapContainer>
   </div>
   <p className="customer-caption">Reported accuracy {Math.round(location.accuracy)} m.
    {location.capturedAtMs!==undefined&&<> Captured {time(location.capturedAtMs)}.</>} The map updates when the driver shares another point.</p>
  </>:<p className="customer-location-empty">No shared location is available for this shipment.</p>}
 </section>;
}

function ProofImage({proof,shipmentId,reference,customerUid,isCurrent,visible}:{
 proof:CustomerProof;shipmentId:string;reference:string;customerUid:string;isCurrent:()=>boolean;visible:boolean;
}){
 const {evidenceId,fileName,contentType,bytes}=proof;
 const proofKey=JSON.stringify([shipmentId,evidenceId,fileName,contentType,bytes]);
 const [preview,setPreview]=useState<{key:string;url:string}|null>(null);
 useEffect(()=>{
  const controller=new AbortController();
  const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(20000)]);
  const user=auth?.currentUser;
  let objectUrl='';
  async function load(){
   try{
    if(!user)throw Error('Customer session unavailable.');
    const blob=await fetchCustomerProof({user,customerUid,shipmentId,proof:{evidenceId,fileName,contentType,bytes},environment:demoEnvironment,
     siteUrl:window.location.href,isCurrent,signal});
    if(!signal.aborted&&isCurrent()){objectUrl=URL.createObjectURL(blob);setPreview({key:proofKey,url:objectUrl});}
   }catch{
    if(!controller.signal.aborted&&isCurrent())setPreview({key:proofKey,url:''});
   }
  }
  void load();
  return ()=>{
   controller.abort();
   if(objectUrl)URL.revokeObjectURL(objectUrl);
  };
 },[bytes,contentType,customerUid,evidenceId,fileName,isCurrent,proofKey,shipmentId]);
 if(!visible)return null;
 if(preview?.key!==proofKey)return <p role="status">Loading proof image…</p>;
 if(!preview.url)return <p role="status">The image preview is unavailable. Refresh the shipment to try again.</p>;
 return <figure className="customer-proof-preview">
  {/* The object URL is created from the authorised proof response. */}
  {/* eslint-disable-next-line @next/next/no-img-element */}
  <img src={preview.url} alt={`Proof of delivery for ${reference||'this shipment'}`} onError={()=>setPreview({key:proofKey,url:''})}/>
 </figure>;
}

export default function CustomerPortal({profile}:{profile:Profile}){
 return <RoleRouteBoundary role={profile.role}><CustomerSession key={[profile.uid,profile.role,profile.version,profile.active].join(':')} profile={profile}/></RoleRouteBoundary>;
}
function CustomerSession({profile}:{profile:Profile}){
 const navigation=useAppNavigation(),exit=useRef<OrderExitGuard|null>(null);
 const registerExitGuard=useCallback((guard:OrderExitGuard|null)=>{exit.current=guard;},[]);
 const orders=navigation?.route.module==='customerOrders';
 const leave=()=>{if(auth)void signOut(auth);};
 return <main className={orders?'customer-portal customer-portal-v2 customer-order-shell':'customer-portal customer-portal-v2'}>
  <header className="customer-header">
   <div className="customer-portal-title">
    <span className="customer-brand-mark"><Package aria-hidden="true" size={23}/></span>
    <div><span className="customer-brand">IILAS</span><h1>Customer portal</h1></div>
   </div>
   <div className="customer-account"><span>{profile.displayName}</span><button onClick={()=>exit.current?exit.current(leave):leave()}>Sign out</button></div>
  </header>
  <nav className="co-main-tabs" aria-label="Customer workspace">
   <button aria-current={orders?'page':undefined} onClick={()=>navigation?.go('customerOrders')}><Package aria-hidden="true" size={18}/> Orders</button>
   <button aria-current={orders?undefined:'page'} onClick={()=>navigation?.go('customer')}><Truck aria-hidden="true" size={18}/> Deliveries</button>
  </nav>
  {orders?<CustomerOrders profile={profile} registerExitGuard={registerExitGuard}/>:<CustomerBody profile={profile}/>}
 </main>;
}
function CustomerBody({profile}:{profile:Profile}){
 const navigation=useAppNavigation(),routed=Boolean(navigation),routeId=navigation?.route.module==='customer'?navigation.route.recordId:null;
 const [page,setPage]=useState<CustomerPage|null>(null),[pageIndex,setPageIndex]=useState(0),[cursors,setCursors]=useState<(string|null)[]>([null]),[loadedDetail,setDetail]=useState<CustomerDetail|null>(null),[loading,setLoading]=useState(true),[detailLoading,setDetailLoading]=useState(false),[downloading,setDownloading]=useState(false),[error,setError]=useState('');
 const live=useRef(true),lifecycle=useRef(Symbol()),listEpoch=useRef(0),detailEpoch=useRef(0),listBusy=useRef(false),detailBusy=useRef(false),selection=useRef<string|null>(null),listView=useRef({index:0,cursor:null as string|null}),downloads=useRef(new Set<AbortController>()),urls=useRef(new Set<string>()),heading=useRef<HTMLHeadingElement>(null);
 const detail=routed&&loadedDetail?.shipmentId!==routeId?null:loadedDetail;
 const detailOpen=Boolean(routeId||detail||detailLoading);
 const wasDetailOpen=useRef(false);
 const focusDetail=useRef<'heading'|'refresh'|null>(null),detailRefresh=useRef<HTMLButtonElement>(null),
  opener=useRef<HTMLButtonElement|null>(null),listHeading=useRef<HTMLHeadingElement>(null);
 const current=useCallback(()=>live.current&&auth?.currentUser?.uid===profile.uid&&profile.role==='Customer'&&profile.active&&profile.status==='Approved',[profile.uid,profile.role,profile.active,profile.status]);
 const clearProtected=useCallback(()=>{listEpoch.current++;detailEpoch.current++;listBusy.current=false;detailBusy.current=false;setPage(null);setPageIndex(0);setCursors([null]);listView.current={index:0,cursor:null};setDetail(null);selection.current=null;setLoading(false);setDetailLoading(false);for(const controller of downloads.current)controller.abort();},[]);
 const loadPage=useCallback(async(index:number,cursor:string|null)=>{
  if(!current()||listBusy.current)return;const gen=++listEpoch.current,life=lifecycle.current;listBusy.current=true;setLoading(true);setError('');
  try{const result=validateCustomerList(await workspaceCommand('getCustomerShipments',cursor?{cursor}:{}));if(gen!==listEpoch.current||life!==lifecycle.current||!current())return;setPage(result);setPageIndex(index);listView.current={index,cursor};setCursors(old=>{const next=old.slice(0,index+1);if(result.hasMore)next[index+1]=result.cursor;return next;});}
  catch{if(gen===listEpoch.current&&life===lifecycle.current&&current()){clearProtected();setError('Shipment access is unavailable. Refresh your access or contact the IILAS team.');}}
  finally{if(life===lifecycle.current&&gen===listEpoch.current){listBusy.current=false;if(current())setLoading(false);}}
 },[current,clearProtected]);
 const loadDetail=useCallback(async(shipmentId:string,focus:'heading'|'refresh'|null=null,background=false)=>{
  if(!current())return;
  const gen=++detailEpoch.current,life=lifecycle.current,keepPreview=background&&selection.current===shipmentId;
  selection.current=shipmentId;focusDetail.current=focus;detailBusy.current=true;setDetailLoading(true);setError('');
  // The details are hidden during this check. Keep an already authorised image
  // in memory for the same immutable proof so polling need not download it again.
  if(!keepPreview)setDetail(null);
  try{const result=validateCustomerDetail(await workspaceCommand('getCustomerShipment',{shipmentId}));if(gen!==detailEpoch.current||life!==lifecycle.current||!current())return;if(result.shipmentId!==shipmentId)throw Error('Different shipment');setDetail(result);}
  catch{if(gen===detailEpoch.current&&life===lifecycle.current&&current()){clearProtected();setError('This shipment access is unavailable. Refresh your shipments before continuing.');}}
  finally{if(life===lifecycle.current&&gen===detailEpoch.current){detailBusy.current=false;if(current())setDetailLoading(false);}}
 },[current,clearProtected]);
 useEffect(()=>{
  live.current=true;async function initial(){await loadPage(0,null);}void initial();
  const refresh=()=>{if(document.visibilityState!=='visible'||!current())return;const view=listView.current;if(!listBusy.current)void loadPage(view.index,view.cursor);if(selection.current&&!detailBusy.current)void loadDetail(selection.current,null,true);};
  const interval=setInterval(refresh,30000);window.addEventListener('focus',refresh);
  const controllers=downloads.current,objectUrls=urls.current;
  return()=>{live.current=false;lifecycle.current=Symbol();listBusy.current=false;detailBusy.current=false;clearInterval(interval);window.removeEventListener('focus',refresh);for(const controller of controllers)controller.abort();for(const url of objectUrls)URL.revokeObjectURL(url);objectUrls.clear();};
 },[current,loadPage,loadDetail]);
 useEffect(()=>{
  if(!routed)return;
  let active=true;
  queueMicrotask(()=>{
   if(!active)return;
   if(routeId){void loadDetail(routeId,'heading');return;}
   if(!selection.current)return;
   detailEpoch.current++;selection.current=null;focusDetail.current=null;detailBusy.current=false;
   setDetail(null);setDetailLoading(false);
   for(const controller of downloads.current)controller.abort();
  });
  return()=>{active=false;};
 },[routed,routeId,loadDetail]);
 useEffect(()=>{
  if(!detail||!focusDetail.current)return;
  const target=focusDetail.current==='heading'?heading:detailRefresh;
  focusDetail.current=null;
  target.current?.focus();
 },[detail]);
 useEffect(()=>{
  if(wasDetailOpen.current&&!detailOpen){
   const button=opener.current;
   if(button?.isConnected&&button.getClientRects().length)button.focus();
   else listHeading.current?.focus();
  }
  wasDetailOpen.current=detailOpen;
 },[detailOpen]);
 async function downloadProof(){
  if(!detail?.proof||!auth?.currentUser||!current()||downloading)return;const original=detail,gen=detailEpoch.current,life=lifecycle.current,controller=new AbortController();downloads.current.add(controller);setDownloading(true);setError('');
  const timer=setTimeout(()=>controller.abort(),20000);let rejectAbort:((reason:Error)=>void)|undefined;
  const aborted=new Promise<never>((_,reject)=>{rejectAbort=reject;}),onAbort=()=>rejectAbort?.(Error('Download closed.'));controller.signal.addEventListener('abort',onAbort,{once:true});
  try{
   const blob=await Promise.race([fetchCustomerProof({user:auth.currentUser,customerUid:profile.uid,shipmentId:original.shipmentId,proof:original.proof!,environment:demoEnvironment,siteUrl:window.location.href,isCurrent:current,signal:controller.signal}),aborted]);
   if(gen!==detailEpoch.current||life!==lifecycle.current||!current())return;const url=URL.createObjectURL(blob);urls.current.add(url);const link=document.createElement('a');link.href=url;link.download=original.proof!.fileName;document.body.append(link);link.click();link.remove();setTimeout(()=>{if(urls.current.delete(url))URL.revokeObjectURL(url);},0);
  }catch{if(gen===detailEpoch.current&&life===lifecycle.current&&current()){clearProtected();setError('The current proof could not be authorised or downloaded. Refresh your shipments.');}}
  finally{clearTimeout(timer);controller.signal.removeEventListener('abort',onAbort);downloads.current.delete(controller);if(current())setDownloading(false);}
 }
 function refreshShipments(){
  void loadPage(0,null);
  if(selection.current&&!detailBusy.current)void loadDetail(selection.current);
 }
 function closeDetails(){
  navigation?.go('customer');
  if(!page)void loadPage(0,null);
  detailEpoch.current++;selection.current=null;focusDetail.current=null;detailBusy.current=false;
  setDetail(null);setDetailLoading(false);
  for(const controller of downloads.current)controller.abort();
 }
 const proofImage=detail?.proof&&detail.proof.contentType.startsWith('image/')?detail.proof:null;
 return <>
  {error&&<p role="alert" className="error">{error}</p>}
  <div className="customer-workspace" data-detail-open={detailOpen}>
   <section className="customer-shipments" aria-labelledby="customer-list-title" aria-busy={loading}>
    <div className="customer-list-heading">
     <h2 ref={listHeading} id="customer-list-title" tabIndex={-1}>Your shipments</h2>
     <button disabled={loading} onClick={refreshShipments}><RefreshCw aria-hidden="true" size={16}/> Refresh shipments</button>
    </div>
    {loading?<p className="customer-list-message" role="status">Loading your shipments…</p>:page?.rows.length?
     <div className="customer-shipment-list">{page.rows.map(row=><article className="customer-shipment" key={row.shipmentId}
       data-selected={detail?.shipmentId===row.shipmentId}>
      <div className="customer-shipment-identity"><h3>{row.reference||'Reference unavailable'}</h3><ShipmentStatus status={row.status}/></div>
      {row.expectedDelivery&&customerShipmentProgress(row.status).showEstimate&&<p><CalendarDays aria-hidden="true" size={15}/> Expected {expectedDate(row.expectedDelivery)}</p>}
      <button className="customer-view" aria-label={`View shipment ${row.reference||row.shipmentId}`}
       aria-controls="customer-shipment-detail" aria-current={detail?.shipmentId===row.shipmentId?true:undefined} onClick={event=>{opener.current=event.currentTarget;if(navigation)navigation.go('customer',row.shipmentId);else void loadDetail(row.shipmentId,'heading');}}>
       View shipment <ArrowRight aria-hidden="true" size={16}/>
      </button>
     </article>)}</div>:
     <div className="customer-list-message"><h3>{page?'No shared shipments on this page':'Shipment list unavailable'}</h3>
      <p>{page?'A staff member can share a shipment with your account.':'Refresh your shipments to check access.'}</p></div>}
    {(pageIndex>0||page?.hasMore)&&<nav className="customer-actions" aria-label="Shipment pages">
     <button aria-label="Previous shipment page" disabled={loading||pageIndex===0} onClick={()=>void loadPage(pageIndex-1,cursors[pageIndex-1]??null)}><ChevronLeft aria-hidden="true" size={16}/> Previous</button>
     <span>Page {pageIndex+1}</span>
     <button aria-label="Next shipment page" disabled={loading||!page?.hasMore} onClick={()=>void loadPage(pageIndex+1,page?.cursor??null)}>Next <ChevronRight aria-hidden="true" size={16}/></button>
    </nav>}
    {page&&<p className="customer-caption customer-list-caption">Checked {time(page.observedAtMs)}</p>}
   </section>
   <div className="customer-detail-column" id="customer-shipment-detail">
    {detailOpen&&<button type="button" className="customer-back" onClick={closeDetails}><ArrowLeft aria-hidden="true" size={17}/> Back to shipments</button>}
    {detailLoading&&<div className="customer-card customer-placeholder" role="status">Checking shipment access…</div>}
    {detail?<section className="customer-card customer-detail" aria-label="Selected shipment" hidden={detailLoading}>

     <div className="customer-shipment-summary">
      <div><h2 ref={heading} tabIndex={-1}>{detail.reference||'Reference unavailable'}</h2><ShipmentStatus status={detail.status}/>
       <p>{customerShipmentProgress(detail.status).description}</p>{detail.expectedDelivery&&customerShipmentProgress(detail.status).showEstimate&&<p><CalendarDays aria-hidden="true" size={16}/> Expected delivery <strong>{expectedDate(detail.expectedDelivery)}</strong></p>}
      </div>
      <button ref={detailRefresh} onClick={()=>void loadDetail(detail.shipmentId,'refresh')}><RefreshCw aria-hidden="true" size={16}/> Refresh shipment</button>
     </div>
     <div className="customer-detail-grid" data-proof-image={!!proofImage}>
      <section className="customer-timeline-panel">
       <div className="customer-section-title"><Clock3 aria-hidden="true" size={19}/><h3>Delivery updates</h3></div>
       {detail.timeline.rows.length?<ol className="customer-timeline">{detail.timeline.rows.map((event,i)=>
        <li key={i}><b>{customerShipmentProgress(event.status).label}</b><span>{time(event.atMs)}</span></li>)}</ol>:<p>No delivery updates are available.</p>}
       {detail.timeline.hasMore&&<p className="customer-caption">Showing the latest 20 updates.</p>}
      </section>
      {!detailLoading&&activeStatuses.includes(detail.status)&&<DriverLocation location={detail.location} observedAtMs={detail.observedAtMs}/>}
      {detail.status==='Delivered'&&<section className="customer-proof">
       <div className="customer-section-title"><FileText aria-hidden="true" size={19}/><h3>Proof of delivery</h3></div>
       {detail.proof?<><p className="customer-proof-name">{detail.proof.fileName}</p>
        {proofImage&&<ProofImage key={`${detail.shipmentId}:${proofImage.evidenceId}`} proof={proofImage} shipmentId={detail.shipmentId}
         reference={detail.reference} customerUid={profile.uid} isCurrent={current} visible={!detailLoading}/>}
        <button className="customer-primary" disabled={downloading}
        onClick={()=>void downloadProof()}><Download aria-hidden="true" size={16}/>{downloading?'Downloading…':'Download current proof'}</button></>:
        <p>Proof is unavailable for this shipment.</p>}
      </section>}
     </div>
    </section>:!detailOpen&&page?.rows.length?<div className="customer-card customer-placeholder">
     <Truck aria-hidden="true" size={28}/><h2>Choose a shipment</h2><p>View delivery updates, shared driver location, and proof of delivery.</p>
    </div>:null}
   </div>
  </div>
 </>;
}


