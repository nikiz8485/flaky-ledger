import test from 'node:test';
import assert from 'node:assert/strict';
import { run, tmp, fx, ledger, writeLedger, entry } from './helpers.js';
import { parseExpires } from '../src/ledger.js';

test('parseExpires', () => {
  assert.equal(parseExpires('30d', '2026-12-15'), '2027-01-14');
  assert.equal(parseExpires('2027-02-01'), '2027-02-01');
  assert.equal(parseExpires('never'), null);
  assert.throws(() => parseExpires('soon'));
});

test('ingest detects same-commit pass+fail', () => {
  const d = tmp();
  run(d, ['ingest', fx('fail.xml'), '--commit', 'c1']);
  const r = run(d, ['ingest', fx('pass.xml'), '--commit', 'c1']);
  assert.equal(r.code, 0);
  assert.match(r.out, /newly detected flaky:[\s\S]*net\.Client::test_retry_backoff/);
  const e = ledger(d).tests['net.Client::test_retry_backoff'];
  assert.equal(e.source, 'detected');
  assert.equal(e.expires, '2027-01-14');
});

test('no detection across different commits', () => {
  const d = tmp();
  run(d, ['ingest', fx('fail.xml'), '--commit', 'c1']);
  const r = run(d, ['ingest', fx('pass.xml'), '--commit', 'c2']);
  assert.match(r.out, /no new flaky/);
  assert.deepEqual(ledger(d).tests, {});
});

test('history only for tests that failed, capped at 20', () => {
  const d = tmp();
  for (let i = 0; i < 25; i++) run(d, ['ingest', fx(i % 2 ? 'pass.xml' : 'fail.xml'), '--commit', `c${i}`]);
  const h = ledger(d).history;
  assert.equal(h['net.Client::test_retry_backoff'].length, 20);
  assert.equal(h['net.Client::test_retry_backoff'].at(-1).commit, 'c24');
  const d2 = tmp();
  run(d2, ['ingest', fx('pass.xml'), '--commit', 'c1']);
  assert.deepEqual(ledger(d2).history, {});
});

test('mark, list, unmark', () => {
  const d = tmp();
  assert.equal(run(d, ['mark', 'a::b_test', '--reason', 'slow']).code, 0);
  assert.equal(ledger(d).tests['a::b_test'].expires, '2027-01-14');
  assert.equal(run(d, ['mark', 'x::never_test', '--reason', 'r', '--expires', 'never']).code, 0);
  assert.equal(ledger(d).tests['x::never_test'].expires, null);
  assert.equal(run(d, ['mark', 'a::b', '--reason', 'r', '--expires', 'bad']).code, 2);
  assert.equal(run(d, ['mark', 'a::b']).code, 2);
  assert.equal(JSON.parse(run(d, ['list', '--json']).out).length, 2);
  assert.equal(run(d, ['unmark', 'a::b_test']).code, 0);
  assert.equal(run(d, ['unmark', 'a::b_test']).code, 1);
});

test('list shows expired, prune removes them', () => {
  const d = tmp();
  writeLedger(d, { 'old::t_old': entry({ expires: '2026-01-01' }), 'new::t_new': entry() });
  assert.match(run(d, ['list']).out, /EXPIRED 2026-01-01/);
  assert.equal(JSON.parse(run(d, ['list', '--json']).out).find((r) => r.id === 'old::t_old').expired, true);
  run(d, ['prune']);
  assert.deepEqual(Object.keys(ledger(d).tests), ['new::t_new']);
});

test('check exit codes', () => {
  const d = tmp();
  writeLedger(d, { 'net.Client::test_retry_backoff': entry() });
  let r = run(d, ['check', fx('onlyflaky.xml')]);
  assert.equal(r.code, 0);
  assert.match(r.out, /known flaky, ignored: net\.Client::test_retry_backoff/);
  r = run(d, ['check', fx('fail.xml')]);
  assert.equal(r.code, 1);
  assert.match(r.out, /app\.Core::test_real_bug/);
  assert.equal(JSON.parse(run(d, ['check', fx('fail.xml'), '--json']).out).ok, false);
  assert.equal(run(d, ['check']).code, 2);
  assert.equal(run(d, ['check', 'missing.xml']).code, 2);
  assert.equal(run(d, ['check', fx('../cli.test.js')]).code, 2);
  assert.equal(run(d, ['bogus']).code, 2);
  writeLedger(d, { 'net.Client::test_retry_backoff': entry({ expires: '2026-01-01' }) });
  assert.equal(run(d, ['check', fx('onlyflaky.xml')]).code, 1);
});

test('--version', () => {
  assert.match(run(tmp(), ['--version']).out, /^\d+\.\d+\.\d+/);
});
