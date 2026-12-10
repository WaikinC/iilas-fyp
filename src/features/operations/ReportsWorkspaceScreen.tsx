import type {DataRecord} from './Operations';
import {useContext,useLayoutEffect,useRef,useState,type FormEvent} from 'react';
import {REPORT_RESOURCES} from '../../../lib/reporting';
import {statisticsSourceRequest,type StatisticsRequest} from '../../../lib/reportStatistics';
import {workspaceCommand} from '../../../lib/workspace';
import type {Membership} from '../workspace/WorkspaceGate';
import {VerificationNavigation} from './reporting/VerificationNavigation';
import ReportExplorer from './ReportExplorer';
import ResearchVerification from './ResearchVerification';
import ReportsDashboard from './reporting/ReportsDashboard';
import {useOperationPage,OperationPager} from './operationsData';
export default function ReportsWorkspace(props:{member:Membership}){const m=props.member;if(!m.active||m.status!=='Approved'||m.role==='Customer')return <p role="alert">Reports are unavailable for this account.</p>;return <ReportsBody key={`${m.uid}:${m.workspaceId}:${m.role}:${m.version}`} {...props}/>;}
function ReportsBody({member}:{member:Membership}){
 const choices=Object.entries(REPORT_RESOURCES).filter(([,c])=>c.roles.includes(member.role)),[resource,setResource]=useState(choices[0]?.[0]??''),[verificationOpen,setVerificationOpen]=useState(false),[reviews,setReviews]=useState(false),[detail,setDetail]=useState(false),[seed,setSeed]=useState<{revision:number;filters:Record<string,string>}|undefined>();
 const navigation=useContext(VerificationNavigation);
 const sourceSection=useRef<HTMLElement>(null);
 useLayoutEffect(()=>{
  if(!seed)return;
  const section=sourceSection.current;
  section?.focus({preventScroll:true});
  section?.scrollIntoView({block:'start'});
 },[seed]);

 function source(request:StatisticsRequest){const next=statisticsSourceRequest(request);setResource(next.resource);setSeed(old=>({revision:(old?.revision??0)+1,filters:next.filters}));setDetail(true);}
 return <div className="operations-page reports-workspace"><header className="page-heading"><div><h1>Reports &amp; Statistics</h1><p>Inventory and logistics at a glance.</p></div></header><ReportsDashboard identity={member} execute={workspaceCommand} onOpenSource={source} verificationOpen={verificationOpen||Boolean(navigation?.source)} onVerificationChange={setVerificationOpen} verificationPanel={member.role!=='Driver'?<VerificationPanel member={member}/>:undefined}/>
 <div hidden={verificationOpen||Boolean(navigation?.source)}><section ref={sourceSection} className="reports-records" aria-label="Detailed records and CSV" tabIndex={-1} style={{scrollMarginTop:"5rem"}}><button aria-expanded={detail} onClick={()=>setDetail(v=>!v)}>{detail?'Hide':'Open'} detailed records &amp; CSV</button><div hidden={!detail}><label>Report resource<select aria-label="Report resource" value={resource} onChange={e=>{setResource(e.target.value);setSeed(undefined);}}>{choices.map(([key,c])=><option key={key} value={key}>{c.group} · {c.label}</option>)}</select></label>{resource&&<ReportExplorer member={member} resource={resource} active={detail} seed={seed}/>}</div></section>
 {['Admin','Manager'].includes(member.role)&&<section className="reports-tool-section"><button aria-expanded={reviews} onClick={()=>setReviews(v=>!v)}>{reviews?'Hide':'Open'} stock adjustment &amp; correction reviews</button>{reviews&&<AdjustmentReviews member={member}/>}</section>}
 </div></div>;
}
function VerificationPanel({member}:{member:Membership}){const evidence=useOperationPage('evidence',member.workspaceId,0);return <ResearchVerification member={member} evidence={evidence.rows} evidenceReady={!evidence.loading&&!evidence.error} evidencePager={<OperationPager page={evidence} label="evidence candidates"/>}/>;}
function AdjustmentReviews({member}:{member:Membership}){const [revision,setRevision]=useState(0),page=useOperationPage('approvals',member.workspaceId,revision),[error,setError]=useState(''),[busy,setBusy]=useState(false);async function review(event:FormEvent<HTMLFormElement>,r:DataRecord){event.preventDefault();setBusy(true);setError('');const input=Object.fromEntries(new FormData(event.currentTarget));try{await workspaceCommand('approval',{id:r.id,version:r.version,...input});setRevision(v=>v+1);}catch(e){setError(e instanceof Error?e.message:'Review unavailable. Refresh the retained decision before retrying.');}finally{setBusy(false);}}return <section className="module-card operations-card"><h2>Stock adjustment &amp; correction approvals</h2>{(error||page.error)&&<p role="alert" className="error">{error||page.error}</p>}{page.loading&&<p role="status">Loading approval page…</p>}{!page.loading&&!page.error&&!page.rows.length&&<p>No approvals in this page.</p>}{page.rows.map(r=><article className="operations-row" key={r.id}><b>{String(r.kind)} · {String(r.status)}</b><p>Requested by {String(r.requestedBy)} · Original movement {String(r.correctionOf??'Not a correction')}</p><p>Quantity {String((r.input as {quantity?:unknown})?.quantity??'Unknown')} · Reason {String((r.input as {reason?:unknown})?.reason??'Unknown')}</p>{r.status==='Pending'&&(r.requestedBy===member.uid?<p>A different manager must review your request.</p>:<form className="operations-form" onSubmit={e=>void review(e,r)}><label>{r.kind==='Correction'?'Correction':'Adjustment'} review notes<input name="notes" minLength={3} maxLength={240} required/></label><label>Review decision<select name="decision"><option>Approve</option><option>Reject</option></select></label><button disabled={busy}>Record {r.kind==='Correction'?'correction':'adjustment'} review</button></form>)}</article>)}<OperationPager page={page} label="approvals"/></section>;}

