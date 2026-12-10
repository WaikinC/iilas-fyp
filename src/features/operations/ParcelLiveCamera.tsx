import {demoEnvironment,sessionRecoveryStorage} from '../../../lib/firebaseRuntime';
import {useEffect,useId,useLayoutEffect,useRef,useState} from 'react';
import {collection,doc,endAt,endBefore,limit,limitToLast,onSnapshot,orderBy,query,startAfter,startAt,where} from 'firebase/firestore';
import type {DocumentData,QueryConstraint,QueryDocumentSnapshot} from 'firebase/firestore';
import {getBytes,getMetadata,ref} from 'firebase/storage';
import {storage as configuredStorage} from '../../../lib/firebaseRuntime';
import {auth,db} from '../../../lib/firebase';
import {getActiveWorkspace,workspaceCommand} from '../../../lib/workspace';
import {canReadParcelLive,canStartParcelLive,parcelLiveFrameKey,parcelLiveReasonMessage,toPublicParcelLiveFrame,toPublicParcelLiveSession} from '../../../lib/parcelLive';
import type {ParcelLiveFramePublic,ParcelLiveReviewDecision,ParcelLiveReviewInput,ParcelLiveSessionPublic} from '../../../lib/parcelLive';
import {createParcelLiveClient} from '../../../lib/parcelLiveClient';
import type {ParcelLiveClient,ParcelLiveClientCapture,ParcelLiveClientSnapshot,ParcelLiveCommand} from '../../../lib/parcelLiveClient';
import {createParcelLiveSession} from '../../../lib/parcelLiveSession';
import type {ParcelLiveReason,ParcelLiveSession,ParcelLiveSnapshot} from '../../../lib/parcelLiveSession';
import type {EvidenceStage} from '../../../lib/parcelEvidence';
import type {Membership} from '../workspace/WorkspaceGate';
import type {DataRecord} from './Operations';
import {CameraSession,evidenceComposerKey} from './parcelCapture';
import {captureParcelLiveFrame} from './parcelLiveCapture';
import './parcelCapture.css';

export interface ParcelLiveCameraProps {
  member:Membership;shipment:DataRecord;stage:EvidenceStage;
  /** Parent controls mutual exclusion with manual photo/file acquisition. */
  active:boolean;onOpen:()=>void;onClose:()=>void;
  /** Disable acquisition during manual photo/file/upload work; history stays readable. */
  acquisitionDisabled?:boolean;
}
const idle:ParcelLiveSnapshot={state:'Idle',sessionId:null,attempted:0,completed:0,dropped:0,lastResult:null,reason:null,current:false,resultAgeMs:null};
function retainedStorage(){
  if(!configuredStorage)throw Error('The configured evidence service is unavailable.');return configuredStorage;
}
function localReason(reason:ParcelLiveReason|null){
  if(reason==='unavailable')return 'Live analysis is unavailable. Review recorded evidence manually.';
  if(reason==='hidden'||reason==='pagehide')return 'Live camera stopped when this page left the foreground.';
  if(reason==='track-ended')return 'The camera stream ended. Open the camera explicitly when ready.';
  if(reason==='context-changed')return 'Live analysis stopped because account or shipment context changed.';
  if(reason==='frame-limit'||reason==='lifetime-limit')return 'The live session reached its sample or time limit.';
  if(reason==='user-stop'||reason==='disposed')return 'Live analysis stopped. Already transmitted samples may remain retained.';
  return reason?'The live session stopped. Check any saved session before starting again.':'';
}
const recorded=(time:number|null)=>time===null?'Not recorded':new Date(time).toLocaleString();
const parcelDetailTime=(time:number|null)=>time===null?'Not recorded':new Date(time).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'medium'});
type SessionCursor=QueryDocumentSnapshot<DocumentData>;
type SessionPage={direction:'latest'}|{direction:'older'|'newer';cursor:SessionCursor;inclusive?:boolean};
type SessionBounds={first:SessionCursor|null;last:SessionCursor|null;mayHaveOlder:boolean;mayHaveNewer:boolean;empty:boolean};

const PREVIEW_ORIGINS=new Set(['http://127.0.0.1:5173','http://localhost:5173']);
const PREVIEW_URL='http://127.0.0.1:8000/preview/live-parcel';
const PREVIEW_INTERVAL_MS=450;
const PREVIEW_MAX_AGE_MS=2500;
const SAVE_MIN_CONFIDENCE=0.8;
const PREVIEW_RESPONSE_LIMIT=4096;

type PreviewBox={left:number;top:number;width:number;height:number};
type PreviewDetection={status:'Detected';imageSha256:string;box:PreviewBox;detectionConfidence:number}
  & ({condition:'Normal'|'Damaged';confidence:number}|{condition:null;confidence:null});
type PreviewResponse=PreviewDetection|{status:'NoParcel';imageSha256:string};
type PreviewDisplay='Checking'|'NoParcel'|'Unavailable'|{result:PreviewDetection;width:number;height:number};
type PreviewCandidate={sessionId:string;frame:ParcelLiveClientCapture;capturedAt:number};

