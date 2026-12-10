import {LOCAL_EVALUATION_IDENTITY} from './parcelLocalEvaluation.mjs';

const ACTIONS=new Set(['startParcelAnalysis','resolveParcelAnalysis','cleanupParcelAnalysis','reviewParcelAnalysis']);
export const sparkParcelPhotoAction=action=>ACTIONS.has(action);
let service;
export function installSparkParcelService(profile,bindings){
 if(service)throw Error('The Spark parcel service is already bound.');
 const fields=['IILAS_PARCEL_SERVICE_URL','IILAS_PARCEL_SERVICE_TOKEN','IILAS_PARCEL_SERVICE_MANIFEST_SHA256'];
 if(!fields.some(key=>Object.hasOwn(bindings,key)))return null;
 const [origin,token,manifest]=fields.map(key=>bindings[key]);
 if(!['spark-msi','spark-loopback-test'].includes(profile.mode)||profile.projectId!=='fyp-inventory-and-logistics'
  ||typeof origin!=='string'||!/^http:\/\/127\.0\.0\.1:[1-9][0-9]{0,4}$/.test(origin)||!new URL(origin).port||Number(new URL(origin).port)>65535
  ||typeof token!=='string'||!/^[!-~]{24,512}$/.test(token)||typeof manifest!=='string'||!/^[0-9a-f]{64}$/.test(manifest)){
   throw Error('Invalid pinned Spark parcel service bindings.');
 }
 service=Object.freeze({origin,token,manifest});
 return service;
}
export const sparkParcelService=()=>service;
export function selectParcelSparkModel(){
 if(!service)return null;
 const {bindings,contract}=LOCAL_EVALUATION_IDENTITY;
 return {model:'MobileNetV2',...bindings,acceptanceSha256:null,preprocessing:contract.preprocessing,contrast:contract.contrast,classOrder:['Normal','Damaged'],evaluationKind:'local-experimental',evaluationManifestSha256:service.manifest};
}
export function assertParcelSparkModel(model){
 if(model===null)return;
 const expected=selectParcelSparkModel();
 if(!expected||!model||Object.keys(model).length!==Object.keys(expected).length
  ||!Object.entries(expected).every(([key,value])=>Array.isArray(value)?Array.isArray(model[key])&&model[key].length===value.length&&value.every((item,index)=>model[key][index]===item):Object.hasOwn(model,key)&&model[key]===value)){
   throw Object.assign(Error('Experimental parcel analysis is unavailable.'),{code:'unavailable'});
 }
}
