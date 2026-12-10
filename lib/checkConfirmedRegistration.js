export async function checkConfirmedRegistration(result,source,checks,onChecking,isCurrent) {
  const action='checkIntegrityRecord';
  if(result.state!=='Completed'||result.action!=='registerIntegrityTransaction'||!isCurrent())return result;

  const {kind,recordId}=source;
  const pending=checks.pending(action);
  if(pending&&(pending.kind!==kind||pending.recordId!==recordId)){
    throw Error('Registration saved. Finish the other saved hash check, then check this record.');
  }
  onChecking();
  try{
    return pending?await checks.retry(action):await checks.start(action,{kind,recordId});
  }catch(error){
    const message=error instanceof Error?error.message:'The hash check could not be confirmed.';
    throw Error('Registration saved. '+message,{cause:error});
  }
}

