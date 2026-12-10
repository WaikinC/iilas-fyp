import {Clock3,CheckCircle2,XCircle,Ban,Truck,Package,Info} from 'lucide-react';
import type {OrderOutcome,OrderMutation,OrderSummary} from '../../../lib/customerOrders';
import type {OrderOperations} from './useOrderOperations';
export type OrderExitGuard=((proceed:()=>void,cancel?:()=>void)=>void)&{beforeUnload?:()=>boolean};
export const dateLabel=(value:string|null)=>value?new Date(value+'T00:00:00').toLocaleDateString('en-MY',{day:'numeric',month:'short',year:'numeric'}):'Date unavailable';
export function OrderBadge({status,label}:{status:string;label?:string}){const [tone,Icon]=(status==='Submitted'||status==='Attempt Failed')?['amber',Clock3]:status==='Accepted'||status==='Delivered'||status==='Verified'?['green',CheckCircle2]:status==='Rejected'||status==='Returned'||status==='Unmatched'?['red',XCircle]:status==='Cancelled'?['grey',Ban]:status==='In Transit'||status==='Dispatched'?['purple',Truck]:status==='Preparing'?['blue',Package]:['grey',Info];const StatusIcon=Icon as typeof Clock3;return <span className={`co-badge co-${tone}`}><StatusIcon size={15} aria-hidden="true"/>{label??(status==='Submitted'?'Awaiting review':status==='NotRegistered'?'Not registered':status)}</span>;}
export function SavedOrderRequests({operations,onComplete}:{operations:OrderOperations;onComplete:(outcome:OrderOutcome,original:OrderMutation)=>void}){const keys=['Submit','Cancel','Decide'] as const;return <>{keys.map(kind=>{const state=operations.states[kind];if(!state.pending&&!state.error)return null;const perform=async(action:'retry'|'check'|'cancel')=>{const original=state.pending;if(!original)return;if(action==='cancel'&&!window.confirm('Cancel this saved request if it has not completed? A completed order will be recovered instead.'))return;try{onComplete(await operations.run(kind,action),original);}catch{/* Original saved input stays available. */}};return <section key={kind} className="co-recovery" aria-label={`Saved ${kind.toLowerCase()} request`}><div><h2>{state.pending?'Saved request needs confirmation':'Saved request unavailable'}</h2><p>{state.pending?'Check its outcome before starting another request.':state.error}</p></div>{state.error&&state.pending&&<p role="alert">{state.error}</p>}{state.pending&&<div className="co-actions"><button className="co-primary" disabled={operations.busy} onClick={()=>void perform('check')}>Check saved request</button><button disabled={operations.busy} onClick={()=>void perform('retry')}>Retry saved request</button><button className="co-danger-outline" disabled={operations.busy} onClick={()=>void perform('cancel')}>Cancel saved request</button></div>}</section>;})}</>;}

type ProgressStage = {label: string; description: string; showEstimate: boolean};

const shipmentStages: Record<string, ProgressStage> = {
  Preparing: {
    label: 'Preparing your order',
    description: 'The warehouse is preparing your items for dispatch.',
    showEstimate: true,
  },
  Dispatched: {
    label: 'Dispatched',
    description: 'Your shipment has left the warehouse. Check for the next delivery update.',
    showEstimate: true,
  },
  'In Transit': {
    label: 'In transit',
    description: 'Your shipment is on its way. The latest shared driver location is available in shipment details when shared.',
    showEstimate: true,
  },
  'Attempt Failed': {
    label: 'Delivery attempt unsuccessful',
    description: 'The delivery attempt was unsuccessful. Check for an update or contact the IILAS team.',
    showEstimate: false,
  },
  Delivered: {
    label: 'Delivered',
    description: 'Your delivery was recorded as complete. See the proof of delivery in shipment details when available.',
    showEstimate: false,
  },
  Returned: {
    label: 'Returned to warehouse',
    description: 'Your shipment was recorded as returned. Contact the IILAS team for the next steps.',
    showEstimate: false,
  },
};

