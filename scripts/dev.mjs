// npm run dev: coordinator + two owner nodes + web app. Ctrl+C stops everything.
import { spawn } from 'node:child_process';

const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const PROCS = [
  ['coordinator', '\x1b[36m', ['run', 'dev', '--workspace', 'services/coordinator'], {}],
  ['owner:health', '\x1b[32m', ['run', 'dev', '--workspace', 'services/resource-owner'], { OWNER_WORKSPACE: 'healthcare', OWNER_PORT: '8790' }],
  ['owner:finance', '\x1b[33m', ['run', 'dev', '--workspace', 'services/resource-owner'], { OWNER_WORKSPACE: 'finance', OWNER_PORT: '8791' }],
  ['web', '\x1b[35m', ['run', 'dev', '--workspace', 'frontend'], {}],
];

const children = PROCS.map(([name, color, args, env]) => {
  const child = spawn(npm, args, { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, ...env } });
  const prefix = `${color}[${name}]\x1b[0m `.padEnd(26);
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (buf) => buf.toString().split('\n').filter((l) => l.trim()).forEach((l) => process.stdout.write(prefix + l + '\n')));
  child.on('exit', (code) => {
    process.stdout.write(`${prefix}exited (${code})\n`);
    stop();
  });
  return child;
});

let stopping = false;
function stop() {
  if (stopping) return;
  stopping = true;
  for (const c of children) if (!c.killed) c.kill('SIGTERM');
  setTimeout(() => process.exit(0), 300);
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
