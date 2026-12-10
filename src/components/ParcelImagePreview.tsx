import {useCallback,useEffect,useRef,useState} from 'react';
import {useDialogFocus} from './useDialogFocus';
import {maxParcelImageBytes} from '../../lib/parcelImagePreview';
import './parcelImagePreview.css';

type Props={fileName:string;load:(signal:AbortSignal)=>Promise<Blob>;isCurrent:()=>boolean};
type Preview={state:'loading'|'unavailable'}|{state:'ready';url:string};

export default function ParcelImagePreview(props:Props){
 const host=useRef<HTMLElement>(null);
 const [visible,setVisible]=useState(()=>typeof IntersectionObserver==='undefined'),[expanded,setExpanded]=useState(false),[attempt,setAttempt]=useState(0);
 const close=useCallback(()=>setExpanded(false),[]);
 useEffect(()=>{
  if(!host.current||typeof IntersectionObserver==='undefined')return;
  const observer=new IntersectionObserver(entries=>setVisible(entries.some(entry=>entry.isIntersecting)),{rootMargin:'160px'});
  observer.observe(host.current);return()=>observer.disconnect();
 },[]);
 return <section ref={host} className="parcel-saved-photo" aria-label={`Parcel photo preview ${props.fileName}`}>
  {visible||expanded?<ImageRequest {...props} key={attempt} expanded={expanded} close={close} expand={()=>setExpanded(true)} retry={()=>setAttempt(value=>value+1)}/>:<div className="parcel-photo-placeholder"><p>Parcel photo preview</p></div>}
 </section>;
}
function ImageRequest({fileName,load,isCurrent,expanded,close,expand,retry}:Props&{expanded:boolean;close:()=>void;expand:()=>void;retry:()=>void}){
 const dialog=useRef<HTMLElement>(null),release=useRef(()=>{});
 const [preview,setPreview]=useState<Preview>({state:'loading'});
 useDialogFocus(dialog,close,expanded&&preview.state==='ready');
 useEffect(()=>{
  const controller=new AbortController(),{signal}=controller;
  let url:string|undefined,active=true;
  const revoke=()=>{if(url)URL.revokeObjectURL(url);url=undefined;};
  release.current=revoke;
  const check=()=>{signal.throwIfAborted();if(!active||!isCurrent())throw Error('Parcel photo access changed.');};
  let rejectAbort:(reason:Error)=>void=()=>{};
  const aborted=new Promise<never>((_,reject)=>{rejectAbort=reject;});
  // Cleanup can happen before the scheduled read has attached its race.
  void aborted.catch(()=>{});
  const onAbort=()=>rejectAbort(Error('Parcel photo preview closed.'));
  signal.addEventListener('abort',onAbort,{once:true});
  const timer=setTimeout(()=>{controller.abort();revoke();if(active){close();setPreview({state:'unavailable'});}},20_000);
  async function read(){
   try{
    check();const blob=await Promise.race([load(signal),aborted]);check();
    if(blob.size<1||blob.size>maxParcelImageBytes)throw Error('Invalid parcel photo.');
    url=URL.createObjectURL(blob);
    const image=new Image();image.src=url;
    await Promise.race([image.decode(),aborted]);check();
    if(image.naturalWidth<1||image.naturalHeight<1||image.naturalWidth*image.naturalHeight>24_000_000)throw Error('Parcel photo is too large.');
    setPreview({state:'ready',url});
   }catch{
    revoke();
    if(active&&!signal.aborted){close();setPreview({state:'unavailable'});}
   }finally{clearTimeout(timer);}
  }
  void Promise.resolve().then(()=>{if(!signal.aborted)return read();});
  return()=>{active=false;controller.abort();clearTimeout(timer);signal.removeEventListener('abort',onAbort);revoke();release.current=()=>{};};
 },[load,isCurrent,close]);
 const failed=()=>{release.current();close();setPreview({state:'unavailable'});};
 return <>
  {preview.state==='ready'?<figure>
   <button type="button" className="parcel-photo-open" aria-label={`Enlarge parcel photo ${fileName}`} onClick={expand}>
    {/* eslint-disable-next-line @next/next/no-img-element -- Private, verified blob URL in a Vite view. */}
    <img src={preview.url} alt={`Parcel photo: ${fileName}`} onError={failed}/>
   </button>
   <figcaption>Registered parcel photo · Select to enlarge</figcaption>
  </figure>:<div className="parcel-photo-placeholder">
   <p role="status">{preview.state==='loading'?'Loading parcel photo…':'The registered parcel photo is unavailable.'}</p>
   {preview.state==='unavailable'&&<button type="button" onClick={retry}>Retry parcel photo</button>}
  </div>}
  {expanded&&preview.state==='ready'&&<div className="modal-backdrop parcel-photo-backdrop"><section ref={dialog} tabIndex={-1} role="dialog" aria-modal="true" aria-label={`Enlarged parcel photo ${fileName}`} className="modal parcel-photo-dialog">
   <header><h3>Parcel photo</h3><button type="button" data-dialog-initial-focus onClick={close}>Close photo</button></header>
   {/* eslint-disable-next-line @next/next/no-img-element -- Reuses the verified preview URL without another download. */}
   <img src={preview.url} alt={`Enlarged parcel photo: ${fileName}`} onError={failed}/>
   <p>{fileName}</p>
  </section></div>}
 </>;
}

