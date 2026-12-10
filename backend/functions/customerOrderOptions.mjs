import {getFirestore,FieldPath} from 'firebase-admin/firestore';
import {createCipheriv,createDecipheriv,createHash,randomBytes} from 'node:crypto';
import {completionExact,completionIdentifier} from './completionWorkflow.js';
import {orderCanonical,validateOrderShippingAddress} from './customerOrders.js';

const PAGE_SIZE=20;
const SCAN_SIZE=80;
const cursorKey=randomBytes(32);
const fail=(message,code='failed-precondition')=>{throw Object.assign(Error(message),{code});};
const deny=()=>fail('This customer option is unavailable for your account.','permission-denied');
const invalidCursor=()=>fail('This inventory page expired. Search again for current products.','invalid-argument');

function sealCursor(lastId,binding){
 const nonce=randomBytes(12),cipher=createCipheriv('aes-256-gcm',cursorKey,nonce);
 cipher.setAAD(binding);
 const sealed=Buffer.concat([cipher.update(lastId,'utf8'),cipher.final()]);
 return Buffer.concat([nonce,cipher.getAuthTag(),sealed]).toString('base64url');
}
function openCursor(value,binding){
 if(typeof value!=='string'||value.length>2048||!/^[A-Za-z0-9_-]+$/.test(value))invalidCursor();
 try{
  const bytes=Buffer.from(value,'base64url');
  if(bytes.length<29||bytes.toString('base64url')!==value)invalidCursor();
  const cipher=createDecipheriv('aes-256-gcm',cursorKey,bytes.subarray(0,12));
  cipher.setAAD(binding);
  cipher.setAuthTag(bytes.subarray(12,28));
  const lastId=Buffer.concat([cipher.update(bytes.subarray(28)),cipher.final()]).toString('utf8');
  if(!lastId||lastId.includes('/')||Buffer.byteLength(lastId)>1500)invalidCursor();
  return lastId;
 }catch{invalidCursor();}
}

function catalogueProduct(snapshot,scope){
 const product=snapshot.data();
 if(product?.ownerId!==scope||product.status!=='Active'||product.archived)return null;
 const id=snapshot.id,name=typeof product.name==='string'?product.name.trim():'';
 if(!/^[A-Za-z0-9_-]{1,128}$/.test(id)||!name||name.length>120||/[\u0000-\u001f\u007f]/.test(name))return null;
 const row={id,name};
 if(typeof product.sku==='string'&&/^[A-Z0-9][A-Z0-9_-]{2,39}$/.test(product.sku))row.sku=product.sku;
 return row;
}
function safeSearch(value){
 if(typeof value!=='string'||value.length>80||/[\u0000-\u001f\u007f]/.test(value))fail('Enter up to 80 characters to search inventory.','invalid-argument');
 return value.trim().toLowerCase();
}
function catalogueMatches(row,search){
 return row.name.toLowerCase().includes(search)||row.sku?.toLowerCase().includes(search);
}
async function listCatalogue(tx,scope,uid,input){
 const search=safeSearch(input.search===undefined?'':input.search),binding=Buffer.from(orderCanonical([scope,uid,search]));
 let query=getFirestore().collection('products').where('ownerId','==',scope).where('status','==','Active')
  .orderBy(FieldPath.documentId()).select('ownerId','status','archived','name','sku');
 if(input.cursor!==undefined)query=query.startAfter(openCursor(input.cursor,binding));
 const {docs}=await tx.get(query.limit(SCAN_SIZE+1));
 const rows=[];
 let scanned=0;
 for(const document of docs.slice(0,SCAN_SIZE)){
  scanned++;
  const row=catalogueProduct(document,scope);
  if(row&&catalogueMatches(row,search))rows.push(row);
  if(rows.length===PAGE_SIZE)break;
 }
 return {rows,nextCursor:scanned<docs.length?sealCursor(docs[scanned-1].id,binding):null};
}

const stockBalance=value=>Number.isSafeInteger(value)&&value>=0&&value<=1000000;
const rejectStock=publicMessage=>{throw Object.assign(Error(publicMessage),{code:'failed-precondition',publicMessage,stockRequestNotApplied:true});};

