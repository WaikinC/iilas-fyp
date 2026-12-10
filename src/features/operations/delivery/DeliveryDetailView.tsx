import {ArrowLeft, Camera, ChevronDown, ClipboardList, MapPin, ShieldCheck} from 'lucide-react';
import {useEffect, useRef, type ReactNode} from 'react';
import {blocksDeliveryNavigation, type EvidenceActivity} from './deliveryActivity';
import {deliveryTone, type DeliveryQueueEntry, type DeliveryTask} from './deliveryPresentation';

const tasks = [
  {key:'progress', label:'Delivery progress', description:'Update the status or record a return.', Icon:ClipboardList},
  {key:'evidence', label:'Proof & parcel records', description:'Add proof, check a parcel photo, or view saved evidence.', Icon:Camera},
  {key:'risk', label:'AI & rules', description:'Review delivery risk and alerts.', Icon:ShieldCheck},
  {key:'location', label:'Latest location', description:'View the last shared position.', Icon:MapPin},
] as const;

type DetailProps = {
  entry:DeliveryQueueEntry;
  onBack:()=>void;
  sections:Record<DeliveryTask, ReactNode>;
  openTasks:ReadonlySet<DeliveryTask>;
  onTaskChange:(task:DeliveryTask, open:boolean)=>void;
  blockingActivity:EvidenceActivity|null;
  active?:boolean;
};

export default function DeliveryDetailView({entry, onBack, sections, openTasks, onTaskChange, blockingActivity, active=true}:DetailProps) {
  const title=useRef<HTMLHeadingElement>(null);
  useEffect(()=>{if(active)title.current?.focus();},[active]);
  const s=entry.shipment;
  const blocked=blocksDeliveryNavigation(blockingActivity);

  function taskPanel({key,label,description,Icon}:typeof tasks[number]){
    return <details key={key} className={`delivery-task delivery-task-${key}`} open={openTasks.has(key)}>
      <summary onClick={event=>{
        event.preventDefault();
        if(key==='evidence'&&openTasks.has(key)&&blocked)return;
        onTaskChange(key,!openTasks.has(key));
      }}>
        <span className="delivery-task-icon"><Icon size={20} aria-hidden="true"/></span>
        <span className="delivery-task-copy">
          <span>{label}</span>
          <span className="delivery-task-description">{description}</span>
        </span>
        <ChevronDown className="delivery-task-chevron" size={18} aria-hidden="true"/>
      </summary>
      <div className="delivery-task-content">{sections[key]}</div>
    </details>;
  }

  return <div className="delivery-detail">
    <button className="delivery-back" type="button" disabled={blocked} onClick={onBack}>
      <ArrowLeft size={17} aria-hidden="true"/> Back to deliveries
    </button>
    <section className="module-card delivery-context">
      <div className="delivery-detail-heading">
        <div>
          <h2 ref={title} tabIndex={-1}>{String(s.reference??'Reference unavailable')}</h2>
          <p>{String(s.recipient??'Recipient unavailable')}</p>
        </div>
        <div className="delivery-current-state">
          <span className="delivery-status-label">Current status</span>
          <span className={`delivery-tag tone-${deliveryTone('status',entry.status)}`}>{entry.status??'Unknown'}</span>
        </div>
      </div>
      <dl className="delivery-facts">
        <div><dt>Destination</dt><dd>{String(s.address??'Unavailable')}</dd></div>
        <div><dt>Assigned driver</dt><dd>{String(s.driver??'Not recorded')}</dd></div>
        <div><dt>Expected delivery</dt><dd>{String(s.expectedDelivery??'Unavailable')}</dd></div>
      </dl>
      {blocked&&<p role="status" className="delivery-attention">Finish the active evidence task before leaving. Its controls remain below.</p>}
    </section>
    <section className="delivery-task-group" aria-label="Delivery tasks">
      {tasks.slice(0,2).map(taskPanel)}
    </section>
    <section className="delivery-task-group delivery-support" aria-label="Tracking and risk">
      <h3>Tracking and risk</h3>
      {tasks.slice(2).map(taskPanel)}
    </section>
  </div>;
}