function exactKeys(value:Record<string,unknown>,keys:string[]){
  return Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));
}
function isRecord(value:unknown):value is Record<string,unknown>{
  return value!==null&&typeof value==='object'&&!Array.isArray(value);
}
function isScore(value:unknown):value is number{
  return typeof value==='number'&&Number.isFinite(value)&&value>=0&&value<=1;
}
function readPreviewResponse(value:unknown,expectedHash:string):PreviewResponse{
  if(!isRecord(value)||value.imageSha256!==expectedHash)throw new Error('Preview response could not be verified.');
  if(value.status==='NoParcel'&&exactKeys(value,['status','imageSha256']))return {status:'NoParcel',imageSha256:expectedHash};
  if(value.status!=='Detected'||!exactKeys(value,['status','imageSha256','box','detectionConfidence','condition','confidence'])
    ||!isRecord(value.box)||!exactKeys(value.box,['left','top','width','height'])||!isScore(value.detectionConfidence)){
    throw new Error('Preview response could not be verified.');
  }
  const {left,top,width,height}=value.box;
  if(!isScore(left)||!isScore(top)||!isScore(width)||!isScore(height)||width<=0||height<=0||left+width>1.000001||top+height>1.000001){
    throw new Error('Preview box could not be verified.');
  }
  const base={status:'Detected' as const,imageSha256:expectedHash,box:{left,top,width,height},detectionConfidence:value.detectionConfidence};
  if(value.condition===null&&value.confidence===null)return {...base,condition:null,confidence:null};
  if((value.condition==='Normal'||value.condition==='Damaged')&&isScore(value.confidence)){
    return {...base,condition:value.condition,confidence:value.confidence};
  }
  throw new Error('Preview condition could not be verified.');
}
async function readBoundedPreviewJSON(response:Response){
  const reader=response.body?.getReader();
  if(!reader)throw new Error('Preview response is empty.');
  const decoder=new TextDecoder('utf-8',{fatal:true});
  let size=0,text='';
  try{
    for(;;){
      const {done,value}=await reader.read();
      if(done)break;
      size+=value.byteLength;
      if(size>PREVIEW_RESPONSE_LIMIT){void reader.cancel().catch(()=>{});throw new Error('Preview response is too large.');}
      text+=decoder.decode(value,{stream:true});
    }
    return JSON.parse(text+decoder.decode()) as unknown;
  }finally{reader.releaseLock();}
}
function encodePreviewJPEG(bytes:ArrayBuffer){
  const view=new Uint8Array(bytes);
  let binary='';
  for(let offset=0;offset<view.length;offset+=8192)binary+=String.fromCharCode(...view.subarray(offset,offset+8192));
  return btoa(binary);
}
function previewLabel(preview:PreviewDisplay){
  if(preview==='NoParcel')return 'No single parcel detected';
  if(preview==='Unavailable')return 'Live detection unavailable';
  if(preview==='Checking')return 'Checking for a parcel…';
  const {condition,confidence}=preview.result;
  return condition===null?'Parcel detected · Condition unavailable':condition+' · '+(confidence*100).toFixed(1)+'% model confidence';
}
function ParcelPreviewOverlay({preview}:{preview:PreviewDisplay}){
  return <>
    {typeof preview==='object'&&(()=>{
      const {result,width,height}=preview;
      const box={x:result.box.left*width,y:result.box.top*height,width:result.box.width*width,height:result.box.height*height};
      return <svg className="parcel-stream-overlay" viewBox={'0 0 '+width+' '+height} aria-hidden="true">
        <rect className="parcel-stream-box-outline" {...box} vectorEffect="non-scaling-stroke"/>
        <rect className={'parcel-stream-box'+(result.condition==='Damaged'?' parcel-stream-box-damaged':'')} {...box} vectorEffect="non-scaling-stroke"/>
      </svg>;
    })()}
    <p className="parcel-stream-label">{previewLabel(preview)}</p>
  </>;
}

/** Historical shared reads stay outside the acquisition permission branch. */
export default function ParcelLiveCamera(props:ParcelLiveCameraProps){
  const {member,shipment,stage,active,onClose}=props;
  const identity=evidenceComposerKey(member,shipment,stage),[openedFor,setOpenedFor]=useState<string|null>(null);
  const readable=canReadParcelLive({account:member,scopeId:member.workspaceId,ownerId:member.workspaceId});
  useLayoutEffect(()=>{if(active&&(!readable||openedFor!==identity))onClose();},[active,onClose,readable,openedFor,identity]);
  if(!readable)return null;
  return <LiveContext key={identity} {...props} active={props.active&&openedFor===identity} onOpen={()=>{setOpenedFor(identity);props.onOpen();}}/>;
}

