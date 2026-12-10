import {STATISTICS_PRESETS,statisticsAllowed,statisticsDefaultRequest,validateStatisticsRequest} from './reportStatistics.js';
import {validateReportStatistics} from './reportStatisticsResponse.js';
import {completionExact} from './completionWorkflow.js';
const idle=()=>({status:'idle',request:null,result:null,error:''});
function freeze(v){if(v&&typeof v==='object'&&!Object.isFrozen(v)){Object.values(v).forEach(freeze);Object.freeze(v);}return v;}
const retired=Symbol('retired statistics request');
const overviewPresets=['stockCondition','purchaseOrders','shipmentStatus','deliveryStatus'];
const invalidOverview=()=>{throw Error('Invalid or incomplete overview response. Refresh the overview again.');};
function exactObject(value,keys){
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.getPrototypeOf(value)!==Object.prototype)invalidOverview();
 const own=Reflect.ownKeys(value),descriptors=Object.getOwnPropertyDescriptors(value);
 if(own.length!==keys.length||own.some(key=>!keys.includes(key)||!descriptors[key].enumerable||!Object.hasOwn(descriptors[key],'value')))invalidOverview();
 return value;
}
function validateOverview(raw,requests){
 const group=exactObject(raw,['schema','reports']),presets=Object.keys(requests);
 if(group.schema!=='iilas-report-overview-1.0')invalidOverview();
 const reports=exactObject(group.reports,presets),overview={};
 for(const preset of presets){
  const report=reports[preset],request=requests[preset];
  // Read no envelope fields until descriptors have rejected getters/extra keys.
  if(!report||typeof report!=='object'||Array.isArray(report))invalidOverview();
  const status=Object.getOwnPropertyDescriptor(report,'status');
  if(!status||!Object.hasOwn(status,'value'))invalidOverview();
  if(status.value==='ready'){
   exactObject(report,['status','result']);if(!request)invalidOverview();
   overview[preset]={status:'ready',request,result:validateReportStatistics(report.result,request),error:''};
  }else if(status.value==='error'){
   exactObject(report,['status','error']);
   if(typeof report.error!=='string'||!report.error.trim()||report.error.length>400)invalidOverview();
   const message=report.error.replace(/[\u0000-\u001f\u007f]/g,' ').trim();if(!message)invalidOverview();
   overview[preset]={status:'error',request,result:null,error:message};
  }else invalidOverview();
 }
 if(new TextEncoder().encode(JSON.stringify(group)).length>2*1024*1024)invalidOverview();
 return overview;
}
export function createReportStatisticsClient({execute,identity,onChange=()=>{},timeoutMs=21000}){
 if(typeof execute!=='function'||!Number.isInteger(timeoutMs)||timeoutMs<1||timeoutMs>21000)throw Error('Explicit statistics client dependencies are required.');
 let who=identity,epoch=0,closed=false;const drafts=new Map(),loads=new Map(),selectedByTab=new Map();
 let queue=Promise.resolve();
 const allowed=()=>Object.keys(STATISTICS_PRESETS).filter(k=>who&&statisticsAllowed(k,who.role));
 const initial=()=>{const selectedPreset=allowed()[0]??'';return {tab:'overview',selectedPreset,draft:selectedPreset?statisticsDefaultRequest(selectedPreset):null,selected:idle(),overview:{}};};
 let state=freeze(initial());
 const emit=patch=>{if(!closed){state=freeze({...state,...patch});onChange(state);}};
 const current=t=>!closed&&who!==null&&t===epoch;
 function retire(){epoch++;for(const [key,value]of loads)if(value.status==='loading')loads.set(key,idle());const overview=Object.fromEntries(Object.entries(state.overview).map(([k,v])=>[k,v.status==='loading'?idle():v]));return overview;}
 function ensure(preset){if(closed||!who||!statisticsAllowed(preset,who.role))throw Error('This statistics report is unavailable for your role.');}
 function invoke(action,input,ticket,validate){
  let expired=false,timer;
  const queued=queue.then(()=>{
   if(expired||!current(ticket))throw retired;
   return {pending:Promise.resolve().then(()=>{if(expired||!current(ticket))throw retired;return execute(action,input);})};
  });
  // A UI timeout does not cancel its transport. Keep the queue occupied until
  // that request settles, and give every queued selection its own deadline.
  queue=queued.then(({pending})=>pending).then(()=>{},()=>{});
  const timeout=new Promise((_,reject)=>{
   timer=setTimeout(()=>{
    expired=true;
    reject(Error('Statistics response timed out. Run the report again.'));
   },timeoutMs);
  });
  const response=queued.then(({pending})=>pending);
  return Promise.race([response,timeout])
   .then(validate)
   .finally(()=>clearTimeout(timer));
 }
 const error=e=>{
  if(e?.code==='functions/unavailable'||e?.code==='functions/deadline-exceeded'){
   return 'The reports backend is unavailable. If you run the MSI demo, start the IILAS launcher and wait for SERVICES CONNECTED. Then run the report again.';
  }
  return e instanceof Error?e.message.slice(0,400):'Statistics unavailable. Run the report again.';
 };
 return {
  getSnapshot:()=>state,
  setIdentity(next){if(closed)return;if(JSON.stringify(who)===JSON.stringify(next))return;retire();who=next;drafts.clear();loads.clear();selectedByTab.clear();emit(initial());},
  setTab(tab){if(!['overview','inventory','logistics','ai'].includes(tab))throw Error('Unknown report area.');if(closed)return;const overview=retire();let preset=state.selectedPreset;if(tab!=='overview'&&STATISTICS_PRESETS[preset]?.tab!==tab){preset=selectedByTab.get(tab)??allowed().find(k=>STATISTICS_PRESETS[k].tab===tab)??'';if(!preset)throw Error('This report area is unavailable for your role.');}const draft=preset?(drafts.get(preset)??statisticsDefaultRequest(preset)):null;emit({tab,selectedPreset:preset,draft,selected:loads.get(preset)??idle(),overview});},
  setDraft(request){ensure(request?.preset);const overview=retire(),draft=structuredClone(request);drafts.set(request.preset,draft);selectedByTab.set(STATISTICS_PRESETS[request.preset].tab,request.preset);loads.set(request.preset,idle());emit({tab:STATISTICS_PRESETS[request.preset].tab,selectedPreset:request.preset,draft,selected:idle(),overview});},
  async run(){if(closed)return;let request;const overview=retire(),ticket=epoch;try{ensure(state.selectedPreset);request=validateStatisticsRequest(state.draft);}catch(e){emit({selected:{...idle(),status:'error',error:error(e)},overview});return;}
   const loading={status:'loading',request,result:null,error:''};loads.set(request.preset,loading);emit({selected:loading,overview});
   try{const result=await invoke('queryReportStatistics',request,ticket,raw=>validateReportStatistics(raw,request));if(current(ticket)){const ready={status:'ready',request,result,error:''};loads.set(request.preset,ready);emit({selected:ready});}}catch(e){if(current(ticket)&&e!==retired){const failed={status:'error',request,result:null,error:error(e)};loads.set(request.preset,failed);emit({selected:failed});}}
  },
  async refreshOverview(period){
   if(closed||!who)return;
   retire();
   const ticket=epoch,overview={},requests={},presets=overviewPresets.filter(preset=>statisticsAllowed(preset,who.role));
   let input;
   try{input=completionExact(period,['dateFrom','dateTo']);if(typeof input.dateFrom!=='string'||typeof input.dateTo!=='string')throw Error('Select both Malaysia date boundaries.');}
   catch(e){for(const preset of presets)overview[preset]={...idle(),status:'error',error:error(e)};emit({tab:'overview',selected:idle(),overview});return;}
   for(const preset of presets){
    try{
     const request=validateStatisticsRequest({preset,filters:STATISTICS_PRESETS[preset].currentState?{}:input,interval:'day'});
     overview[preset]={...idle(),status:'loading',request};
     requests[preset]=request;
    }catch(e){requests[preset]=null;overview[preset]={...idle(),status:'error',error:error(e)};}
   }
   emit({tab:'overview',selected:idle(),overview});
   if(!presets.length)return;
   try{
    const complete=await invoke('queryReportOverview',input,ticket,raw=>validateOverview(raw,requests));
    if(current(ticket))emit({overview:complete});
   }catch(e){
    if(current(ticket)&&e!==retired){
     const failed=Object.fromEntries(presets.map(preset=>[preset,{status:'error',request:requests[preset],result:null,error:error(e)}]));
     emit({overview:failed});
    }
   }
  },
  dispose(){retire();closed=true;who=null;},
 };
}
