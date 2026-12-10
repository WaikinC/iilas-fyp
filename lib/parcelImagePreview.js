export const maxParcelImageBytes=10*1024*1024;
const imageTypes=['image/jpeg','image/png','image/webp'];
const identifier=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(value);
const safeName=value=>typeof value==='string'&&value.trim().length>0&&value.length<=240&&!/[\u0000-\u001f\u007f]/.test(value);
const validFile=file=>file&&identifier(file.id)&&typeof file.path==='string'&&new RegExp('^evidence/[A-Za-z0-9_-]{1,128}/[A-Za-z0-9_-]{1,128}/'+file.id+'$').test(file.path)&&imageTypes.includes(file.contentType)&&Number.isSafeInteger(file.bytes)&&file.bytes>0&&file.bytes<=maxParcelImageBytes&&Number.isSafeInteger(file.version)&&file.version>=1&&safeName(file.fileName)&&typeof file.sha256==='string'&&/^[a-f0-9]{64}$/.test(file.sha256);
const unavailable=(code='image-metadata')=>{throw Object.assign(Error('The registered parcel photo is unavailable.'),{code});};

export function parcelImageDescriptor(record,{scopeId,shipmentId,stage}){
 if(!record||!identifier(scopeId)||!identifier(shipmentId)||!['Pre-dispatch','Delivery'].includes(stage)||record.ownerId!==scopeId||record.shipmentId!==shipmentId||record.stage!==stage||record.type!=='Parcel Image'||record.path!==`evidence/${scopeId}/${shipmentId}/${record.id}`)return null;
 const file={id:record.id,path:record.path,contentType:record.contentType,bytes:record.bytes,fileName:record.name,sha256:record.sha256,version:record.version};
 return validFile(file)?file:null;
}
function matchesMagic(bytes,type){
 if(type==='image/jpeg')return bytes[0]===255&&bytes[1]===216&&bytes[2]===255;
 if(type==='image/png')return [137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v);
 return type==='image/webp'&&bytes.length>=12&&String.fromCharCode(...bytes.slice(0,4))==='RIFF'&&String.fromCharCode(...bytes.slice(8,12))==='WEBP';
}
export async function loadParcelImage(descriptor,{download,isCurrent,signal}){
 const file={...descriptor};
 const check=()=>{signal.throwIfAborted();if(!isCurrent())unavailable('image-view-changed');};
 check();if(!validFile(file))unavailable();
 const blob=await download({id:file.id,path:file.path});check();
 if(!(blob instanceof Blob))unavailable('image-blob-object');
 if(blob.size!==file.bytes)unavailable('image-byte-count');
 const genericType=blob.type===''||blob.type==='application/octet-stream';
 if(!genericType&&blob.type!==file.contentType)unavailable('image-mime');
 const bytes=await blob.arrayBuffer();check();
 if(!matchesMagic(new Uint8Array(bytes,0,Math.min(12,bytes.byteLength)),file.contentType))unavailable('image-signature');
 const digest=await crypto.subtle.digest('SHA-256',bytes);check();
 const actual=Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');
 if(actual!==file.sha256)unavailable('image-digest');
 // Storage can return an untyped Blob. Its saved type is used only after the
 // exact byte count, image signature and recorded digest have all matched.
 return genericType?new Blob([blob],{type:file.contentType}):blob;
}

