import {useCallback,useEffect,useRef,useState} from 'react';
import {auth} from '../../../lib/firebaseRuntime';
import {workspaceCommand} from '../../../lib/workspace';
import {completionExact,completionIdentifier} from '../../../lib/completionWorkflow';
import {validateOrderShippingAddress} from '../../../lib/customerOrders';

export type CatalogueProduct={id:string;name:string;sku?:string};
type Catalogue={rows:CatalogueProduct[];nextCursor:string|null};
type Preference={address:string;version:number};
const emptyCatalogue:Catalogue={rows:[],nextCursor:null};
const catalogueTimeoutMs=12000;
const timedOutMessage='Product search timed out. Try again.';

function readCatalogue(raw:unknown):Catalogue {
  const {rows,nextCursor}=completionExact(raw,['rows','nextCursor']);
  if(!Array.isArray(rows)||rows.length>100||nextCursor!==null&&(typeof nextCursor!=='string'||!/^[A-Za-z0-9_-]{1,2048}$/.test(nextCursor)))throw Error('Inventory products are unavailable.');
  const products=rows.map((rawRow:unknown)=>{
    const {id,name,sku}=completionExact(rawRow,['id','name'],['sku']);
    const recordId=completionIdentifier(id);
    if(typeof name!=='string'||!name.trim()||name.length>160||/[\u0000-\u001f\u007f]/.test(name)||
       sku!==undefined&&(typeof sku!=='string'||!sku.trim()||sku.length>120||/[\u0000-\u001f\u007f]/.test(sku)))throw Error('Inventory products are unavailable.');
    return {id:recordId,name,...(sku===undefined?{}:{sku})};
  });
  if(new Set(products.map(product=>product.id)).size!==products.length)throw Error('Inventory products are unavailable.');
  return {rows:products,nextCursor};
}
function readPreference(raw:unknown):Preference {
  const {address,version}=completionExact(raw,['address','version']);
  if(typeof address!=='string'||validateOrderShippingAddress(address)!==address||typeof version!=='number'||!Number.isSafeInteger(version)||version<0||version===0&&address!=='')throw Error('Saved address is unavailable.');
  return {address,version};
}

export function useOrderCatalogue(uid:string,enabled:boolean){
  const [page,setPage]=useState<Catalogue>(emptyCatalogue),[loading,setLoading]=useState(false),[error,setError]=useState(''),[search,setSearch]=useState<string|null>(null);
  const generation=useRef(0);
  const reset=useCallback(()=>{
    generation.current++;
    setPage(emptyCatalogue);
    setSearch(null);
    setError('');
    setLoading(false);
  },[]);
  const load=useCallback(async(term:string,cursor:string|null=null)=>{
    if(!enabled)return;
    const epoch=++generation.current;
    const current=()=>epoch===generation.current&&auth?.currentUser?.uid===uid;
    setError('');setLoading(true);
    if(!cursor){setPage(emptyCatalogue);setSearch(term);}
    let timer:ReturnType<typeof setTimeout>|undefined;
    const timeout=new Error(timedOutMessage);
    try{
      if(auth?.currentUser?.uid!==uid)throw Error('The customer session changed.');
      const input={...(term?{search:term}:{}),...(cursor?{cursor}:{})};
      const reply=await Promise.race([
        workspaceCommand('getCustomerOrderCatalogue',input),
        new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(timeout),catalogueTimeoutMs);}),
      ]);
      if(!current())return;
      const data=readCatalogue(reply);
      setPage(previous=>{
        if(!cursor)return data;
        const seen=new Set(previous.rows.map(row=>row.id));
        return {rows:[...previous.rows,...data.rows.filter(row=>!seen.has(row.id))],nextCursor:data.nextCursor};
      });
    }catch(cause){
      if(epoch===generation.current){
        const message=auth?.currentUser?.uid!==uid?'Your session changed. Sign in again to search products.':
          cause===timeout?timedOutMessage:'Inventory products could not be loaded. Try again.';
        setError(message);
      }
    }finally{
      clearTimeout(timer);
      if(epoch===generation.current)setLoading(false);
    }
  },[enabled,uid]);
  useEffect(()=>()=>{generation.current++;},[enabled,uid]);
  return {page,loading,error,search,load,reset};
}

export function useOrderPreference(uid:string,enabled:boolean,onInitialAddress:(address:string)=>void){
  const [saved,setSaved]=useState<Preference|null>(null),[working,setWorking]=useState(enabled),[message,setMessage]=useState(''),[error,setError]=useState('');
  const generation=useRef(0);
  const writeLock=useRef(false);
  const load=useCallback(async(prefill=false)=>{
    if(!enabled||auth?.currentUser?.uid!==uid||writeLock.current)return;
    const epoch=++generation.current;
    const current=()=>epoch===generation.current&&auth?.currentUser?.uid===uid;
    setWorking(true);setMessage('');setError('');
    try{
      const data=readPreference(await workspaceCommand('getCustomerOrderPreferences',{}));
      if(!current())return;
      setSaved(data);
      if(prefill)onInitialAddress(data.address);
    }catch{
      if(current()){setSaved(null);setError('Saved address could not be loaded.');}
    }finally{
      if(current())setWorking(false);
    }
  },[enabled,onInitialAddress,uid]);
  useEffect(()=>{
    let active=true;
    if(enabled)queueMicrotask(()=>{if(active)void load(true);});
    return ()=>{active=false;generation.current++;};
  },[enabled,load]);
  async function save(value:string){
    if(!enabled||!saved||working||writeLock.current||auth?.currentUser?.uid!==uid)return;
    const address=validateOrderShippingAddress(value);
    const epoch=++generation.current;
    const current=()=>epoch===generation.current&&auth?.currentUser?.uid===uid;
    writeLock.current=true;
    setWorking(true);setMessage('');setError('');
    try{
      const data=readPreference(await workspaceCommand('setCustomerOrderPreferences',{address,expectedVersion:saved.version}));
      if(!current())return;
      if(data.address!==address)throw Error('The saved address was not confirmed.');
      setSaved(data);
      setMessage(address?'Default delivery address saved.':'Default delivery address cleared.');
    }catch{
      if(current())setError('The saved address could not be confirmed. Reload it or try the same address again.');
    }finally{
      writeLock.current=false;
      if(current())setWorking(false);
    }
  }
  return {saved,working,message,error,load,save};
}
