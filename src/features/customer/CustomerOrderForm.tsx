import {useCallback,useId,useLayoutEffect,useMemo,useRef,useState,type FormEvent} from 'react';
import {ArrowLeft,Plus,Send,Trash2} from 'lucide-react';
import {malaysiaDay} from '../../../lib/procurementValidation.js';
import {validateOrderRequestData,validateOrderShippingAddress,type OrderRequestData} from '../../../lib/customerOrders';
import CustomerProductPicker from './CustomerProductPicker';
import {useOrderPreference} from './useOrderInventory';

type Props={
  uid:string;
  initial?:OrderRequestData;
  name:string;
  busy:boolean;
  blocked:boolean;
  error:string;
  onSubmit:(data:OrderRequestData)=>void;
  onClose:()=>void;
  onDirtyChange:(dirty:boolean)=>void;
};
type DeliveryField='recipient'|'phone'|'address'|'requestedDelivery'|'notes';
type DraftLine={key:number;productId?:string;description:string;quantity:string};
type Draft=Omit<OrderRequestData,'items'>&{items:DraftLine[]};
const blankLine=(key:number):DraftLine=>({key,description:'',quantity:'1'});

export default function CustomerOrderForm({uid,initial,name,busy,blocked,error,onSubmit,onClose,onDirtyChange}:Props){
  const prefix=useId();
  const nextLineKey=useRef(initial?.items.length??1);
  const [form,setForm]=useState<Draft>(()=>initial?{...initial,items:initial.items.map((item,key)=>({...item,key,quantity:String(item.quantity)}))}:{
    recipient:name,phone:'',address:'',requestedDelivery:'',notes:'',items:[blankLine(0)]
  });
  const [errors,setErrors]=useState<Record<string,string>>({});
  const [baseline]=useState(()=>form);
  const [prefill,setPrefill]=useState('');
  const addressEdited=useRef(false);
  const applyDefaultAddress=useCallback((address:string)=>{
    if(addressEdited.current)return;
    setPrefill(address);
    setForm(current=>({...current,address}));
  },[]);
  const preference=useOrderPreference(uid,!initial,applyDefaultAddress);
  const disabled=busy||blocked;
  const dirty=useMemo(()=>JSON.stringify(form)!==JSON.stringify(prefill?{...baseline,address:prefill}:baseline),[form,prefill,baseline]);
  useLayoutEffect(()=>{
    onDirtyChange(dirty);
    return ()=>onDirtyChange(false);
  },[dirty,onDirtyChange]);

  function update(field:DeliveryField,value:string){
    if(field==='address')addressEdited.current=true;
    setForm(old=>({...old,[field]:value}));
    setErrors(old=>({...old,[field]:''}));
  }
  function updateLine(index:number,change:Partial<DraftLine>){
    setForm(old=>({...old,items:old.items.map((item,i)=>i===index?{...item,...change}:item)}));
    setErrors(old=>({...old,['description'+index]:'',['quantity'+index]:''}));
  }
  function removeLine(index:number){
    setForm(old=>({...old,items:old.items.filter((_,i)=>i!==index)}));
    setErrors(old=>Object.fromEntries(Object.entries(old).filter(([key])=>!/^(description|quantity)\d+$/.test(key))));
  }
  function addLine(){
    const key=nextLineKey.current++;
    setForm(old=>({...old,items:[...old.items,blankLine(key)]}));
  }
  function submit(event:FormEvent){
    event.preventDefault();
    if(disabled||initial)return;
    const issues:Record<string,string>={};
    const digits=form.phone.replace(/\D/g,'');
    if(!form.recipient.trim())issues.recipient='Enter the recipient’s name.';
    if(!/^\+?[0-9 ()-]{8,20}$/.test(form.phone)||digits.length<7||digits.length>15)issues.phone='Use 7–15 digits, for example 0123456789.';
    if(form.address.trim().length<10)issues.address='Enter the full address, at least 10 characters.';
    if(!form.requestedDelivery||form.requestedDelivery<malaysiaDay())issues.requestedDelivery='Choose today or a later date (Malaysia time).';
    form.items.forEach((item,index)=>{
      if(!item.productId)issues['description'+index]='Choose an inventory product.';
      const quantity=Number(item.quantity);
      if(!Number.isInteger(quantity)||quantity<1||quantity>10000)issues['quantity'+index]='Use a whole number from 1 to 10,000.';
    });
    setErrors(issues);
    const first=Object.keys(issues)[0];
    if(first){
      requestAnimationFrame(()=>document.getElementById(prefix+'-'+first)?.focus());
      return;
    }
    try{
      onSubmit(validateOrderRequestData({
        ...form,items:form.items.map(item=>({productId:item.productId,description:item.description,quantity:Number(item.quantity)}))
      }));
    }catch(problem){
      setErrors({form:problem instanceof Error?problem.message:'Review the request fields.'});
    }
  }

  function field(key:DeliveryField,label:string,control:'input'|'textarea'='input',hint=''){
    const id=prefix+'-'+key;
    const description=hint||errors[key]?id+'-hint':undefined;
    return <label className={key==='address'||key==='notes'?'co-field co-wide':'co-field'} htmlFor={id}>
      <span>{label}</span>
      {control==='textarea'?<textarea aria-label={label} id={id} value={form[key]} maxLength={500}
        rows={key==='address'?3:2} disabled={disabled} aria-invalid={Boolean(errors[key])}
        aria-describedby={description} onChange={event=>update(key,event.target.value)}/>:
        <input aria-label={label} id={id} type={key==='requestedDelivery'?'date':key==='phone'?'tel':'text'}
          min={key==='requestedDelivery'?malaysiaDay():undefined} maxLength={key==='phone'?20:120}
          value={form[key]} disabled={disabled} aria-invalid={Boolean(errors[key])}
          aria-describedby={description} onChange={event=>update(key,event.target.value)}/>}
      {description&&<small id={description} className={errors[key]?'co-field-error':''}>{errors[key]||hint}</small>}
    </label>;
  }

  let defaultAddress='';
  try{defaultAddress=validateOrderShippingAddress(form.address);}catch{/* Only a valid address can be saved. */}

  return <section className="co-form-view">
    <button type="button" className="co-back" onClick={onClose}><ArrowLeft size={17} aria-hidden="true"/>Back to orders</button>
    <header className="co-view-heading">
      <div><span className="co-eyebrow">New request</span><h2>What do you need delivered?</h2><p>The IILAS team reviews your items before preparing a shipment.</p></div>
    </header>
    <form onSubmit={submit} noValidate>
      <section className="co-card">
        <h3>Delivery details</h3>
        <div className="co-form-grid">
          {field('recipient','Recipient name')}
          {field('phone','Phone number','input','7–15 digits. Spaces, +, ( ) and - are accepted.')}
          <div className="co-wide co-address-default">
            {field('address','Delivery address','textarea')}
            {!initial&&<div className="co-default-controls">
              <p>Use this address for future orders by saving it as your default.</p>
              <div className="co-actions">
                <button type="button" disabled={disabled||preference.working||!preference.saved||!defaultAddress||defaultAddress===preference.saved.address}
                  onClick={()=>void preference.save(defaultAddress)}>Save as default address</button>
                {preference.saved?.address&&<button type="button" disabled={disabled||preference.working}
                  onClick={()=>void preference.save('')}>Clear default address</button>}
                {preference.error&&<button type="button" disabled={disabled||preference.working}
                  onClick={()=>void preference.load(true)}>Reload saved address</button>}
              </div>
              {preference.working&&<p role="status">Checking saved address…</p>}
              {preference.message&&<p role="status" className="co-address-confirmation">{preference.message}</p>}
              {preference.error&&<p role="alert" className="co-field-error">{preference.error}</p>}
            </div>}
          </div>
          {field('requestedDelivery','Requested delivery date','input','Today or later, in Malaysia time.')}
          {field('notes','Message to IILAS','textarea','Optional · up to 500 characters.')}
        </div>
      </section>
      <section className="co-card">
        <div className="co-section-heading">
          <div><h3>Requested items</h3><p>Search for each product and enter the quantity you need.</p></div>
          <button type="button" disabled={disabled||form.items.length>=20} onClick={addLine}>
            <Plus size={16} aria-hidden="true"/>Add item
          </button>
        </div>
        {form.items.map((item,index)=>{
          const productId=prefix+'-description'+index;
          const quantityId=prefix+'-quantity'+index;
          const productError=errors['description'+index];
          const quantityError=errors['quantity'+index];
          return <div className="co-request-line" key={item.key}>
            {initial?<label className="co-field" htmlFor={productId}>
              <span>Requested item {index+1}</span>
              <input id={productId} value={item.description} readOnly disabled={disabled}/>
            </label>:<CustomerProductPicker uid={uid} id={productId} itemNumber={index+1}
              productId={item.productId} productName={item.description} disabled={disabled} error={productError}
              onSelect={product=>updateLine(index,{productId:product.id,description:product.name})}/>}
            <label className="co-field" htmlFor={quantityId}>
              <span>Quantity {index+1}</span>
              <input aria-label={'Quantity '+(index+1)} id={quantityId} type="number" min="1" max="10000" step="1" value={item.quantity} disabled={disabled}
                aria-invalid={Boolean(quantityError)} aria-describedby={quantityError?quantityId+'-error':undefined}
                onChange={event=>updateLine(index,{quantity:event.target.value})}/>
              {quantityError&&<small id={quantityId+'-error'} className="co-field-error">{quantityError}</small>}
            </label>
            <button type="button" className="co-icon-button co-danger-outline" aria-label={'Remove requested item '+(index+1)}
              disabled={disabled||form.items.length===1} onClick={()=>removeLine(index)}><Trash2 size={17} aria-hidden="true"/></button>
          </div>;
        })}
      </section>
      {(error||errors.form)&&<p className="co-alert" role="alert">{error||errors.form}</p>}
      <footer className="co-form-footer">
        <p>Submitting requests a review. Shipment preparation starts after staff acceptance.</p>
        <div className="co-actions">
          <button type="button" disabled={busy} onClick={onClose}>Cancel</button>
          <button className="co-primary" disabled={disabled} type="submit"><Send size={17} aria-hidden="true"/>{busy?'Sending request…':'Submit order request'}</button>
        </div>
      </footer>
    </form>
  </section>;
}
