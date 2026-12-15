import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

export const FILE = '.flaky-ledger.json';
export const HISTORY_CAP = 20;
export class UsageError extends Error {}

export function today() {
  if (process.env.FLAKY_LEDGER_TODAY) return process.env.FLAKY_LEDGER_TODAY;
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function addDays(date, n) {
  const d = new Date(date + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// '30d' | 'YYYY-MM-DD' | 'never' -> date string or null
export function parseExpires(spec, now = today()) {
  if (spec === 'never') return null;
  let m = /^(\d+)d$/.exec(spec);
  if (m) return addDays(now, +m[1]);
  m = /^\d{4}-\d{2}-\d{2}$/.exec(spec);
  if (m && !isNaN(new Date(spec + 'T00:00:00Z'))) return spec;
  throw new UsageError(`invalid --expires "${spec}" (use 30d, YYYY-MM-DD or never)`);
}

export const isExpired = (e, now = today()) => !!e.expires && e.expires < now;

export function findLedger(cwd = process.cwd()) {
  for (let d = resolve(cwd); ; d = dirname(d)) {
    if (existsSync(join(d, FILE))) return join(d, FILE);
    if (dirname(d) === d) return null;
  }
}

export function loadLedger(path) {
  const empty = { version: 1, tests: {}, history: {} };
  if (!path || !existsSync(path)) return empty;
  const l = JSON.parse(readFileSync(path, 'utf8'));
  return { version: 1, tests: l.tests ?? {}, history: l.history ?? {} };
}

export function saveLedger(path, ledger) {
  writeFileSync(path, JSON.stringify(ledger, null, 2) + '\n');
}
