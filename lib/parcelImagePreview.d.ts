export const maxParcelImageBytes:number;
export type ParcelImageDescriptor={id:string;path:string;contentType:string;bytes:number;fileName:string;sha256:string;version:number};
export function parcelImageDescriptor(record:Record<string,unknown>,context:{scopeId:string;shipmentId:string;stage:string}):ParcelImageDescriptor|null;
export function loadParcelImage(descriptor:ParcelImageDescriptor,options:{download:(record:{id:string;path:string})=>Promise<Blob>;isCurrent:()=>boolean;signal:AbortSignal}):Promise<Blob>;

