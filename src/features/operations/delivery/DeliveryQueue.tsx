import {ArrowRight, CalendarDays} from 'lucide-react';
import {deliveryTone, type DeliveryQueueEntry} from './deliveryPresentation';

type QueueProps = {
  rows:readonly DeliveryQueueEntry[];
  loading:boolean;
  error:string;
  onOpen:(shipmentId:string)=>void;
};

export default function DeliveryQueue({rows, loading, error, onOpen}:QueueProps) {
  if(error)return <p role="alert" className="error">{error}</p>;
  if(loading)return <p role="status" className="delivery-queue-message">Loading delivery records…</p>;
  if(!rows.length)return <div className="delivery-queue-message" role="status">
    <strong>No deliveries in this view</strong>
    <p>Try a different search or status. Shipments appear here after dispatch.</p>
  </div>;
  return <div className="delivery-queue">{rows.map(({shipment:s,status})=>{
    const reference=String(s.reference??'Reference unavailable');
    return <article className="delivery-queue-row" key={s.id}>
      <div className="delivery-queue-identity">
        <h3>{reference}</h3>
        <p>{String(s.recipient??'Recipient unavailable')}</p>
      </div>
      <span className={`delivery-tag tone-${deliveryTone('status',status)}`}>{status??'Unknown'}</span>
      <p className="delivery-queue-destination">{String(s.address??'Destination unavailable')}</p>
      <div className="delivery-expected">
        <CalendarDays size={16} aria-hidden="true"/>
        <div><small>Expected delivery</small><span>{String(s.expectedDelivery??'Unavailable')}</span></div>
      </div>
      <button type="button" className="delivery-open" id={`delivery-open-${s.id}`}
        aria-label={`Open delivery ${String(s.reference??s.id)}`} onClick={()=>onOpen(s.id)}>
        Open delivery <ArrowRight size={16} aria-hidden="true"/>
      </button>
    </article>;
  })}</div>;
}
