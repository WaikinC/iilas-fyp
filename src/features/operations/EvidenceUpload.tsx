import {useContext,useCallback, useEffect, useLayoutEffect, useRef, useState} from 'react';
import {ref, uploadBytes, getBlob} from 'firebase/storage';
import {auth,demoEnvironment} from '../../../lib/firebase';
import {storage as configuredStorage,sparkTransport} from '../../../lib/firebaseRuntime';
import {createEvidenceTransport} from '../../../lib/evidenceTransport';
import {sparkRecoveryKey} from '../../../lib/sparkRuntime';
import {getActiveWorkspace, workspaceCommand} from '../../../lib/workspace';
import type {DataRecord} from './Operations';
import type {Membership} from '../workspace/WorkspaceGate';
import {canUploadEvidence, evidenceTypesForStage, validateEvidenceCapture} from '../../../lib/parcelEvidence';
import type {EvidenceStage} from '../../../lib/parcelEvidence';
import ParcelCamera from './ParcelCamera';
import ParcelAnalysis from './ParcelAnalysis';
import ParcelLiveCamera from './ParcelLiveCamera';
import ParcelImagePreview from '../../components/ParcelImagePreview';
import {loadParcelImage,maxParcelImageBytes,parcelImageDescriptor,type ParcelImageDescriptor} from '../../../lib/parcelImagePreview';
import {captureDeclaration, evidenceComposerKey, evidenceProvenance, validateEvidenceFile} from './parcelCapture';
import './parcelCapture.css';
import type {EvidenceActivity} from './delivery/deliveryActivity';
type ActivityReporter=(contextKey:string,activity:EvidenceActivity|null)=>void;
type ComposerActivity={busy:boolean;hasSelection:boolean;hasPending:boolean};
function evidenceStorage(){if(!configuredStorage)throw Error('The configured evidence service is unavailable.');return configuredStorage;}
function evidenceClient(maxBytes?:number){return createEvidenceTransport({profile:demoEnvironment,auth,command:workspaceCommand,transport:sparkTransport,storage:window.sessionStorage,legacy:{upload:(path,file,metadata)=>uploadBytes(ref(evidenceStorage(),path),file,{contentType:file.type,customMetadata:metadata}),download:path=>getBlob(ref(evidenceStorage(),path),maxBytes)}});}
type EvidenceUploadProps = {
  shipment: DataRecord;
  member: Membership;
  stage: EvidenceStage;
  evidence: DataRecord[];
  showParcelAi: boolean;
  onActivityChange?: ActivityReporter;
  onProofReady?: (proofId:string)=>void;
};
export default function EvidenceUpload(props:EvidenceUploadProps){
  return <EvidenceContext key={evidenceComposerKey(props.member,props.shipment,props.stage)} {...props}/>;
}
import {VerificationNavigation} from './reporting/VerificationNavigation';
type MediaMode='idle'|'manual-camera'|'selection'|'upload'|'live';
function EvidenceContext({shipment,member,stage,evidence,showParcelAi,onActivityChange,onProofReady}:EvidenceUploadProps){
  const [error,setError]=useState(''),[mediaMode,setMediaMode]=useState<MediaMode>('idle'),[type,setType]=useState<string>(stage==='Delivery'?'Proof of Delivery':evidenceTypesForStage(stage)[0]);
  const verification=useContext(VerificationNavigation);
  const contextKey=evidenceComposerKey(member,shipment,stage);
  const [work,setWork]=useState<ComposerActivity>({busy:false,hasSelection:false,hasPending:false});
  const reportWork=useCallback((next:ComposerActivity)=>setWork(old=>old.busy===next.busy&&old.hasSelection===next.hasSelection&&old.hasPending===next.hasPending?old:next),[]);
  useLayoutEffect(()=>{onActivityChange?.(contextKey,{contextKey,shipmentId:shipment.id,stage,mode:mediaMode,...work});},[contextKey,shipment.id,stage,mediaMode,work,onActivityChange]);
  useLayoutEffect(()=>()=>onActivityChange?.(contextKey,null),[contextKey,onActivityChange]);
  const allowed=member.active&&member.status==='Approved'&&canUploadEvidence({role:member.role,shipmentStatus:String(shipment.status??''),stage,actorUid:member.uid,assignedDriverUid:String(shipment.driverUid??'')});
  const parcelAiEnabled=showParcelAi&&(demoEnvironment.mode==='local-emulator'||Boolean(sparkTransport));
  const liveAiEnabled=showParcelAi&&demoEnvironment.mode==='local-emulator';
  async function open(e:DataRecord){try{const blob=await evidenceClient().download({id:e.id,path:String(e.path)});const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=String(e.name);a.click();URL.revokeObjectURL(url);}catch(e){setError(String(e));}}
  return <div>{allowed ? <EvidenceComposer shipment={shipment} member={member} stage={stage} evidence={evidence}
    type={type} onTypeChange={setType} mediaMode={mediaMode} onMediaChange={setMediaMode} parcelAiEnabled={parcelAiEnabled}
    onProofReady={onProofReady} onActivityStateChange={onActivityChange?reportWork:undefined}/> : <p>Your current role or shipment status allows viewing evidence only.</p>}
    {liveAiEnabled&&allowed&&type!=='Parcel Image'&&<p>Choose Parcel Image to open live camera analysis. Recorded live sessions remain available below.</p>}
    {showParcelAi&&parcelAiEnabled&&!liveAiEnabled&&<p>Upload a parcel photo to analyse it here. Live camera analysis is available in the local demo.</p>}
    {liveAiEnabled&&<ParcelLiveCamera member={member} shipment={shipment} stage={stage} active={mediaMode==='live'} acquisitionDisabled={type!=='Parcel Image'||!['idle','live'].includes(mediaMode)} onOpen={()=>{if(allowed&&type==='Parcel Image'&&mediaMode==='idle')setMediaMode('live');}} onClose={()=>setMediaMode(mode=>mode==='live'?'idle':mode)}/>}
    {error&&<p role="alert" className="error">{error}</p>}
    <div className="evidence-list">{evidence.map(e=>{
      const provenance=evidenceProvenance(e);
      return <article key={e.id}><button type="button" className="parcel-evidence-file" onClick={()=>open(e)}>{String(e.name)} · {String(e.type)}</button>
        <details className="parcel-evidence-metadata"><summary>File details</summary>
        <dl className="parcel-evidence-details"><div><dt>Stage</dt><dd>{provenance.stage}</dd></div><div><dt>Source</dt><dd>{provenance.source}</dd></div>
          <div><dt>Registered</dt><dd>{registeredTime(e.createdAt)}</dd></div>
          {provenance.capturedAtClient&&<div><dt>Client capture time</dt><dd>{new Date(provenance.capturedAtClient).toLocaleString()} (unverified device clock)</dd></div>}
        </dl><code>SHA-256: {String(e.sha256)}</code><small>{String(e.bytes)} bytes</small></details>
        {stage==='Delivery'&&e.type==='Proof of Delivery'&&verification&&<button className="integrity-secondary" type="button" disabled={mediaMode!=='idle'||work.busy||work.hasPending||work.hasSelection} onClick={()=>verification.open({kind:'delivery',record:e})}>Open verification</button>}
        {e.type==='Parcel Image'?<div className={parcelAiEnabled?'parcel-photo-result-layout':undefined}>
          <RegisteredParcelPhoto member={member} shipment={shipment} stage={stage} evidence={e}/>
          {parcelAiEnabled&&<ParcelAnalysis member={member} shipment={shipment} evidence={e}/>}
        </div>:null}</article>;
    })}</div>
  </div>;
}

