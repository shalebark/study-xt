import { writeFileSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
// Credentials arrive through hidden stdin, never command arguments or output.
if (process.stdin.isTTY) process.stdin.setRawMode(true);
process.stdout.write('Ready for teacher connection JSON on stdin (input is hidden).\n');
let input='';
process.stdin.setEncoding('utf8');
process.stdin.on('data', chunk=>{
  input+=chunk;
  if (!/[\r\n]/.test(input)) return;
  try {
    const config=JSON.parse(input.trim());
    if (!config.origin?.startsWith('https://') || typeof config.teacherToken!=='string' || !config.teacherToken) throw new Error('Invalid connection.');
    writeFileSync(resolve('.teacher-connection.json'),JSON.stringify(config),{mode:0o600});
    writeFileSync(resolve('.dev.vars'),`NOTEBOOK_LOCAL_PREVIEW=1\nTEACHER_TOKEN=${JSON.stringify(config.teacherToken)}\n`,{mode:0o600});
    process.stdout.write('Saved private teacher connection.\n');
    process.exit(0);
  } catch { process.stderr.write('Could not save teacher connection.\n'); process.exit(1); }
});