const unavailable: ProgressStage = {
  label: 'Tracking unavailable',
  description: 'Refresh your order or contact the IILAS team for an update.',
  showEstimate: false,
};

export function customerShipmentProgress(status: string): ProgressStage {
  return Object.hasOwn(shipmentStages, status) ? shipmentStages[status] : unavailable;
}

type TrackedOrder = Pick<OrderSummary, 'status' | 'shipment' | 'shipmentUnavailable'>;
const standardSteps = ['Request received', 'Order accepted', 'Preparing', 'Dispatched', 'In transit', 'Delivered'];

export function customerOrderProgress(order: TrackedOrder) {
  const status = order.status;
  if (status === 'Submitted') return {
    status, label: 'Awaiting review',
    description: 'We received your request. The IILAS team will review the items and delivery details.',
    steps: ['Request received', 'Awaiting review', ...standardSteps.slice(2)], current: 1,
  };
  if (status === 'Rejected' || status === 'Cancelled') return {
    status, label: status === 'Rejected' ? 'Request declined' : 'Request cancelled',
    description: status === 'Rejected' ? 'Check the message from IILAS for details.' : 'This request is closed.',
    steps: ['Request received', status === 'Rejected' ? 'Request declined' : 'Request cancelled'], current: 1,
  };
  if (!order.shipment && !order.shipmentUnavailable) return {
    status, label: 'Order accepted',
    description: 'The IILAS team accepted your request. Shipment details will appear when available.',
    steps: standardSteps, current: 1,
  };

  const shipmentStatus = order.shipment?.status ?? 'Status unavailable';
  const stage = customerShipmentProgress(shipmentStatus);
  switch (shipmentStatus) {
    case 'Preparing': return {status: shipmentStatus, ...stage, steps: standardSteps, current: 2};
    case 'Dispatched': return {status: shipmentStatus, ...stage, steps: standardSteps, current: 3};
    case 'In Transit': return {status: shipmentStatus, ...stage, steps: standardSteps, current: 4};
    case 'Delivered': return {status: shipmentStatus, ...stage, steps: standardSteps, current: 5};
    case 'Attempt Failed':
    case 'Returned': return {status: shipmentStatus, ...stage, steps: [...standardSteps.slice(0, 4), stage.label], current: 4};
    default: return {status: shipmentStatus, ...stage, steps: [...standardSteps.slice(0, 2), stage.label], current: 2};
  }
}

export function OrderProgress({order,onViewShipment}: {order: OrderSummary; onViewShipment?:()=>void}) {
  const progress = customerOrderProgress(order);
  const shipment = order.shipment;
  const showEstimate = shipment?.expectedDelivery && customerShipmentProgress(shipment.status).showEstimate;
  return <section className="co-card co-order-progress" aria-label="Order progress">
    <div className="co-section-heading">
      <h3>Order progress</h3>
      <OrderBadge status={progress.status} label={progress.label}/>
    </div>
    <p>{progress.description}</p>
    <ol className="co-progress-steps" aria-label="Order milestones">
      {progress.steps.map((step, index) => {
        const state = index < progress.current ? 'complete' : index === progress.current ? 'current' : 'upcoming';
        return <li key={step} data-state={state} aria-current={state === 'current' ? 'step' : undefined}>
          <span className="co-milestone-marker" aria-hidden="true">
            {state==='complete'&&<CheckCircle2 size={20}/>}
          </span>
          <span className="co-milestone-label">
            {state!=='current'&&<span className="sr-only">{state==='complete'?'Completed: ':'Upcoming: '}</span>}
            {step}
          </span>
        </li>;
      })}
    </ol>
    {shipment&&<footer className="co-progress-footer">
      <div className="co-progress-reference">
        <p>Shipment <strong>{shipment.reference}</strong></p>
        {showEstimate&&<p>Expected delivery <strong>{dateLabel(shipment.expectedDelivery)}</strong></p>}
      </div>
      {onViewShipment&&<button type="button" className="co-primary" onClick={onViewShipment}><Truck size={18} aria-hidden="true"/> View shipment</button>}
    </footer>}
  </section>;
}