function RegisteredParcelPhoto({member,shipment,stage,evidence}:{member:Membership;shipment:DataRecord;stage:EvidenceStage;evidence:DataRecord}){
 const image=parcelImageDescriptor(evidence,{scopeId:member.workspaceId,shipmentId:shipment.id,stage});
 if(!image||shipment.ownerId!==member.workspaceId||!member.active||member.status!=='Approved')return <p className="parcel-saved-photo">The registered parcel photo is unavailable.</p>;
 const view=evidenceComposerKey(member,shipment,stage),key=JSON.stringify([view,image]);
 return <AuthorisedParcelPhoto key={key} member={member} shipment={shipment} stage={stage} image={image} view={view}/>;
}
function AuthorisedParcelPhoto({member,shipment,stage,image,view}:{member:Membership;shipment:DataRecord;stage:EvidenceStage;image:ParcelImageDescriptor;view:string}){
 const {id,path,contentType,bytes,sha256,fileName,version}=image;
 const shipmentId=shipment.id,shipmentStatus=shipment.status,shipmentVersion=shipment.version,driverUid=shipment.driverUid;
 const isCurrent=useCallback(()=>{
  const current=getActiveWorkspace();
  return auth?.currentUser?.uid===member.uid&&!!current&&current.active&&current.status==='Approved'&&evidenceComposerKey(current,{id:shipmentId,status:shipmentStatus,version:shipmentVersion,driverUid},stage)===view;
 },[member.uid,shipmentId,shipmentStatus,shipmentVersion,driverUid,stage,view]);
 const load=useCallback((signal:AbortSignal)=>loadParcelImage({id,path,contentType,bytes,sha256,fileName,version},{download:record=>evidenceClient(maxParcelImageBytes).download(record),isCurrent,signal}),[id,path,contentType,bytes,sha256,fileName,version,isCurrent]);
 return <ParcelImagePreview fileName={fileName} load={load} isCurrent={isCurrent}/>;
}

