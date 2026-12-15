import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
export const fx = (n) => join(root, 'test/fixtures', n);
export const tmp = () => mkdtempSync(join(tmpdir(), 'fl-'));
export function run(cwd, args, input, env = {}) {
  const r = spawnSync(process.execPath, [join(root, 'bin/flaky-ledger.js'), ...args], {
    cwd, input, encoding: 'utf8', env: { ...process.env, FLAKY_LEDGER_TODAY: '2026-12-15', ...env },
  });
  return { code: r.status, out: r.stdout, err: r.stderr };
}
export const ledger = (d) => JSON.parse(readFileSync(join(d, '.flaky-ledger.json'), 'utf8'));
export const writeLedger = (d, tests) =>
  writeFileSync(join(d, '.flaky-ledger.json'), JSON.stringify({ version: 1, tests, history: {} }));
export const entry = (o = {}) => ({ reason: 'timing', added: '2026-12-01', expires: '2027-01-14', source: 'manual', passes: 0, fails: 0, lastFail: null, ...o });
export { copyFileSync };
