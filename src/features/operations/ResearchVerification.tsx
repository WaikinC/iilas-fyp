import type {ReactNode} from 'react';
import IntegrityVerification from './IntegrityVerification';
import {useOperationPage} from './operationsData';
import EvidenceFileComparison from './EvidenceFileComparison';
import type {DataRecord} from './Operations';
import type {Membership} from '../workspace/WorkspaceGate';
const value=(r:DataRecord,k:string)=>String(r[k]??'');
export default function ResearchVerification({member,evidence,evidenceReady=true,evidencePager}:{member:Membership;evidence:DataRecord[];evidenceReady?:boolean;evidencePager?:ReactNode}){
  const predictionPage=useOperationPage('predictions',member.workspaceId,0),movementPage=useOperationPage('stockMovements',member.workspaceId,0),registrationPage=useOperationPage('verificationRecords',member.workspaceId,0);
  const predictions=predictionPage.rows,movements=movementPage.rows,verifications=registrationPage.rows;
  const verificationEvidence=evidence.filter(e=>!predictions.some(p=>p.kind==='parcel'&&p.recordId===e.id&&(['evaluationKind','evaluationManifestSha256','evaluationOnly','runtimeMode'].some(key=>Object.hasOwn(p,key))||p.acceptanceSha256===null)));
  return <>
    <IntegrityVerification member={member} movements={movements} evidence={verificationEvidence} candidatePager={kind=>kind==='inventory'?<ActionPager page={movementPage} label="movement candidates"/>:evidencePager}/>
    <section className="module-card operations-card"><h2>Previously recorded registrations</h2><p>Historical registrations retain their original digest and chain receipt. Run a new retained check above to observe the current source and local chain.</p>
      <ActionPager page={registrationPage} label="registration history"/>
      {verifications.map(v=><article key={v.id}><b>{value(v,'kind')} · {value(v,'status')}</b><code className="invitation-code">{value(v,'digest')}</code><small>Chain {value(v,'chainId')} · Transaction {value(v,'transactionHash')}</small></article>)}
      <EvidenceFileComparison evidence={evidence} ready={evidenceReady}/>
    </section>
  </>;
}

function ActionPager({page,label}:{page:ReturnType<typeof useOperationPage>;label:string}){return <div className="integrity-actions">{page.error&&<p role="alert">{label} unavailable.</p>}<button type="button" disabled={page.loading||!page.page} onClick={page.newer}>Previous {label}</button><button type="button" disabled={page.loading||page.rows.length<20} onClick={page.older}>Next {label}</button><small>Page {page.page+1}; up to20 records. {page.loading?"Loading…":"Other pages are not included."}</small></div>;}
