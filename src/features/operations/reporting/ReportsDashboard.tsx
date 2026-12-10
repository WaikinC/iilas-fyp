import {useContext,useEffect,useId,useLayoutEffect,useRef,useState,type ReactNode} from 'react';
import {createReportStatisticsClient,type StatisticsClientState,type StatisticsCommandInput} from '../../../../lib/reportStatisticsClient';
import {STATISTICS_PRESETS,statisticsAllowed,statisticsDefaultRequest,type StatisticsIdentity,type StatisticsRequest,type StatisticsTab} from '../../../../lib/reportStatistics';
import ReportsTabs,{type ReportsArea} from './ReportsTabs';
import {VerificationNavigation} from './VerificationNavigation';
import ReportsOverview from './ReportsOverview';
import ReportsStatisticsPanel from './ReportsStatisticsPanel';
import {ReportsSessionContext,type ReportSession} from './ReportsSession';
import './reports.css';

const hiddenReportPresets=new Set(['expectedIncoming','vehicleStatus','driverStatus','transportPlans','fleetEvents']);
function defaultPeriod(){const {dateFrom,dateTo}=statisticsDefaultRequest('shipmentStatus').filters;return {dateFrom:dateFrom!,dateTo:dateTo!};}
export default function ReportsDashboard({identity,execute,onOpenSource,verificationOpen=false,onVerificationChange,verificationPanel}:{verificationOpen?:boolean;onVerificationChange?:(open:boolean)=>void;verificationPanel?:ReactNode;identity:StatisticsIdentity;execute:(action:string,input:StatisticsCommandInput)=>Promise<unknown>;onOpenSource:(request:StatisticsRequest)=>void}){
 const navigation=useContext(VerificationNavigation);
 const verificationSection=useRef<HTMLElement>(null);
 useLayoutEffect(()=>{
  if(!navigation?.source)return;
  verificationSection.current?.focus({preventScroll:true});
  verificationSection.current?.scrollIntoView({block:'start'});
 },[navigation?.source]);
 const current=useRef<ReportSession|null>(null),exec=useRef(execute);
 const scope=useContext(ReportsSessionContext);
 const {uid,workspaceId,role,version}=identity;
 // Drivers use fresh reads because their reports depend on current assignments.
 const slot=role!=='Driver'&&scope?.identityKey===JSON.stringify([uid,workspaceId,role,version])?scope:null;
 useEffect(()=>{exec.current=execute;},[execute]);
 const [state,setState]=useState<StatisticsClientState>(()=>slot?.read()?.client.getSnapshot()??createReportStatisticsClient({identity,execute}).getSnapshot());
 const [period,setPeriod]=useState(()=>slot?.read()?.period??defaultPeriod()),[dirty,setDirty]=useState(()=>slot?.read()?.dirty??false),prefix=useId();
 useEffect(()=>{
  const session:ReportSession=slot?.read()??{
   period:defaultPeriod(),dirty:false,started:false,onChange:null,
   client:createReportStatisticsClient({identity:{uid,workspaceId,role,version},execute:(a,i)=>exec.current(a,i),onChange:s=>session.onChange?.(s)}),
  };
  slot?.retain(session);
  current.current=session;
  session.onChange=setState;
  setState(session.client.getSnapshot());setPeriod(session.period);setDirty(session.dirty);
  queueMicrotask(()=>{
   if(current.current===session&&!session.started){session.started=true;void session.client.refreshOverview(session.period);}
  });
  return()=>{session.onChange=null;current.current=null;if(!slot)session.client.dispose();};
 },[slot,uid,workspaceId,role,version]);
 const choices=Object.keys(STATISTICS_PRESETS).filter(k=>!hiddenReportPresets.has(k)&&statisticsAllowed(k,identity.role));
 const tabs=(['overview','inventory','logistics','ai'] as StatisticsTab[]).filter(t=>t==='overview'||choices.some(k=>STATISTICS_PRESETS[k].tab===t));
 const areas:ReportsArea[]=verificationPanel?[...tabs.filter(tab=>tab!=='ai'),'verification',...tabs.filter(tab=>tab==='ai')]:tabs;
 const area:ReportsArea=verificationOpen?'verification':state.tab;
 return <><ReportsTabs value={area} choices={areas} idPrefix={prefix} onChange={next=>{onVerificationChange?.(next==='verification');if(next!=='verification'){navigation?.clear();current.current?.client.setTab(next);}}}/>
 {verificationPanel&&<section ref={verificationSection} className="reports-verification-panel" role="tabpanel" hidden={!verificationOpen} id={`${prefix}-verification-panel`} aria-labelledby={`${prefix}-verification-tab`} tabIndex={0}>{verificationOpen&&verificationPanel}</section>}
 {tabs.map(t=><section key={t} role="tabpanel" hidden={verificationOpen||state.tab!==t} id={`${prefix}-${t}-panel`} aria-labelledby={`${prefix}-${t}-tab`} tabIndex={0}>{!verificationOpen&&state.tab===t&&(t==='overview'?<ReportsOverview state={state} role={identity.role} period={period} dirty={dirty} onPeriodChange={p=>{const s=current.current;if(s){s.client.setTab('overview');s.period=p;s.dirty=true;}setPeriod(p);setDirty(true);}} onRefresh={()=>{const s=current.current;if(s){s.dirty=false;void s.client.refreshOverview(period);}setDirty(false);}} onOpenSource={onOpenSource}/>:state.draft&&<ReportsStatisticsPanel request={state.draft} load={state.selected} choices={choices.filter(k=>STATISTICS_PRESETS[k].tab===t)} onEdit={r=>current.current?.client.setDraft(r)} onRun={()=>void current.current?.client.run()} onOpenSource={onOpenSource}/>)}</section>)}
 {!verificationOpen&&<div className="reports-status-guide" aria-label="Status colour guide"><span className="reports-green">Healthy / complete</span><span className="reports-amber">Attention / pending</span><span className="reports-red">Risk / failed</span><span className="reports-blue">Active / in progress</span><span className="reports-grey">Unknown / unavailable</span></div>}</>;
}