function registeredTime(value:unknown){
  return value&&typeof value==='object'&&'seconds' in value?new Date(Number(value.seconds)*1000).toLocaleString():'Time not recorded';
}

type Selection = {file: File; url: string; ready: boolean; captureSource:'file'|'camera'; capturedAtClient:string|null; savedPhoto?:ParcelImageDescriptor};
type ProofReceipt = {id?:unknown;sha256?:unknown;state?:string};
type PendingEvidence = {name:string;sha256:string;bytes:number;contentType:string;declaration:{stage:string;type:string;captureSource:string;capturedAtClient:string|null}};

function EvidenceComposer({shipment,member,stage,evidence,type,onTypeChange,mediaMode,onMediaChange,parcelAiEnabled,onProofReady,onActivityStateChange}: {
  shipment: DataRecord;member:Membership;stage:EvidenceStage;evidence:DataRecord[];type:string;onTypeChange:(type:string)=>void;
  mediaMode:MediaMode;onMediaChange:(mode:MediaMode)=>void;parcelAiEnabled:boolean;
  onProofReady?: (proofId:string)=>void;
  onActivityStateChange?:(state:ComposerActivity)=>void;
}) {
  const types=evidenceTypesForStage(stage);
  const [selection,setSelection]=useState<Selection|null>(null);
  const [error,setError]=useState(''),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
  const [loadingSavedPhoto,setLoadingSavedPhoto]=useState(false);
  const camera=mediaMode==='manual-camera',liveActive=mediaMode==='live';
  const previewUrl=useRef(''),input=useRef<HTMLInputElement>(null),uploading=useRef(false),active=useRef(true);
  const savedPhotoRequest=useRef<AbortController|null>(null);
  const isSpark=demoEnvironment.mode==='spark-msi'||demoEnvironment.mode==='spark-loopback-test';
  const current=()=>{const workspace=getActiveWorkspace();return Boolean(active.current&&auth?.currentUser?.uid===member.uid&&workspace&&evidenceComposerKey(workspace,shipment,stage)===evidenceComposerKey(member,shipment,stage));};
  const recoveryContext=()=>({member,shipment:{id:shipment.id,version:Number(shipment.version)},declaration:{stage,type,captureSource:'file' as const,capturedAtClient:null},isCurrent:current});
  const proofPhotos=onProofReady&&stage==='Delivery'&&shipment.ownerId===member.workspaceId
    ? evidence.flatMap(record=>{
      const photo=parcelImageDescriptor(record,{scopeId:member.workspaceId,shipmentId:shipment.id,stage});
      return photo?[photo]:[];
    })
    : [];
  function readPending(){if(!isSpark)return false;try{return Boolean(evidenceClient().pending(recoveryContext()));}catch{return true;}}
  const [hasPending,setHasPending]=useState(()=>{if(demoEnvironment.mode!=='spark-msi'&&demoEnvironment.mode!=='spark-loopback-test')return false;try{return Boolean(window.sessionStorage.getItem(sparkRecoveryKey(demoEnvironment,member.uid,`proof.${member.workspaceId}.${shipment.id}.${stage}`)));}catch{return true;}});
  useLayoutEffect(()=>{onActivityStateChange?.({busy,hasSelection:selection!==null,hasPending});},[busy,selection,hasPending,onActivityStateChange]);
  function refreshPending(){setHasPending(readPending());}
  function publishProof(result:ProofReceipt|undefined,expectedSha?:string){
    if(current()&&typeof result?.id==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(result.id)&&
      (expectedSha===undefined||result.sha256===expectedSha))onProofReady?.(result.id);
  }
  async function recover(){
    if(uploading.current)return;
    uploading.current=true;
    setBusy(true);setError('');
    try{
      const client=evidenceClient(),context=recoveryContext();
      const pending=client.pending(context) as PendingEvidence|null;
      const result=await client.recover(context) as ProofReceipt;
      if(!active.current)return;
      clearSelection();
      onMediaChange('idle');
      if(result?.state==='Cancelled'){
        setMessage('The incomplete proof operation was cancelled. Choose evidence to start again.');
      }else{
        setMessage('The original proof registration was recovered.');
        if(pending?.declaration?.type==='Proof of Delivery')publishProof(result,pending.sha256);
      }
    }catch(cause){
      if(active.current)setError(cause instanceof Error?cause.message:'Unable to recover the original proof.');
    }finally{
      uploading.current=false;
      if(active.current){setBusy(false);refreshPending();}
    }
  }
  useEffect(()=>{
    active.current=true;
    return ()=>{
      active.current=false;
      savedPhotoRequest.current?.abort();
      if(previewUrl.current)URL.revokeObjectURL(previewUrl.current);
    };
  },[]);
  function clearSelection(){
    if(previewUrl.current)URL.revokeObjectURL(previewUrl.current);
    previewUrl.current='';
    setSelection(null);
    if(!uploading.current)onMediaChange('idle');
    if(input.current)input.current.value='';
  }
  function choose(file:File|null,source:'file'|'camera'='file',capturedAtClient?:string){
    if(!active.current||liveActive||uploading.current)return;
    clearSelection();setError('');setMessage('');
    if(!file)return;
    try{
      validateEvidenceFile(file,type);
      const url=file.type.startsWith('image/')?URL.createObjectURL(file):'';
      previewUrl.current=url;
      setSelection({file,url,ready:!url,...captureDeclaration(source,capturedAtClient)});
      onMediaChange('selection');
    }catch(cause){setError(cause instanceof Error?cause.message:'Unable to use this file.');}
  }
  async function chooseSavedPhoto(id:string){
    if(!current()||uploading.current||camera||liveActive)return;
    if(!id){clearSelection();return;}
    const photo=proofPhotos.find(item=>item.id===id);
    if(!photo)return;
    const controller=new AbortController();
    savedPhotoRequest.current=controller;
    uploading.current=true;
    setBusy(true);setLoadingSavedPhoto(true);setError('');setMessage('');
    try{
      const client=evidenceClient(maxParcelImageBytes);
      const pending=client.pending(recoveryContext()) as PendingEvidence|null;
      if(pending&&(
        pending.declaration?.stage!=='Delivery'||pending.declaration.type!=='Proof of Delivery'||
        pending.declaration.captureSource!=='file'||pending.declaration.capturedAtClient!==null||
        pending.sha256!==photo.sha256||pending.bytes!==photo.bytes||
        pending.contentType!==photo.contentType||pending.name!==photo.fileName
      ))throw new Error('Recover the saved evidence operation before using a different photo.');
      const blob=await loadParcelImage(photo,{download:record=>client.download(record),isCurrent:current,signal:controller.signal});
      const file=new File([blob],photo.fileName,{type:photo.contentType});
      validateEvidenceFile(file,'Proof of Delivery');
      clearSelection();
      const url=URL.createObjectURL(file);
      previewUrl.current=url;
      onTypeChange('Proof of Delivery');
      setSelection({file,url,ready:false,...captureDeclaration('file'),savedPhoto:photo});
      onMediaChange('selection');
    }catch(cause){
      if(current())setError(cause instanceof Error?cause.message:'Unable to use the saved parcel photo.');
    }finally{
      savedPhotoRequest.current=null;
      uploading.current=false;
      if(active.current){setBusy(false);setLoadingSavedPhoto(false);}
    }
  }
  async function upload(){
    if(!active.current||!selection?.ready||uploading.current||liveActive||camera)return;
    const file=selection.file;
    uploading.current=true;setBusy(true);onMediaChange('upload');setError('');setMessage('');let uploaded=false;
    try{
    const stillCurrent=()=>{
      const current=getActiveWorkspace();
      return active.current&&auth?.currentUser?.uid===member.uid&&current&&evidenceComposerKey(current,shipment,stage)===evidenceComposerKey(member,shipment,stage);
    };
    if(!stillCurrent())throw new Error('Your account access changed. Select the evidence again.');
    validateEvidenceFile(file,type);
    const declaration=validateEvidenceCapture({stage,type,captureSource:selection.captureSource,capturedAtClient:selection.capturedAtClient});
    const result=await evidenceClient().uploadAndRegister({member,shipment:{id:shipment.id,version:Number(shipment.version)},declaration,file,isCurrent:()=>Boolean(stillCurrent())}) as ProofReceipt;
    if(!active.current)return;
    clearSelection();uploaded=true;
    if(type==='Proof of Delivery'){
      setMessage('Delivery proof saved. You can record the delivery in Progress.');
      publishProof(result,selection.savedPhoto?.sha256);
    }else{
      setMessage('Parcel photo saved. Choose Request analysis beside the photo to check its condition.');
    }
    }catch(cause){if(active.current)setError(cause instanceof Error?cause.message:'Unable to upload evidence.');}
    finally{uploading.current=false;if(active.current){setBusy(false);onMediaChange(uploaded?'idle':'selection');refreshPending();}}
  }
  return <div className="parcel-evidence">
    <p className="parcel-stage-label"><b>Evidence stage: {stage}</b>{stage==='Pre-dispatch'?' · Prepared shipment before dispatch':' · Dispatched shipment'}</p>
    {isSpark&&hasPending&&<p>A proof operation is saved for this shipment. <button type="button" disabled={busy} onClick={recover}>Recover saved proof</button> Recovery checks the original outcome and can cancel an expired or stale incomplete upload before you choose another file.</p>}
    <div className="operations-form">
      <label>Evidence type<select aria-label="Evidence type" value={type} disabled={busy||liveActive||types.length===1} onChange={event=>{clearSelection();setError('');setMessage('');onTypeChange(event.target.value);}}>{types.map(value=><option key={value}>{value}</option>)}</select></label>
      <label>Evidence file<input ref={input} aria-label="Evidence file" type="file" disabled={busy||camera||liveActive} accept={type==='Parcel Image'?'image/jpeg,image/png,image/webp':'image/jpeg,image/png,image/webp,application/pdf'} onChange={event=>choose(event.target.files?.[0]||null)}/></label>
    </div>
    {proofPhotos.length>0&&<div className="operations-form">
      <label>Use a saved parcel photo
        <select aria-label="Use a saved parcel photo" value={selection?.savedPhoto?.id??''}
          disabled={busy||camera||liveActive} onChange={event=>void chooseSavedPhoto(event.target.value)}>
          <option value="">Choose a saved photo for delivery proof</option>
          {proofPhotos.map(photo=><option key={photo.id} value={photo.id}>{photo.fileName}</option>)}
        </select>
      </label>
    </div>}
    {loadingSavedPhoto&&<p role="status">Loading saved parcel photo…</p>}
    {type==='Parcel Image' && <p className="parcel-analysis-notice">{parcelAiEnabled?'Upload the photo first, then choose Request analysis beside the saved image for experimental parcel AI.':'Take a still photo or choose an image to record the parcel’s visible condition.'} A photo only shows the visible faces of the parcel.</p>}
    {camera ? <ParcelCamera onClose={()=>onMediaChange('idle')} onCapture={(file,capturedAtClient)=>{choose(file,'camera',capturedAtClient);}}/> :
      <div className="evidence-actions">{type==='Parcel Image'&&<button type="button" disabled={busy||liveActive} onClick={()=>{if(liveActive)return;clearSelection();setError('');setMessage('');onMediaChange('manual-camera');}}>Start camera</button>}</div>}
    {selection&&<div className="parcel-photo-review">
      <p><b>Review selected evidence</b> · {selection.file.name} · {(selection.file.size/1024).toFixed(0)} KB</p>
      {selection.url&&<img key={selection.url} src={selection.url} alt="Selected parcel evidence preview" onLoad={event=>{
        const image=event.currentTarget;
        if(image.naturalWidth*image.naturalHeight>24_000_000){clearSelection();setError('Choose an image with no more than 24 megapixels.');return;}
        setSelection(current=>current?.url===selection.url?{...current,ready:true}:current);
      }} onError={()=>{clearSelection();setError('This image could not be opened. Choose a valid JPG, PNG, or WebP.');}}/>}
      {selection.savedPhoto
        ? <p>Confirm this photo shows the handoff. The customer can see it after you record the delivery.</p>
        : <><p>Source: {selection.captureSource==='camera'?'Camera (declared)':'File selection (declared)'}.{selection.capturedAtClient&&<> Client capture time: {new Date(selection.capturedAtClient).toLocaleString()} (unverified device clock).</>}</p>
          <p>The file stays on this device until you select Upload evidence. Registration time is recorded by the server.</p></>}
      <div className="evidence-actions">
        <button type="button" className="primary navy" disabled={busy||!selection.ready||camera||liveActive} onClick={upload}>
          {busy?'Saving…':selection.savedPhoto?'Save as delivery proof':'Upload evidence'}
        </button>
        <button type="button" disabled={busy} onClick={()=>{clearSelection();setError('');}}>Discard selection</button>
      </div>
    </div>}
    {error&&<p role="alert" className="error">{error}</p>}
    {message&&<p role="status">{message}</p>}
  </div>;
}
