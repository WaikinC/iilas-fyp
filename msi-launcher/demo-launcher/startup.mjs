export const hostedServices = ['chain', 'stock', 'delivery', 'api', 'tunnel'];

export async function runStartup({services, report=()=>{}, checkOnly=false, recoverChain=false, target, checkAll=false}) {
 if (target && !hostedServices.includes(target)) throw Error('Unknown service');
 if (checkAll && !checkOnly) throw Error('Full status requires check-only mode');
 const started = [];
 let blockedAt;
 for (const name of target ? [target] : hostedServices) {
  let status;
  try { status = await services[name].inspect(); } catch { status = {state:'blocked'}; }
  if (status.state === 'ready') {
   report(name, 'Ready');
   continue;
  }
  if (checkAll) {
   blockedAt ??= name;
   report(name, status.state === 'absent' ? 'Stopped' : 'Needs attention');
   continue;
  }
  if ((name === 'chain' && !recoverChain) || status.state !== 'absent' || checkOnly) {
   report(name, name === 'chain' ? 'Blockchain recovery needed' : 'Needs attention');
   return {servicesReady:false, blockedAt:name, started};
  }
  report(name, 'Starting');
  try {
   await services[name].start();
   const after = await services[name].inspect();
   if (after.state !== 'ready') throw Error('Not ready');
   started.push(name);
   report(name, 'Ready');
  } catch (error) {
   report(name, error.code === 'IILAS_LOW_RAM' ? 'Needs more available RAM' : 'Needs attention');
   return {servicesReady:false, blockedAt:name, started};
  }
 }
 return blockedAt ? {servicesReady:false, blockedAt, started} : {servicesReady:true, started};
}
