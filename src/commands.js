import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { parseJunit } from './junit.js';
import { HISTORY_CAP, UsageError, addDays, findLedger, isExpired, loadLedger, parseExpires, saveLedger, today, FILE } from './ledger.js';
import { join } from 'node:path';

function readResults(files) {
  if (!files.length) throw new UsageError('no JUnit XML files given');
  const res = [];
  for (const f of files) {
    let xml;
    try { xml = readFileSync(f, 'utf8'); } catch (e) { throw new UsageError(`cannot read ${f}: ${e.code ?? e.message}`); }
    try { res.push(...parseJunit(xml)); } catch (e) { throw new UsageError(`${f}: ${e.message}`); }
  }
  return res;
}

const ledgerPath = () => findLedger() ?? join(process.cwd(), FILE);

function gitHead() {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() || null;
  } catch { return null; }
}

export function ingest(files, { commit }, out) {
  const results = readResults(files);
  const path = ledgerPath();
  const ledger = loadLedger(path);
  const now = today();
  commit = commit ?? gitHead();
  const failedNow = new Set(results.filter((r) => r.outcome === 'fail').map((r) => r.id));
  const detected = [];
  for (const { id, outcome } of results) {
    const entry = ledger.tests[id];
    if (entry) {
      entry[outcome === 'pass' ? 'passes' : 'fails']++;
      if (outcome === 'fail') entry.lastFail = now;
    }
    // history only for tests that failed now or before
    if (!ledger.history[id] && !failedNow.has(id)) continue;
    const h = (ledger.history[id] ??= []);
    if (commit && h.some((e) => e.commit === commit && e.outcome === outcome)) continue;
    h.push({ commit, outcome, date: now });
    if (h.length > HISTORY_CAP) h.splice(0, h.length - HISTORY_CAP);
    const cur = ledger.tests[id];
    if (commit && (!cur || isExpired(cur, now))) {
      const same = h.filter((e) => e.commit === commit);
      if (same.some((e) => e.outcome === 'pass') && same.some((e) => e.outcome === 'fail')) {
        ledger.tests[id] = {
          reason: `passed and failed on commit ${commit.slice(0, 8)}`, added: now, expires: addDays(now, 30),
          source: 'detected', passes: h.filter((e) => e.outcome === 'pass').length,
          fails: h.filter((e) => e.outcome === 'fail').length, lastFail: now,
        };
        detected.push(id);
      }
    }
  }
  saveLedger(path, ledger);
  out(`ingested ${results.length} results from ${files.length} file(s)`);
  if (detected.length) { out('newly detected flaky:'); detected.forEach((d) => out(`  ${d}`)); }
  else out('no new flaky tests detected');
  return 0;
}

export function mark(id, { reason, expires }, out) {
  if (!id) throw new UsageError('usage: mark <test id> --reason <text> [--expires 30d|YYYY-MM-DD|never]');
  if (!reason) throw new UsageError('--reason is required');
  const path = ledgerPath();
  const ledger = loadLedger(path);
  const now = today();
  const old = ledger.tests[id];
  ledger.tests[id] = { reason, added: now, expires: parseExpires(expires ?? '30d', now), source: 'manual',
    passes: old?.passes ?? 0, fails: old?.fails ?? 0, lastFail: old?.lastFail ?? null };
  saveLedger(path, ledger);
  out(`marked flaky: ${id} (expires ${ledger.tests[id].expires ?? 'never'})`);
  return 0;
}

export function unmark(id, out) {
  if (!id) throw new UsageError('usage: unmark <test id>');
  const path = ledgerPath();
  const ledger = loadLedger(path);
  if (!ledger.tests[id]) { out(`not in ledger: ${id}`); return 1; }
  delete ledger.tests[id];
  saveLedger(path, ledger);
  out(`unmarked: ${id}`);
  return 0;
}

export function list({ json }, out) {
  const ledger = loadLedger(findLedger());
  const now = today();
  const rows = Object.entries(ledger.tests).map(([id, e]) => ({ id, ...e, expired: isExpired(e, now) }));
  if (json) { out(JSON.stringify(rows, null, 2)); return 0; }
  if (!rows.length) { out('no flaky tests in ledger'); return 0; }
  for (const r of rows) {
    out(`${r.id}\n  ${r.expired ? 'EXPIRED ' + r.expires : 'expires ' + (r.expires ?? 'never')}, ${r.source}, ${r.passes} pass / ${r.fails} fail, last fail ${r.lastFail ?? '-'}\n  ${r.reason}`);
  }
  return 0;
}

export function prune(out) {
  const path = ledgerPath();
  const ledger = loadLedger(path);
  const gone = Object.keys(ledger.tests).filter((id) => isExpired(ledger.tests[id]));
  gone.forEach((id) => delete ledger.tests[id]);
  saveLedger(path, ledger);
  out(gone.length ? `pruned ${gone.length}:\n${gone.map((g) => '  ' + g).join('\n')}` : 'nothing to prune');
  return 0;
}

export function check(files, { json }, out) {
  const results = readResults(files);
  const ledger = loadLedger(findLedger());
  const failing = [...new Set(results.filter((r) => r.outcome === 'fail').map((r) => r.id))];
  const known = failing.filter((id) => ledger.tests[id] && !isExpired(ledger.tests[id]));
  const unknown = failing.filter((id) => !known.includes(id));
  if (json) out(JSON.stringify({ ok: !unknown.length, knownFlaky: known, unknownFailures: unknown }, null, 2));
  else {
    known.forEach((id) => out(`known flaky, ignored: ${id}`));
    if (unknown.length) { out('unknown failures:'); unknown.forEach((id) => out(`  ${id}`)); }
    else out(`ok: ${failing.length} failing test(s), all known flaky`);
  }
  return unknown.length ? 1 : 0;
}

// Never throws; returns the hook JSON string or ''.
export function hookOutput(stdin) {
  try {
    const input = JSON.parse(stdin);
    const r = input.tool_response;
    const text = typeof r === 'string' ? r
      : r && typeof r === 'object' ? [r.stdout, r.stderr, r.output, r.content].filter((x) => typeof x === 'string').join('\n') : '';
    // Stay silent on green runs: a passing flaky test needs no warning.
    if (!text || !/fail|error|✗|✕|×/i.test(text)) return '';
    const path = findLedger(typeof input.cwd === 'string' ? input.cwd : process.cwd());
    if (!path) return '';
    const now = today();
    const hits = Object.entries(loadLedger(path).tests).filter(([id, e]) => {
      if (isExpired(e, now)) return false;
      const name = id.includes('::') ? id.slice(id.lastIndexOf('::') + 2) : id;
      return text.includes(id) || (name.length >= 4 && text.includes(name));
    });
    if (!hits.length) return '';
    const lines = hits.slice(0, 10).map(([id, e]) => `- ${id}: ${e.reason} (since ${e.added})`);
    return JSON.stringify({ hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext:
      `flaky-ledger: the command output mentions tests that are recorded as known flaky:\n${lines.join('\n')}\n` +
      'Do not change code to fix these failures unless the user asks. Rerun at most once.' } });
  } catch { return ''; }
}
