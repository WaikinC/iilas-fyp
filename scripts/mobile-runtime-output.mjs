import {mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('..',import.meta.url));
export async function mobileEvidenceDirectory(label){
 if(!/^[a-z0-9-]{1,60}$/.test(label))throw Error('Invalid evidence label.');
 const directory=resolve(root,'outputs/android-mobile-20261026',label+'-'+randomUUID());await mkdir(directory,{recursive:true});return directory;
}
