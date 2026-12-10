import {useCallback,useEffect,useLayoutEffect,useRef,useState} from 'react';
import {ArrowLeft,ArrowRight,ClipboardList,RefreshCw,Truck} from 'lucide-react';
import {ORDER_STATUSES,type OrderOutcome,type OrderMutation,type StaffOrderDetail,type StaffOrderSummary} from '../../../lib/customerOrders';
import {malaysiaDay} from '../../../lib/procurementValidation.js';
import {useOrderOperations,type OrderProfile} from '../customer/useOrderOperations';
import {useOrderReads} from '../customer/useOrderReads';
import {dateLabel,OrderBadge,SavedOrderRequests,type OrderExitGuard} from '../customer/OrderElements';
import type {ShipmentRow} from './shipmentPresentation';
import '../customer/customerOrders.css';
type Props={profile:OrderProfile;products:ShipmentRow[];registerExitGuard:(guard:OrderExitGuard|null)=>void;onOpenShipment:(id:string)=>void};
export default function CustomerOrderReview({profile,products,registerExitGuard,onOpenShipment}:Props){
 const allowed=['Admin','Manager','Logistics'].includes(profile.role),operations=useOrderOperations(profile),reads=useOrderReads(profile,true,allowed),[selected,setSelected]=useState<string|null>(null),[notice,setNotice]=useState(''),[error,setError]=useState('');
 const dirty=useRef(false),busy=useRef(false);useLayoutEffect(()=>{busy.current=operations.busy;},[operations.busy]);
 const guard=useCallback((proceed:()=>void,cancel:()=>void=()=>{})=>{if(busy.current){setNotice('Wait for the current request to finish.');cancel();return;}if(dirty.current&&!window.confirm('Discard unsaved order review changes?')){cancel();return;}dirty.current=false;proceed();},[]);
 useEffect(()=>{registerExitGuard(Object.assign(guard,{beforeUnload:()=>busy.current||dirty.current}));return()=>registerExitGuard(null);},[guard,registerExitGuard]);
 const markDirty=useCallback((value:boolean)=>{dirty.current=value;},[]);
 const open=(id:string)=>guard(()=>{setSelected(id);setError('');void reads.loadDetail(id);});
 const complete=(result:OrderOutcome)=>{dirty.current=false;setError('');setNotice(result.state==='Completed'?'Order decision saved.':result.state==='NotFound'?'No completed result yet. Check or retry the same saved request.':'The unsent decision was cancelled.');reads.refresh();if(result.orderId&&allowed){setSelected(result.orderId);void reads.loadDetail(result.orderId);}};
 const detail=reads.detail?.orderId===selected?reads.detail as StaffOrderDetail:null;
 const recover=(result:OrderOutcome,original:OrderMutation)=>{if(result.state!=='NotFound'&&original.kind==='Decide'&&original.orderId===selected&&original.expectedVersion===detail?.version)dirty.current=false;setNotice(result.state==='Completed'?'Saved request confirmed.':result.state==='NotFound'?'No completed result yet. Your current review is unchanged.':'The unsent saved request was cancelled.');reads.refresh();};
 async function decide(input:{decision:'Accept'|'Reject';message:string;expectedDelivery:string;mapping:{lineIndex:number;productId:string}[]}){if(!detail)return;setError('');try{complete(await operations.run('Decide','start',{kind:'Decide',orderId:detail.orderId,expectedVersion:detail.version,...input}));}catch(e){setError(e instanceof Error?e.message:'The decision could not be confirmed.');}}
 return <section className="co-workspace co-staff-workspace"><header className="co-view-heading"><div><span className="co-eyebrow">Order & Dispatch</span><h1>Customer orders</h1><p>Review requested products and create a linked shipment.</p></div></header><SavedOrderRequests operations={operations} onComplete={recover}/>{notice&&<p className="co-notice" role="status">{notice}<button onClick={()=>setNotice('')}>Dismiss</button></p>}{reads.error&&<p role="alert" className="co-alert">{reads.error}</p>}{!allowed?<p className="co-alert">Your role can recover its own saved request but cannot review customer orders.</p>:selected?<><button className="co-back" onClick={()=>guard(()=>{setSelected(null);reads.close();})}><ArrowLeft size={17} aria-hidden="true"/>Back to customer orders</button>{reads.detailLoading&&!detail?<p role="status">Loading customer order…</p>:detail?<><header className="co-view-heading"><div><h2 tabIndex={-1}>{detail.reference}</h2><p>{detail.customer.displayName} · Requested {dateLabel(detail.requestedDelivery)}</p></div><OrderBadge status={detail.status}/></header><div className="co-detail-grid"><section className="co-card"><h3>Delivery request</h3><dl className="co-facts"><div><dt>Recipient</dt><dd>{detail.data.recipient}</dd></div><div><dt>Phone</dt><dd>{detail.data.phone}</dd></div><div className="co-wide"><dt>Address</dt><dd>{detail.data.address}</dd></div></dl>{detail.data.notes&&<><h4>Customer message</h4><p>{detail.data.notes}</p></>}</section><section className="co-card"><h3>Requested items</h3><ul className="co-items">{detail.data.items.map((item,i)=><li key={i}><span>{item.description}</span><b>× {item.quantity}</b></li>)}</ul></section></div>{detail.message&&<section className="co-team-message"><div><h3>Message to customer</h3><p>{detail.message}</p></div></section>}{detail.status==='Submitted'?<DecisionForm key={detail.orderId+':'+detail.version} detail={detail} products={products} busy={operations.busy} blocked={operations.blocked||Boolean(operations.states.Decide.pending)} error={error} onDirtyChange={markDirty} onDecide={input=>void decide(input)}/>:<section className="co-card"><h3>{detail.status==='Accepted'?'Shipment created':'Review closed'}</h3>{detail.shipment?<><p>{detail.shipment.reference} · {detail.shipment.status}</p><button className="co-primary" onClick={()=>guard(()=>onOpenShipment(detail.shipment!.shipmentId))}><Truck size={18} aria-hidden="true"/>Open linked shipment</button></>:<p>{detail.shipmentUnavailable?'The linked shipment is unavailable. Review its current access or deletion status.':'No shipment is linked to this request.'}</p>}</section>}</>:null}</>:<><div className="co-toolbar"><label>Customer order status<select aria-label="Customer order status" value={reads.status} disabled={reads.loading} onChange={e=>reads.setStatus(e.target.value)}><option value="All">All requests</option>{ORDER_STATUSES.map(status=><option key={status} value={status}>{status==='Submitted'?'Awaiting review':status}</option>)}</select></label><button disabled={reads.loading} onClick={()=>reads.refresh()}><RefreshCw size={17} aria-hidden="true"/>Refresh requests</button></div>{reads.loading?<p role="status">Loading customer orders…</p>:reads.page?.rows.length?<div className="co-order-list">{reads.page.rows.map(raw=>{const row=raw as StaffOrderSummary;return <article className="co-order-row" key={row.orderId}><div className="co-order-icon"><ClipboardList size={22} aria-hidden="true"/></div><div className="co-row-main"><h3>{row.reference}</h3><p>{row.recipient} · {row.lineCount} requested items</p><small>{dateLabel(row.requestedDelivery)}</small></div><OrderBadge status={row.status}/><button aria-label={`View request ${row.reference}`} onClick={()=>open(row.orderId)}>Review request<ArrowRight size={16} aria-hidden="true"/></button></article>;})}</div>:reads.page?<div className="co-empty"><ClipboardList size={32} aria-hidden="true"/><h3>No customer orders in this view</h3><p>New customer requests appear here for staff review.</p></div>:null}<nav className="co-pager" aria-label="Customer request pages"><button disabled={reads.loading||reads.index===0} onClick={()=>void reads.loadPage(reads.index-1,reads.cursors[reads.index-1])}>Previous request page</button><span>Page {reads.index+1}</span><button disabled={reads.loading||!reads.page?.hasMore} onClick={()=>void reads.loadPage(reads.index+1,reads.page?.cursor??null)}>Next request page</button></nav></>}</section>;
}
type Decision={decision:'Accept'|'Reject';message:string;expectedDelivery:string;mapping:{lineIndex:number;productId:string}[]};
function DecisionForm({detail,products,busy,blocked,error,onDirtyChange,onDecide}:{detail:StaffOrderDetail;products:ShipmentRow[];busy:boolean;blocked:boolean;error:string;onDirtyChange:(value:boolean)=>void;onDecide:(input:Decision)=>void}){
 const [mapping,setMapping]=useState(()=>detail.data.items.map(item=>item.productId??'')),[date,setDate]=useState(detail.requestedDelivery>=malaysiaDay()?detail.requestedDelivery:''),[message,setMessage]=useState(''),[validation,setValidation]=useState('');
 const [baseline]=useState(()=>JSON.stringify({mapping,date,message})),dirty=JSON.stringify({mapping,date,message})!==baseline;
 useLayoutEffect(()=>{onDirtyChange(dirty);return()=>onDirtyChange(false);},[dirty,onDirtyChange]);
 const available=products.filter(p=>p.status==='Active'&&!p.archived),disabled=busy||blocked;
 const activeById=new Map(available.map(product=>[product.id,product]));
 const unavailableSelections=detail.data.items.some(item=>item.productId&&!activeById.has(item.productId));
 const totals=new Map<string,number>();
 detail.data.items.forEach((item,index)=>{
  const productId=mapping[index];
  if(activeById.has(productId))totals.set(productId,(totals.get(productId)??0)+item.quantity);
 });
 const stockRows=Array.from(totals,([productId,requested])=>{
  const product=activeById.get(productId)!;
  const onHand=product.quantityOnHand;
  const reserved=product.reservedQuantity===undefined?0:product.reservedQuantity;
  const availableUnits=typeof onHand==='number'&&Number.isSafeInteger(onHand)&&
   typeof reserved==='number'&&Number.isSafeInteger(reserved)&&reserved>=0&&onHand>=reserved
   ?onHand-reserved:null;
  return {product,requested,availableUnits};
 });
 const stockBlocked=stockRows.some(({requested,availableUnits})=>
  availableUnits===null||requested>availableUnits||requested>10000);

 function decide(decision:'Accept'|'Reject'){
  if(disabled)return;
  if(decision==='Accept'){
   if(!detail.customer.eligible||mapping.some(id=>!activeById.has(id))||!date||date<malaysiaDay()){
    setValidation('Match each unlinked item to an active product and choose today or a later delivery date.');
    return;
   }
   if(stockBlocked){
    setValidation('Review the warehouse stock check before accepting this order.');
    return;
   }
  }
  if(decision==='Reject'&&message.trim().length<3){
   setValidation('Add a short message explaining why this request cannot be accepted.');
   return;
  }
  setValidation('');
  onDecide({decision,message,expectedDelivery:decision==='Accept'?date:'',
   mapping:decision==='Accept'?mapping.map((productId,lineIndex)=>({productId,lineIndex})):[]});
 }

 return <section className="co-card">
  <h3>Review & fulfilment</h3>
  {!detail.customer.eligible&&<p className="co-alert">The customer no longer has eligible access. Acceptance is unavailable.</p>}
  {detail.data.items.map((item,i)=>{
   const linkedProduct=item.productId?activeById.get(item.productId):undefined;
   return <div className="co-mapping-line" key={i}>
    <div>
     <p><b>{item.description}</b></p>
     <small>Requested quantity: {item.quantity}</small>
    </div>
    {item.productId?<div>
     {linkedProduct?<><p>{String(linkedProduct.name)}{typeof linkedProduct.sku==='string'&&linkedProduct.sku?` · ${linkedProduct.sku}`:''}</p>
      <small className="co-order-selection">Linked by the customer</small></>
      :<p className="co-field-error">Linked product is unavailable</p>}
    </div>:<label className="co-field">
     <span>Inventory product for item {i+1}</span>
     <select aria-label={`Inventory product for item ${i+1}`} value={mapping[i]} disabled={disabled}
      onChange={event=>{
       const productId=event.target.value;
       setMapping(old=>old.map((id,index)=>index===i?productId:id));
       setValidation('');
      }}>
      <option value="">Choose an inventory product</option>
      {available.map(product=><option value={product.id} key={product.id}>{String(product.name)} · {String(product.sku)}</option>)}
     </select>
     <small>This request line was saved without an inventory link.</small>
    </label>}
   </div>;
  })}
  {stockRows.length>0&&<div aria-live="polite">
   <h4>Warehouse stock check</h4>
   <ul className="co-items">
    {stockRows.map(({product,requested,availableUnits})=><li key={product.id}>
     <span>{String(product.name)}</span>
     <span>
      {requested} requested · {availableUnits===null?'Stock balance unavailable':`${availableUnits} available`}
      {availableUnits!==null&&requested>availableUnits&&<span className="co-field-error"> · {requested-availableUnits} short</span>}
      {requested>10000&&<span className="co-field-error"> · Exceeds 10,000 per product</span>}
     </span>
    </li>)}
   </ul>
   {stockBlocked&&<p className="co-alert">Acceptance is paused until the requested products can be supplied.</p>}
  </div>}
  <div className="co-form-grid">
   <label className="co-field">
    <span>Expected delivery date</span>
    <input aria-label="Expected delivery date" type="date" min={malaysiaDay()} value={date} disabled={disabled} onChange={event=>setDate(event.target.value)}/>
   </label>
   <label className="co-field co-wide">
    <span>Message to customer</span>
    <textarea aria-label="Message to customer" maxLength={500} value={message} disabled={disabled}
     onChange={event=>setMessage(event.target.value)} placeholder="Optional for acceptance, required for rejection"/>
   </label>
  </div>
  {(validation||error)&&<p role="alert" className="co-alert">{error||validation}</p>}
  <p className="co-decision-note">Acceptance creates a Draft shipment and shares private tracking. Available stock is checked again at acceptance and reserved when warehouse picking begins.</p>
  <div className="co-actions">
   <button className="co-primary" disabled={disabled||!detail.customer.eligible||unavailableSelections||stockBlocked} onClick={()=>decide('Accept')}>
    {busy?'Saving decision…':'Accept, create shipment & share tracking'}
   </button>
   <button className="co-danger-outline" disabled={disabled} onClick={()=>decide('Reject')}>Reject request</button>
  </div>
 </section>;
}
