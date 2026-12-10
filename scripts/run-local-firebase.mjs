import {spawn} from 'node:child_process';
import {mkdtemp, realpath, rm} from 'node:fs/promises';
import {createConnection} from 'node:net';
import {tmpdir} from 'node:os';
import {basename, dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {getDemoEndpoints, LOCAL_DEMO_ENVIRONMENT} from '../lib/demoEnvironment.js';

const [mode, ...extra] = process.argv.slice(2);
if (extra.length || mode !== 'start') {
  throw Error('Use start to launch the local Firebase emulators.');
}

const root = fileURLToPath(new URL('../', import.meta.url));
const project = LOCAL_DEMO_ENVIRONMENT.projectId;
const endpoints = getDemoEndpoints(LOCAL_DEMO_ENVIRONMENT).emulators;
const services = ['auth', 'firestore', 'functions', 'storage'];
const inherited = new Set([
  'APPDATA', 'COMSPEC', 'HOME', 'HOMEDRIVE', 'HOMEPATH', 'JAVA_HOME',
  'LANG', 'LC_ALL', 'LOCALAPPDATA', 'OS', 'PATH', 'PATHEXT', 'PROGRAMFILES',
  'PROGRAMFILES(X86)', 'SYSTEMDRIVE', 'SYSTEMROOT', 'TEMP', 'TMP', 'TMPDIR',
  'USERPROFILE', 'WINDIR',
]);

function isFree({host, port}) {
  return new Promise(resolve => {
    const socket = createConnection({host, port});
    socket.setTimeout(1000);
    socket.once('connect', () => { socket.destroy(); resolve(false); });
    socket.once('timeout', () => { socket.destroy(); resolve(false); });
    socket.once('error', error => resolve(error.code === 'ECONNREFUSED'));
  });
}
const free = await Promise.all(services.map(service => isFree(endpoints[service])));
if (free.includes(false)) {
  throw Error('The local Firebase ports are in use. Stop the existing local emulator stack before starting a new one.');
}

// The Firebase CLI can log subprocess environment details. Supply tool paths and the local
// project explicitly, and give its CLI a fresh configuration with no cached login.
const temp = await realpath(tmpdir());
const prefix = 'iilas-firebase-local-';
const cliConfig = await mkdtemp(join(temp, prefix));
const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => inherited.has(name.toUpperCase())));
Object.assign(env, {
  XDG_CONFIG_HOME: cliConfig,
  GCLOUD_PROJECT: project,
  GOOGLE_CLOUD_PROJECT: project,
  IILAS_FYP_COMPLETION_MODE: 'local-demo',
  IILAS_BOOTSTRAP_ADMIN_EMAIL: 'choongkin6@gmail.com',
});

function runNode(args) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, {cwd:root, env, stdio:'inherit', windowsHide:true});
    child.once('error', reject);
    child.once('close', status => resolve(status ?? 1));
  });
}

try {
  const prepared = await runNode(['scripts/prepare-functions.mjs']);
  if (prepared !== 0) {
    process.exitCode = prepared;
  } else {
    const cli = fileURLToPath(new URL('../node_modules/firebase-tools/lib/bin/firebase.js', import.meta.url));
    process.exitCode = await runNode([cli, 'emulators:start', '--non-interactive', '--project', project, '--only', services.join(',')]);
  }
} finally {
  const owned = await realpath(cliConfig);
  if (dirname(owned) === temp && basename(owned).startsWith(prefix)) {
    await rm(owned, {recursive:true, force:true, maxRetries:2, retryDelay:100});
  }
}
