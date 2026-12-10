import {ensureLocalParcel} from './parcel-local.mjs';

const labels = {research:'Parcel photo AI', emulators:'Local parcel services', app:'Local parcel app'};
export const parcelServices = Object.keys(labels);

export async function withParcelStartup({
 binding, baseResult, checkOnly=false, report=()=>{}, ensure=ensureLocalParcel, target, checkAll=false
}) {
 if (!binding.parcelTest && !target) return baseResult;
 if (!baseResult.servicesReady && !checkAll && !target) return baseResult;
 const localParcelUrl = 'http://127.0.0.1:5173/';
 try {
  const descriptor = binding.parcelTest;
  if (!descriptor || typeof descriptor.configPath !== 'string' ||
      !/^[a-f0-9]{64}$/.test(descriptor.configSha256) ||
      Object.keys(descriptor).some(key => !['configPath','configSha256'].includes(key))) {
   throw Error('Parcel configuration changed.');
  }
  const parcel = await ensure({...descriptor, checkOnly, target, checkAll, report:(role,status)=>{
   if (!Object.hasOwn(labels, role)) throw Error('Parcel service changed.');
   report(labels[role], status);
  }});
  if (!parcel || typeof parcel.ready !== 'boolean') throw Error('Parcel readiness changed.');
  const servicesReady = (Boolean(target) || baseResult.servicesReady) && parcel.ready;
  const blockedAt = (target ? null : baseResult.blockedAt) ?? (parcel.ready ? null : 'parcel');
  return {...baseResult, servicesReady, blockedAt, parcel, localParcelUrl};
 } catch {
  report(labels[target] ?? 'Local parcel testing', 'Needs attention');
  return {...baseResult, servicesReady:false, blockedAt:(!target && baseResult.blockedAt) || 'parcel',
   parcel:{ready:false, blockedAt:'settings'}, localParcelUrl};
 }
}