async function readOrderStock(tx,scope,items,publicMessage){
 const totals=new Map();
 for(const {productId,quantity} of items)totals.set(productId,(totals.get(productId)??0)+quantity);
 const rows=new Map();
 if(!totals.size)return rows;
 if([...totals.values()].some(total=>total>10000))rejectStock('The combined quantity for one inventory product cannot exceed 10,000.');
 const products=getFirestore().collection('products');
 const snapshots=await tx.getAll(...[...totals.keys()].map(id=>products.doc(id)),{fieldMask:['ownerId','status','archived','name','sku','quantityOnHand','reservedQuantity']});
 for(const snapshot of snapshots){
  const row=catalogueProduct(snapshot,scope);
  if(!row)rejectStock(publicMessage);
  const {quantityOnHand,reservedQuantity=0}=snapshot.data();
  if(!stockBalance(quantityOnHand)||!stockBalance(reservedQuantity)||reservedQuantity>quantityOnHand||totals.get(row.id)>quantityOnHand-reservedQuantity)rejectStock(publicMessage);
  rows.set(row.id,row);
 }
 return rows;
}

export async function resolveCatalogueOrderData(tx,scope,data){
 const selected=data.items.filter(item=>item.productId!==undefined);
 if(!selected.length)return data;
 const rows=await readOrderStock(tx,scope,selected,'There is not enough available stock for one or more selected products. Reduce the quantity or choose another product.');
 return {...data,items:data.items.map(item=>item.productId?{...item,description:rows.get(item.productId).name}:item)};
}

export async function assertOrderStockAvailable(tx,scope,items){
 await readOrderStock(tx,scope,items,'One or more order items are unavailable in the requested quantities. Check inventory before accepting this order.');
}

function preferenceRef(scope,uid){
 const id=createHash('sha256').update(orderCanonical([scope,uid])).digest('hex');
 return getFirestore().collection('customerOrderPreferences').doc(id);
}
function readPreference(snapshot,scope,uid){
 if(!snapshot.exists)return {address:'',version:0};
 const stored=snapshot.data();
 if(stored.ownerId!==scope||stored.customerUid!==uid||!Number.isSafeInteger(stored.version)||stored.version<1)deny();
 const address=validateOrderShippingAddress(stored.address);
 if(address!==stored.address)fail('Your saved shipping address needs reconciliation.');
 return {address,version:stored.version};
}

export function createCustomerOrderOptions({authority,isCustomer}){
 function customerOnly(auth,work){
  completionIdentifier(auth?.uid);
  return authority(auth,(tx,scope,member)=>{
   if(!isCustomer(member))deny();
   return work(tx,scope,auth.uid);
  });
 }
 return {
  getCustomerOrderCatalogue(auth,raw){
   const input=completionExact(raw,[],['search','cursor']);
   return customerOnly(auth,(tx,scope,uid)=>listCatalogue(tx,scope,uid,input));
  },
  getCustomerOrderPreferences(auth,raw){
   completionExact(raw,[]);
   return customerOnly(auth,async(tx,scope,uid)=>readPreference(await tx.get(preferenceRef(scope,uid)),scope,uid));
  },
  setCustomerOrderPreferences(auth,raw){
   const {address:rawAddress,expectedVersion}=completionExact(raw,['address','expectedVersion']);
   const address=validateOrderShippingAddress(rawAddress);
   if(!Number.isSafeInteger(expectedVersion)||expectedVersion<0)fail('Refresh your saved shipping address before changing it.','invalid-argument');
   return customerOnly(auth,async(tx,scope,uid)=>{
    const reference=preferenceRef(scope,uid);
    const current=readPreference(await tx.get(reference),scope,uid);
    if(current.address===address)return current;
    if(current.version!==expectedVersion||current.version===Number.MAX_SAFE_INTEGER)fail('Your saved shipping address changed. Refresh before trying again.');
    const result={address,version:current.version+1};
    tx.set(reference,{ownerId:scope,customerUid:uid,...result});
    return result;
   });
  },
 };
}
