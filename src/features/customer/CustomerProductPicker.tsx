import {useEffect,useRef,useState,type KeyboardEvent} from 'react';
import {Search,X} from 'lucide-react';
import {useOrderCatalogue,type CatalogueProduct} from './useOrderInventory';

type Props={
  uid:string;
  id:string;
  itemNumber:number;
  productId?:string;
  productName:string;
  disabled:boolean;
  error?:string;
  onSelect:(product:CatalogueProduct)=>void;
};

const searchDelayMs=350;

export default function CustomerProductPicker({
  uid,id,itemNumber,productId,productName,disabled,error,onSelect,
}:Props){
  const [open,setOpen]=useState(false);
  const [query,setQuery]=useState('');
  const [highlight,setHighlight]=useState(-1);
  const timer=useRef<ReturnType<typeof setTimeout>|null>(null);
  const input=useRef<HTMLInputElement>(null);
  const catalogue=useOrderCatalogue(uid,true);
  const term=query.trim().toLowerCase();
  const visible=open&&!disabled;
  const label='Requested item '+itemNumber;
  const listId=id+'-options';
  const rows=catalogue.search===term?catalogue.page.rows:[];
  const active=rows[highlight];
  const pending=catalogue.loading||catalogue.search!==term;

  function cancelDebounce(){
    if(timer.current!==null){
      clearTimeout(timer.current);
      timer.current=null;
    }
  }

  useEffect(()=>()=>{if(timer.current!==null)clearTimeout(timer.current);},[]);
  useEffect(()=>{
    if(visible&&active)document.getElementById(listId+'-'+active.id)?.scrollIntoView({block:'nearest'});
  },[active,listId,visible]);

  function show(loadDefault=true){
    if(open||disabled)return;
    setOpen(true);
    if(loadDefault&&catalogue.search===null)void catalogue.load('');
  }

  function close(){
    cancelDebounce();
    if(term)catalogue.reset();
    setOpen(false);
    setQuery('');
    setHighlight(-1);
  }

  function search(value:string){
    setQuery(value);
    setHighlight(-1);
    const next=value.trim().toLowerCase();
    if(next===term)return;
    cancelDebounce();
    catalogue.reset();
    if(!next){void catalogue.load('');return;}
    timer.current=setTimeout(()=>{
      timer.current=null;
      void catalogue.load(next);
    },searchDelayMs);
  }

  function clearSearch(){
    cancelDebounce();
    catalogue.reset();
    setQuery('');
    setHighlight(-1);
    void catalogue.load('');
    input.current?.focus();
  }

  function choose(product:CatalogueProduct){
    onSelect(product);
    close();
  }

  function fetchFromMenu(cursor:string|null){
    input.current?.focus();
    void catalogue.load(term,cursor);
  }

  function keyDown(event:KeyboardEvent<HTMLInputElement>){
    if(event.nativeEvent.isComposing)return;
    if(event.key==='ArrowDown'||event.key==='ArrowUp'){
      event.preventDefault();
      show();
      if(event.key==='ArrowDown')setHighlight(i=>Math.min(i+1,Math.max(0,rows.length-1)));
      else setHighlight(i=>i<=0?rows.length-1:i-1);
    }else if(event.key==='Enter'){
      event.preventDefault();
      if(visible&&active)choose(active);
      else if(!visible)show();
    }else if(event.key==='Escape'&&visible){
      event.preventDefault();
      event.stopPropagation();
      close();
    }else if(!visible&&event.key.length===1&&!event.altKey&&!event.ctrlKey&&!event.metaKey){
      event.preventDefault();
      show(false);
      search(event.key);
    }
  }

  return <div className="co-field co-product-picker" onBlur={event=>{
    if(event.relatedTarget===null&&!document.hasFocus())return;
    if(visible&&!event.currentTarget.contains(event.relatedTarget))close();
  }}>
    <label htmlFor={id}>{label}</label>
    <div className="co-product-entry">
      <Search size={17} className="co-product-search-icon" aria-hidden="true"/>
      <input ref={input} id={id} role="combobox" type="text" autoComplete="off" maxLength={80}
        aria-autocomplete="list" aria-expanded={visible} aria-controls={visible?listId:undefined}
        aria-activedescendant={visible&&active?listId+'-'+active.id:undefined}
        aria-invalid={Boolean(error)} aria-describedby={error?id+'-error':undefined}
        placeholder="Search by product name or SKU" value={visible?query:productName} disabled={disabled}
        onFocus={()=>show()} onClick={()=>show()} onChange={event=>{show(false);search(event.target.value);}} onKeyDown={keyDown}/>
      {visible&&query&&<button type="button" className="co-product-clear"
        aria-label={'Clear search for item '+itemNumber} onClick={clearSearch}>
        <X size={15} aria-hidden="true"/>Clear
      </button>}
      {visible&&<div className="co-product-menu">
        {productId&&<p className="co-product-status">Selected: {productName}</p>}
        <ul id={listId} role="listbox" aria-label={label+' products'} aria-busy={pending}>
          {rows.map((product,index)=><li id={listId+'-'+product.id} key={product.id} role="option"
            aria-selected={product.id===productId} data-highlighted={index===highlight||undefined}
            onMouseDown={event=>event.preventDefault()} onClick={()=>choose(product)}>
            <span>{product.name}</span>{product.sku&&<small>{product.sku}</small>}
          </li>)}
        </ul>
        {pending&&<p className="co-product-status" role="status">Loading products…</p>}
        {!pending&&catalogue.error&&<div className="co-product-menu-footer">
          <p className="co-field-error" role="alert">{catalogue.error}</p>
          <button type="button" onClick={()=>fetchFromMenu(catalogue.page.nextCursor)}>Retry</button>
        </div>}
        {!pending&&!catalogue.error&&!rows.length&&<p className="co-product-status" role="status">
          {catalogue.page.nextCursor?'No matches on this page.':term?'No matching products.':'No products available.'}
        </p>}
        {catalogue.search===term&&!catalogue.error&&catalogue.page.nextCursor&&<div className="co-product-menu-footer">
          <button type="button" disabled={pending}
            onClick={()=>fetchFromMenu(catalogue.page.nextCursor)}>Load more products</button>
        </div>}
      </div>}
    </div>
    {error&&<small id={id+'-error'} className="co-field-error">{error}</small>}
  </div>;
}