function LiveContext({member,shipment,stage,active,onOpen,onClose,acquisitionDisabled=false}:ParcelLiveCameraProps){
  const allowed=canStartParcelLive({account:member,scopeId:member.workspaceId,ownerId:member.workspaceId,role:member.role,shipmentStatus:String(shipment.status??''),stage,actorUid:member.uid,assignedDriverUid:String(shipment.driverUid??'')});
  const video=useRef<HTMLVideoElement>(null),camera=useRef<CameraSession|null>(null),controller=useRef<ParcelLiveSession|null>(null),client=useRef<ParcelLiveClient|null>(null),mounted=useRef(false),operation=useRef(false),mediaGeneration=useRef(0);
  const streaming=demoEnvironment.mode==='local-emulator'&&typeof window!=='undefined'&&PREVIEW_ORIGINS.has(window.location.origin);
  const [preview,setPreview]=useState<PreviewDisplay>('Checking');
  const previewAbort=useRef<AbortController|null>(null),previewFlight=useRef<AbortController|null>(null),saveFlight=useRef<object|null>(null);
  const previewCandidate=useRef<PreviewCandidate|null>(null);
  const [ready,setReady]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[storageFailure,setStorageFailure]=useState(false);
  const [saved,setSaved]=useState<ParcelLiveClientSnapshot|null>(null),[live,setLive]=useState<ParcelLiveSnapshot>(idle),[sessions,setSessions]=useState<ParcelLiveSessionPublic[]>([]),[frames,setFrames]=useState<ParcelLiveFramePublic[]>([]),[selected,setSelected]=useState<string|null>(null),[loading,setLoading]=useState(!!db);
  const [sessionPage,setSessionPage]=useState<SessionPage>({direction:'latest'}),[sessionBounds,setSessionBounds]=useState<SessionBounds>({first:null,last:null,mayHaveOlder:false,mayHaveNewer:false,empty:false}),[historyError,setHistoryError]=useState(''),[historyNotice,setHistoryNotice]=useState('');
  const historyGeneration=useRef(0),watchGeneration=useRef(0);
  const resultPanel=useRef<HTMLDivElement>(null);
  const viewedSession=selected??live.sessionId??(sessionPage.direction==='latest'?sessions.find(record=>record.completedCount>0)?.sessionId??null:null);
  const identity=evidenceComposerKey(member,shipment,stage);
  function stillCurrent(){
    const current=getActiveWorkspace();
    return mounted.current&&auth?.currentUser?.uid===member.uid&&!!current&&evidenceComposerKey(current,shipment,stage)===identity;
  }
  function refresh(){
    if(!mounted.current||!client.current)return;
    try{setSaved(client.current.snapshot());setStorageFailure(false);}catch{setStorageFailure(true);}
  }
  function releaseMedia(){
    mediaGeneration.current++;camera.current?.stop();camera.current=null;
    if(video.current)video.current.srcObject=null;
    previewAbort.current?.abort();previewCandidate.current=null;
    if(mounted.current){setReady(false);setPreview('Checking');}
  }
  function stop(reason:ParcelLiveReason='user-stop'){
    controller.current?.stop(reason);releaseMedia();
    if(mounted.current){setLive(controller.current?.snapshot()??idle);onClose();}
  }
  useLayoutEffect(()=>{
    mounted.current=true;
    try{
      const adapter=createParcelLiveClient({storage:sessionRecoveryStorage,context:{scopeId:member.workspaceId,actorUid:member.uid,shipmentId:shipment.id,stage},command:workspaceCommand as ParcelLiveCommand,onChange:()=>{if(mounted.current)refresh();}});
      client.current=adapter;refresh();
    }catch{queueMicrotask(()=>{if(mounted.current)setStorageFailure(true);});}
    return()=>{
      mounted.current=false;controller.current?.dispose();controller.current=null;releaseMedia();client.current?.dispose();client.current=null;
    };
    // This entire owner remounts on the full authority/shipment identity above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[]);
  useLayoutEffect(()=>{
    if(!active||!allowed||acquisitionDisabled){controller.current?.stop(active?'context-changed':'user-stop');releaseMedia();if(active)onClose();return;}
    const owner=new CameraSession();camera.current=owner;const generation=++mediaGeneration.current;const element=video.current;
    let alive=true;
    const isCurrent=()=>alive&&stillCurrent()&&generation===mediaGeneration.current&&camera.current===owner;
    const interrupt=(reason:ParcelLiveReason)=>{if(isCurrent())stop(reason);};
    const hidden=()=>{if(document.hidden)interrupt('hidden');},pagehide=()=>interrupt('pagehide'),ended=()=>interrupt('track-ended');
    document.addEventListener('visibilitychange',hidden);window.addEventListener('pagehide',pagehide);
    void (async()=>{
      try{
        if(document.hidden||!window.isSecureContext||!navigator.mediaDevices?.getUserMedia)throw new Error();
        const stream=await owner.start(()=>navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:'environment'},width:{ideal:1280},height:{ideal:720}}}));
        if(!stream||!isCurrent()||!element){owner.stop();return;}
        stream.getTracks().forEach(track=>track.addEventListener('ended',ended,{once:true}));element.srcObject=stream;
        await element.play();
        if(!isCurrent()||!owner.isCurrent(stream)){owner.stop();return;}
        setReady(true);setError('');
      }catch{owner.stop();if(isCurrent()){setReady(false);setError('The live camera could not start. Close it and check browser permission or choose a manual photo.');}}
    })();
    return()=>{alive=false;owner.stop();if(element)element.srcObject=null;document.removeEventListener('visibilitychange',hidden);window.removeEventListener('pagehide',pagehide);};
    // Camera lifetime is controlled by active plus the immutable context owner.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[active,allowed,acquisitionDisabled]);
  useEffect(()=>{
    const timer=window.setInterval(()=>{if(mounted.current&&controller.current)setLive(controller.current.snapshot());},1000);
    return()=>window.clearInterval(timer);
  },[]);
  useEffect(()=>{
    if(!db)return;let alive=true;const generation=++historyGeneration.current;
    const constraints:QueryConstraint[]=[where('ownerId','==',member.workspaceId),where('shipmentId','==',shipment.id),orderBy('createdAt','desc')];
    if(sessionPage.direction==='latest')constraints.push(limit(20));
    else if(sessionPage.direction==='older')constraints.push(sessionPage.inclusive?startAt(sessionPage.cursor):startAfter(sessionPage.cursor),limit(20));
    else constraints.push(sessionPage.inclusive?endAt(sessionPage.cursor):endBefore(sessionPage.cursor),limitToLast(20));
    const unsubscribe=onSnapshot(query(collection(db,'parcelLiveSessions'),...constraints),snapshot=>{
      if(!alive||generation!==historyGeneration.current||!mounted.current)return;const records:ParcelLiveSessionPublic[]=[];let invalid=false;
      for(const document of snapshot.docs){
        try{
          const value=toPublicParcelLiveSession(document.data());if(value.sessionId!==document.id||value.ownerId!==member.workspaceId||value.shipmentId!==shipment.id)throw new Error();records.push(value);
          const running=controller.current?.snapshot();
          if(value.state!=='Open'&&running?.sessionId===value.sessionId&&['Starting','Running'].includes(running.state)&&stillCurrent())stop(value.state==='Expired'?'expired':'context-changed');
        }catch{invalid=true;if(controller.current?.snapshot().sessionId===document.id&&stillCurrent())stop('invalid-result');}
      }
      setSessions(records);setLoading(false);setHistoryError(invalid?'A saved live session could not be verified. Check saved records before relying on them.':'');
      if(snapshot.docs.length){
        setSessionBounds({first:snapshot.docs[0],last:snapshot.docs[snapshot.docs.length-1],mayHaveOlder:sessionPage.direction==='newer'||snapshot.docs.length===20,mayHaveNewer:sessionPage.direction!=='latest',empty:false});setHistoryNotice('');
      }else if(sessionPage.direction==='latest'){
        setSessionBounds({first:null,last:null,mayHaveOlder:false,mayHaveNewer:false,empty:true});setHistoryNotice('No recorded live sessions for this shipment.');
      }else{
        // A boundary query can be empty without retaining a growing page stack.
        // Its one anchor permits an inclusive return to the preceding page.
        setSessionBounds({first:sessionPage.cursor,last:sessionPage.cursor,mayHaveOlder:sessionPage.direction==='newer',mayHaveNewer:sessionPage.direction==='older',empty:true});setHistoryNotice(sessionPage.direction==='older'?'No older sessions. Select Newer or Latest to return.':'No newer sessions. Select Older or Latest to return.');
      }
    },()=>{if(alive&&generation===historyGeneration.current&&mounted.current){setLoading(false);setHistoryError('This history page could not be loaded. Any previous page and selected frame remain available. Select Latest or try a page again.');}});
    return()=>{alive=false;unsubscribe();};
    // The containing owner is keyed by every authority/shipment version.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[member.workspaceId,shipment.id,sessionPage]);
  useEffect(()=>{
    if(!db||live.state!=='Running'||!live.sessionId)return;
    let alive=true;const generation=++watchGeneration.current,sessionId=live.sessionId,owner=controller.current;
    const current=()=>alive&&generation===watchGeneration.current&&controller.current===owner&&owner?.snapshot().sessionId===sessionId&&owner.snapshot().state==='Running'&&stillCurrent();
    // Paging historical records must not remove the foreground stop fence.
    // This bounded single-document observer validates transiently, retaining no
    // additional historical session DTO or page history.
    const unsubscribe=onSnapshot(doc(db,'parcelLiveSessions',sessionId),snapshot=>{
      if(!current())return;
      try{
        if(!snapshot.exists())throw new Error();const value=toPublicParcelLiveSession(snapshot.data());
        if(snapshot.id!==sessionId||value.sessionId!==sessionId||value.ownerId!==member.workspaceId||value.actorUid!==member.uid||value.shipmentId!==shipment.id||value.stage!==stage)throw new Error();
        if(value.state!=='Open')stop(value.state==='Expired'?'expired':'context-changed');
      }catch{if(current())stop('invalid-result');}
    },()=>{if(current())stop('invalid-result');});
    return()=>{alive=false;unsubscribe();};
    // The keyed owner supplies immutable authority bindings for this watcher.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[live.sessionId,live.state,member.workspaceId,member.uid,shipment.id,stage]);
  useEffect(()=>{
    if(!db||!viewedSession)return;let alive=true,revision=0;
    const unsubscribe=onSnapshot(query(collection(db,'parcelLiveFrames'),where('ownerId','==',member.workspaceId),where('sessionId','==',viewedSession),orderBy('sequence','asc'),limit(12)),snapshot=>{
      const currentRevision=++revision;
      void (async()=>{
        const records:ParcelLiveFramePublic[]=[];let invalid=false;
        for(const document of snapshot.docs){try{const value=toPublicParcelLiveFrame(document.data());const key=await parcelLiveFrameKey(value.ownerId,value.sessionId,value.frameId);if(!alive||revision!==currentRevision)return;if(document.id!==key||value.ownerId!==member.workspaceId||value.shipmentId!==shipment.id||value.sessionId!==viewedSession)throw new Error();records.push(value);}catch{invalid=true;}}
        if(!alive||revision!==currentRevision)return;setFrames(records);if(invalid)setError('A saved live frame could not be verified. Its result is unavailable.');
      })();
    },()=>{if(alive){setFrames([]);setError('Saved live frames could not be loaded. Check connection and account access.');}});
    return()=>{alive=false;revision++;unsubscribe();};
  },[member.workspaceId,shipment.id,viewedSession]);
  useEffect(()=>{
    const sessionId=live.sessionId,element=video.current,owner=camera.current;
    const stream=element?.srcObject as MediaStream|null;
    if(!streaming||!active||!allowed||acquisitionDisabled||!ready||live.state!=='Running'||!sessionId||!element||!owner||!stream)return;
    const boundSessionId=sessionId;
    const abort=new AbortController();
    previewAbort.current=abort;
    let timer:number|undefined,expiry:number|undefined,videoRevision=0;
    const current=()=>!abort.signal.aborted&&!document.hidden&&stillCurrent()
      &&camera.current===owner&&owner.isCurrent(stream)&&element.srcObject===stream
      &&controller.current?.snapshot().state==='Running'&&controller.current.snapshot().sessionId===sessionId;
    function clear(display:PreviewDisplay){
      if(!current())return;
      previewCandidate.current=null;
      window.clearTimeout(expiry);
      setPreview(display);
    }
    function schedule(delay:number){
      if(current())timer=window.setTimeout(()=>void check(),delay);
    }
    async function check(){
      if(!current())return;
      if(previewFlight.current){schedule(PREVIEW_INTERVAL_MS);return;}
      previewFlight.current=abort;
      let delay=PREVIEW_INTERVAL_MS,repeat=true;
      try{
        const user=auth?.currentUser;
        if(!user||user.uid!==member.uid){clear('Unavailable');repeat=false;return;}
        const token=await user.getIdToken();
        if(!current())return;
        const revision=videoRevision,capturedAt=performance.now();
        const frame=await captureParcelLiveFrame(element!,{signal:abort.signal,isCurrent:current});
        const bytes=await frame.payload.blob.arrayBuffer();
        const digest=await crypto.subtle.digest('SHA-256',bytes);
        if(!current())return;
        const imageSha256=Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');
        const response=await fetch(PREVIEW_URL,{
          method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
          body:JSON.stringify({sessionId:boundSessionId,imageBase64:encodePreviewJPEG(bytes)}),
          signal:AbortSignal.any([abort.signal,AbortSignal.timeout(30000)]),credentials:'omit',redirect:'error',cache:'no-store',
        });
        if(!current()){void response.body?.cancel().catch(()=>{});return;}
        if(!response.ok){
          void response.body?.cancel().catch(()=>{});
          clear(response.status===429?'Checking':'Unavailable');
          repeat=![401,403].includes(response.status);
          delay=1250;
          return;
        }
        const result=readPreviewResponse(await readBoundedPreviewJSON(response),imageSha256);
        if(!current())return;
        if(revision!==videoRevision){clear('Checking');delay=0;return;}
        const remaining=PREVIEW_MAX_AGE_MS-(performance.now()-capturedAt);
        if(remaining<=0){clear('Checking');delay=0;return;}
        if(result.status==='NoParcel'){clear('NoParcel');return;}
        clear({result,width:frame.payload.width,height:frame.payload.height});
        if(result.condition!==null&&result.confidence>=SAVE_MIN_CONFIDENCE)previewCandidate.current={sessionId:boundSessionId,frame,capturedAt};
        expiry=window.setTimeout(()=>clear('Checking'),remaining);
      }catch{
        if(current()){clear('Unavailable');delay=1250;}
      }finally{
        if(previewFlight.current===abort)previewFlight.current=null;
        // The controller starts from these exact bytes only after the preview
        // request has fully settled. The lightweight preview can update while evidence saves.
        if(current()&&previewCandidate.current?.sessionId===sessionId)controller.current?.requestCapture();
        if(repeat)schedule(delay);
      }
    }
    const resized=()=>{videoRevision++;clear('Checking');};
    element.addEventListener('resize',resized);
    void check();
    return()=>{
      abort.abort();window.clearTimeout(timer);window.clearTimeout(expiry);
      element.removeEventListener('resize',resized);
      if(previewAbort.current===abort){previewAbort.current=null;previewCandidate.current=null;}
    };
    // The keyed owner controls user/shipment/media lifetime for this effect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[streaming,active,allowed,acquisitionDisabled,ready,live.state,live.sessionId]);
  async function start(){
    const adapter=client.current,element=video.current,owner=camera.current,stream=element?.srcObject as MediaStream|null;
    if(!adapter||!element||!owner||!stream||!owner.isCurrent(stream)||!allowed||acquisitionDisabled||!ready||operation.current||!stillCurrent())return;
    try{const snapshot=adapter.snapshot();if(snapshot.pending||snapshot.busy||storageFailure)return;}catch{setStorageFailure(true);return;}
    operation.current=true;setBusy(true);setError('');setNotice('');controller.current?.dispose();
    const generation=mediaGeneration.current;
    const isCurrent=()=>stillCurrent()&&generation===mediaGeneration.current&&camera.current===owner&&owner.isCurrent(stream)&&!document.hidden;
    const getCandidate=()=>{
      const candidate=previewCandidate.current;
      const sessionId=controller.current?.snapshot().sessionId;
      return isCurrent()&&!previewFlight.current&&!saveFlight.current&&candidate&&candidate.sessionId===sessionId
        &&performance.now()-candidate.capturedAt<PREVIEW_MAX_AGE_MS?candidate:null;
    };
    const savingOwner={};
    const finishSave=()=>{if(saveFlight.current===savingOwner)saveFlight.current=null;};
    const running=createParcelLiveSession({
      open:input=>adapter.open(input),
      ...(streaming?{canCapture:()=>!!getCandidate()}:{}),
      capture:async input=>{
        if(!streaming)return adapter.capture(input,()=>captureParcelLiveFrame(element,{signal:input.signal,isCurrent}));
        const candidate=getCandidate();
        if(!candidate||input.sessionId!==candidate.sessionId)throw new Error('A fresh parcel photo is required.');
        previewCandidate.current=null;
        saveFlight.current=savingOwner;
        try{
          const frame=await adapter.capture(input,async()=>candidate.frame);
          return {...frame,capturedAtMonotonic:candidate.capturedAt};
        }catch(error){finishSave();throw error;}
      },
      submit:async input=>{
        try{return await adapter.submit({...input,payload:input.payload as ParcelLiveClientCapture['payload']});}
        finally{finishSave();}
      },
      close:input=>adapter.close(input),
      onEvent:event=>{
        if(!stillCurrent()||controller.current!==running)return;
        setLive(running.snapshot());refresh();
        if(event.type==='state'&&['Stopped','Unavailable'].includes(event.state)){releaseMedia();onClose();}
        if(event.type==='closed'&&!event.acknowledged)setNotice('Stop was not confirmed. Check or stop the saved session before starting again.');
      },
    });
    setSelected(null);controller.current=running;
    try{await running.start();if(stillCurrent()&&running.snapshot().state==='Stopped')setError('The live session could not be confirmed. Check the saved session before starting again.');}
    catch{if(stillCurrent())setError('The live session could not be confirmed. Check the saved session before starting again.');}
    finally{operation.current=false;if(mounted.current){setBusy(false);refresh();}}
  }
  async function recover(stopSaved=false){
    if(!client.current||operation.current||!stillCurrent())return;
    operation.current=true;setBusy(true);setError('');setNotice('');
    controller.current?.stop('user-stop');releaseMedia();onClose();
    try{await (stopSaved?client.current.stopSaved():client.current.recover());if(stillCurrent())setNotice('Saved session checked. Recorded frames are historical; starting again is explicit.');}
    catch{if(stillCurrent())setError('The saved live session could not be confirmed. Its original IDs remain available for another explicit check.');}
    finally{operation.current=false;if(mounted.current){setBusy(false);refresh();}}
  }
  async function closeInterrupted(record:ParcelLiveSessionPublic){
    if(!client.current||operation.current||!stillCurrent()||['Starting','Running'].includes(live.state)&&live.sessionId===record.sessionId)return;
    operation.current=true;setBusy(true);setError('');setNotice('');releaseMedia();onClose();
    try{const ack=await client.current.cleanup(record);if(!stillCurrent())return;if(!ack.released)throw new Error();setNotice('Interrupted request closed. Starting another live session requires an explicit request.');}
    catch{if(stillCurrent())setError('This interrupted session could not be closed. Its saved identity remains available for another explicit check.');}
    finally{operation.current=false;if(mounted.current){setBusy(false);refresh();}}
  }
  function pageSessions(direction:'older'|'newer'|'latest'){
    if(loading||!stillCurrent())return;
    const cursor=direction==='older'?sessionBounds.last:sessionBounds.first;
    if(direction!=='latest'&&!cursor)return;
    // Invalidate old callbacks synchronously, before React subscribes the new
    // page. Keep the one selected frame query/review stable across navigation.
    historyGeneration.current++;setLoading(true);setHistoryError('');setHistoryNotice('');
    setSessionPage(direction==='latest'?{direction}:{direction,cursor:cursor!,inclusive:sessionBounds.empty});
  }
  const frameMap=new Map(frames.map(record=>[record.frameId,record]));
  if(saved?.frame&&saved.frame.shipmentId===shipment.id){const old=frameMap.get(saved.frame.frameId);if(!old||saved.frame.version>=old.version)frameMap.set(saved.frame.frameId,saved.frame);}
  const pending=saved?.pending,blocked=saved?.blocked,canReview=member.active&&member.status==='Approved'&&['Admin','Manager'].includes(member.role);
  const working=live.state==='Starting'||live.state==='Running';
  const recordedFrames=[...frameMap.values()].filter(record=>record.sessionId===viewedSession||((working||!selected)&&record.frameId===saved?.frame?.frameId));
  const featured=recordedFrames.find(record=>record.frameId===live.lastResult?.frameId&&(!selected||working))
    ??recordedFrames.filter(record=>record.sessionId===viewedSession).at(-1)
    ??recordedFrames.at(-1);
  const earlier=recordedFrames.filter(record=>record!==featured);
  const canClose=(record:ParcelLiveSessionPublic)=>(record.actorUid===member.uid||canReview)
    &&(record.state==='Open'||!!pending&&['Expired','Stale'].includes(record.state))
    &&!(working&&live.sessionId===record.sessionId);
  const renderFrame=(record:ParcelLiveFramePublic)=><LiveFrame key={[record.sessionId,record.frameId,record.version].join(':')} record={record} current={live.current&&live.lastResult?.sessionId===record.sessionId&&live.lastResult?.frameId===record.frameId} canReview={canReview} stillCurrent={stillCurrent} reviewFrame={(frame,input)=>{const adapter=client.current;if(!adapter)return Promise.reject(new Error());return adapter.review(frame,input);}} onReviewed={()=>refresh()}/>;

  return <section className="parcel-live" aria-label="Live parcel camera analysis">
    <h4>Live parcel camera</h4>
    <p className="parcel-live-intro">{allowed?'Check the visible sides of a parcel. AI results require human review.':'You can view saved results for this shipment.'}</p>
    {storageFailure&&<p role="alert" className="error">Saved sessions cannot be checked. Enable session storage and check the saved session before starting again.</p>}
    {allowed&&!active&&<div className="evidence-actions"><button type="button" className="primary navy" disabled={acquisitionDisabled||busy||!!pending||!!saved?.busy||storageFailure} onClick={()=>{if(acquisitionDisabled)return;setError('');onOpen();}}>Open live camera</button></div>}
    {active&&allowed&&<div className="parcel-camera">
      {!working&&<p role="status">{ready?'Camera preview ready':'Opening camera…'}</p>}
      <div className="parcel-stream-view">
        <video ref={video} muted playsInline aria-label="Live parcel camera preview"/>
        {streaming&&live.state==='Running'&&<ParcelPreviewOverlay preview={preview}/>}
      </div>
      {!working&&<>
        <p className="parcel-live-capture-note">{streaming
          ?'Starting analysis checks the camera on this computer and automatically saves selected photos for approved staff. No video or audio is recorded.'
          :'Starting analysis saves sampled photos with this shipment for approved staff. No video or audio is recorded.'}</p>
        <details className="parcel-live-disclosure"><summary>How live analysis works</summary><p>{streaming
          ?'A clear parcel with at least 80% condition confidence is eligible to save. Up to 12 photos can be saved over 2 minutes. AI results are experimental and need human review.'
          :'Up to 12 JPEG photos are sampled over 2 minutes, with a 960-pixel long edge and a 1 MiB size limit per photo. Samples do not automatically become training data. The AI is experimental and needs human review.'}</p></details>
      </>}
      <div className="evidence-actions">
        {working?<button type="button" className="primary navy" onClick={()=>stop()}>Stop live analysis</button>:<>
          <button type="button" aria-label="Start live analysis" className="primary navy" disabled={acquisitionDisabled||!ready||busy||!!pending||!!saved?.busy||storageFailure} onClick={()=>void start()}>Start live analysis</button>
          <button type="button" onClick={()=>stop()}>Close live camera</button>
        </>}
      </div>
    </div>}
    {live.state!=='Idle'&&<div className="parcel-live-status">
      <p role="status">{live.state==='Starting'?'Starting live analysis…':live.state==='Running'?'Analysing parcel…':localReason(live.reason)||'Live analysis stopped.'}</p>
      <details className="parcel-live-disclosure">
        <summary>Session details</summary>
        <p>{live.completed} samples completed out of {live.attempted} attempts. {live.dropped} sampling slots skipped.</p>
        {live.sessionId&&<p>Session <code>{live.sessionId}</code></p>}
        {live.lastResult&&<p>Sample {live.lastResult.sequence} <code>{live.lastResult.frameId}</code>. Result age: {live.resultAgeMs===null?'not available':((live.resultAgeMs/1000).toFixed(1)+' seconds')}.</p>}
      </details>
    </div>}
    {pending&&<div className="parcel-live-recovery">
      <p role="status">Check or stop the saved session before starting again.</p>
      <div className="evidence-actions"><button type="button" disabled={busy} onClick={()=>void recover()}>Check saved session</button><button type="button" disabled={busy} onClick={()=>void recover(true)}>Stop saved session</button></div>
      <details className="parcel-live-disclosure"><summary>Recovery details</summary>
        <p>Checking uses the original request and does not start a new analysis.</p>
        <dl className="parcel-evidence-details"><div><dt>Original shipment / stage</dt><dd>{pending.shipmentId} / {pending.stage}</dd></div><div><dt>Operation</dt><dd>{pending.operationId}</dd></div><div><dt>Session / blocker</dt><dd>{pending.sessionId??pending.blockedSessionId??'Not yet confirmed'}</dd></div>{pending.frameId&&<div><dt>Frame</dt><dd>{pending.frameId}</dd></div>}</dl>
      </details>
    </div>}
    {blocked&&<p role="status">{parcelLiveReasonMessage(blocked.reasonCode)}</p>}
    {saved?.session&&saved.session.shipmentId!==shipment.id&&<details className="parcel-live-disclosure"><summary>Blocking session details</summary><p>Shipment <span>{saved.session.shipmentId}</span> / {saved.session.stage} / {saved.session.state}.</p></details>}
    {error&&<p className="error" role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
    <div className="parcel-live-results" ref={resultPanel} tabIndex={-1} role="region" aria-label="Parcel results">
      {featured&&renderFrame(featured)}
      {earlier.length>0&&<details className="parcel-live-disclosure"><summary>Other saved samples ({earlier.length})</summary>{earlier.map(renderFrame)}</details>}
      {selected&&!featured&&<p>Saved photos will appear here if the session captured any.</p>}
    </div>
    {historyError&&<p role="alert" className="error">{historyError}</p>}
    <details className="parcel-live-history parcel-live-disclosure">
      <summary>Saved sessions{sessions.some(canClose)?' (action available)':''}</summary>
      {loading&&<p role="status">Loading saved sessions…</p>}{historyNotice&&<p role="status">{historyNotice}</p>}
      {(sessionBounds.mayHaveOlder||sessionBounds.mayHaveNewer||sessionPage.direction!=='latest'||historyError)&&<nav className="evidence-actions" aria-label="Live session history pages"><button type="button" disabled={loading||!sessionBounds.mayHaveOlder} onClick={()=>pageSessions('older')}>Older sessions</button><button type="button" disabled={loading||!sessionBounds.mayHaveNewer} onClick={()=>pageSessions('newer')}>Newer sessions</button><button type="button" disabled={loading||sessionPage.direction==='latest'&&!historyError} onClick={()=>pageSessions('latest')}>Latest sessions</button></nav>}
      {sessions.map(record=><article className="parcel-live-record" key={record.sessionId}>
        <div className="parcel-live-row">
          <div><h5>{recorded(record.createdAt)}</h5><p>{record.state} · {record.completedCount} {record.completedCount===1?'sample':'samples'}</p></div>
          <div className="evidence-actions">
            <button type="button" onClick={()=>{if(viewedSession!==record.sessionId)setFrames([]);setSelected(record.sessionId);resultPanel.current?.focus();}}>View saved session</button>
            {canClose(record)&&<button type="button" disabled={busy} onClick={()=>void closeInterrupted(record)}>Close interrupted request</button>}
          </div>
        </div>
        <details className="parcel-live-disclosure">
          <summary>Session information</summary>
          {record.model?.evaluationKind==='local-experimental'&&<p>Experimental AI · No operational acceptance.</p>}
          {record.reasonCode&&<p>{parcelLiveReasonMessage(record.reasonCode)}</p>}
          <dl className="parcel-evidence-details"><div><dt>Session</dt><dd>{record.sessionId}</dd></div><div><dt>Shipment / stage</dt><dd>{record.shipmentId} / {record.stage}</dd></div><div><dt>Reserved / completed</dt><dd>{record.reservedCount} / {record.completedCount}</dd></div></dl>
        </details>
      </article>)}
    </details>
  </section>;
}

function LiveFrame({record,current,canReview,stillCurrent,reviewFrame,onReviewed}:{record:ParcelLiveFramePublic;current:boolean;canReview:boolean;stillCurrent:()=>boolean;reviewFrame:(frame:ParcelLiveFramePublic,input:Omit<ParcelLiveReviewInput,'sessionId'|'frameId'|'version'>)=>Promise<ParcelLiveFramePublic>;onReviewed:()=>void}){
  const [url,setUrl]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notes,setNotes]=useState(''),[reviewed,setReviewed]=useState<ParcelLiveFramePublic|null>(null);
  const [selectedDecision,setSelectedDecision]=useState<ParcelLiveReviewDecision|''>('');
  const reviewId=useId();
  const active=useRef(true),objectUrl=useRef(''),pending=useRef(false);
  useEffect(()=>{active.current=true;return()=>{active.current=false;if(objectUrl.current)URL.revokeObjectURL(objectUrl.current);};},[]);
  const value=reviewed??record;
  const decision=value.state==='Abstained'?'Reviewed':selectedDecision;
  const notesValid=notes.trim().length>=3&&notes.length<=240;
  const valid=()=>active.current&&stillCurrent();
  async function view(){
    if(!valid()||pending.current||record.retention!=='Verified'||!record.image)return;
    pending.current=true;setBusy(true);setError('');
    try{
      const object=ref(retainedStorage(),`parcel-live/${record.ownerId}/${record.sessionId}/${record.frameId}`);
      const matchesContent=(metadata:Awaited<ReturnType<typeof getMetadata>>)=>metadata.generation===record.image!.generation&&metadata.size===record.bytes&&metadata.contentType==='image/jpeg';
      const before=await getMetadata(object);if(!valid())return;
      // Emulator restore can advance metadata without changing the stored JPEG.
      const restoredMetadata=demoEnvironment.mode==='local-emulator'&&/^[1-9][0-9]{0,19}$/.test(before.metageneration)&&BigInt(before.metageneration)>BigInt(record.image.metageneration);
      if(!matchesContent(before)||(!restoredMetadata&&before.metageneration!==record.image.metageneration))throw new Error();
      const buffer=await getBytes(object,record.bytes+1);
      if(!valid())return;if(buffer.byteLength!==record.bytes)throw new Error();
      const digest=await crypto.subtle.digest('SHA-256',buffer);if(!valid())return;
      const sha256=Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');if(sha256!==record.sha256)throw new Error();
      const after=await getMetadata(object);if(!valid())return;if(!matchesContent(after)||after.metageneration!==before.metageneration)throw new Error();
      const blob=new Blob([buffer],{type:'image/jpeg'});
      if(objectUrl.current)URL.revokeObjectURL(objectUrl.current);const next=URL.createObjectURL(blob);if(!valid()){URL.revokeObjectURL(next);return;}objectUrl.current=next;setUrl(next);
    }catch{if(valid())setError('The retained frame could not be opened. Check connection and shared staff access.');}
    finally{pending.current=false;if(active.current)setBusy(false);}
  }
  async function review(){
    if(!canReview||!valid()||pending.current||!decision||!notesValid||value.retention!=='Verified')return;
    pending.current=true;setBusy(true);setError('');
    try{const result=await reviewFrame(value,{decision,notes});if(valid()){setReviewed(result);onReviewed();}}
    catch{if(valid())setError('Review was not confirmed. Check the saved frame version before trying again.');}
    finally{pending.current=false;if(active.current)setBusy(false);}
  }
  return <article className="parcel-analysis-outcome parcel-live-frame" aria-label="Recorded live frame">
    <div className="parcel-live-row">
      <div className="parcel-live-result-title">
        <h5>{value.label!==null?'Predicted: '+value.label:value.state==='Abstained'?'No clear prediction':value.state}</h5>
        <b className="parcel-live-freshness">{current?'Current':'Historical'}</b>
      </div>
      {value.retention==='Verified'&&<button type="button" disabled={busy} aria-expanded={!!url} onClick={()=>{if(url){if(objectUrl.current)URL.revokeObjectURL(objectUrl.current);objectUrl.current='';setUrl('');}else void view();}}>{url?'Close retained frame':'View retained frame'}</button>}
    </div>
    {value.model.evaluationKind==='local-experimental'&&<p className="parcel-review-required">Experimental AI · No operational acceptance</p>}
    {value.reasonCode&&<p>{parcelLiveReasonMessage(value.reasonCode)}</p>}
    {value.retention!=='Verified'&&<p>{value.retention==='Unknown'?'This photo may have been saved, but could not be verified.':'No verified photo is available.'}</p>}
    {url&&<div className="parcel-live-image"><img src={url} alt="Retained sampled parcel frame"/></div>}
    {value.humanReviewRequired&&<p className="parcel-review-required">Human review required</p>}
    {value.reviewStatus!=='Pending'&&value.reviewStatus!=='NotApplicable'&&<p>Review: {value.reviewStatus}</p>}
    {canReview&&value.retention==='Verified'&&value.reviewStatus==='Pending'&&<details className="parcel-live-disclosure parcel-live-review">
      <summary>Review sample</summary>
      <form onSubmit={event=>{event.preventDefault();void review();}}>
        <p>{value.state==='Abstained'
          ?'The AI did not make a prediction. Record what you see in the saved photo.'
          :'Compare the AI prediction with the saved photo and record your decision.'}</p>
        <div className="parcel-live-review-fields">
          {value.state!=='Abstained'&&<label>
            Review decision
            <select required value={decision} onChange={event=>setSelectedDecision(event.target.value as ParcelLiveReviewDecision)}>
              <option value="" disabled>Choose a decision</option>
              <option value="Accepted">Accept prediction</option>
              <option value="Rejected">Reject prediction</option>
            </select>
          </label>}
          <div className="parcel-live-review-notes">
            <label htmlFor={reviewId}>Review notes</label>
            <textarea id={reviewId} aria-describedby={`${reviewId}-hint`} minLength={3} maxLength={240}
              required rows={3} placeholder="Describe what you see in the photo."
              value={notes} onChange={event=>setNotes(event.target.value)}/>
            <small id={`${reviewId}-hint`}>Required, 3 to 240 characters</small>
          </div>
        </div>
        <div className="evidence-actions">
          <button type="submit" className="primary" disabled={busy||!decision||!notesValid}>Save review</button>
        </div>
      </form>
    </details>}
    <details className="parcel-live-disclosure">
      <summary>Technical details</summary>
      <div className="parcel-detail-groups">
        <section className="parcel-detail-group">
          <h6>Capture</h6>
          <dl>
            <div><dt>Shipment stage</dt><dd>{value.stage}</dd></div>
            <div><dt>Sample</dt><dd>{value.sequence}</dd></div>
            <div><dt>Captured (device time)</dt><dd>{parcelDetailTime(Date.parse(value.capturedAtClient))}</dd></div>
            <div><dt>Analysis completed</dt><dd>{parcelDetailTime(value.completedAt)}</dd></div>
            <div><dt>Saved photo</dt><dd>{value.retention==='Verified'?'Verified':'No verified photo'}</dd></div>
          </dl>
        </section>
        <section className="parcel-detail-group">
          <h6>Analysis</h6>
          <dl>
            <div><dt>Model</dt><dd>{value.model.model}</dd></div>
            {value.probabilities&&<>
              <div><dt>Normal score</dt><dd>{(value.probabilities[0]*100).toFixed(1)}%</dd></div>
              <div><dt>Damaged score</dt><dd>{(value.probabilities[1]*100).toFixed(1)}%</dd></div>
            </>}
          </dl>
          {value.probabilities&&<p>Model scores are uncalibrated.</p>}
        </section>
        {value.reviewNotes&&<section className="parcel-detail-group"><h6>Review notes</h6><p>{value.reviewNotes}</p></section>}
      </div>
    </details>
    {error&&<p role="alert" className="error">{error}</p>}
  </article>;
}
