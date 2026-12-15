import test from 'node:test';
import assert from 'node:assert/strict';
import { run, tmp, writeLedger, entry } from './helpers.js';

const withLedger = () => {
  const d = tmp();
  writeLedger(d, { 'net.Client::test_retry_backoff': entry({ reason: 'timing' }), 'a::abc': entry(), 'old::test_old_one': entry({ expires: '2026-01-01' }) });
  return d;
};
const payload = (d, tr) => JSON.stringify({ tool_name: 'Bash', cwd: d, tool_input: { command: 'npm test' }, tool_response: tr });

test('object tool_response, name match', () => {
  const d = withLedger();
  const r = run(tmp(), ['hook'], payload(d, { stdout: 'FAIL test_retry_backoff', stderr: '' }));
  assert.equal(r.code, 0);
  const o = JSON.parse(r.out).hookSpecificOutput;
  assert.equal(o.hookEventName, 'PostToolUse');
  assert.match(o.additionalContext, /net\.Client::test_retry_backoff: timing \(since 2026-12-01\)/);
  assert.match(o.additionalContext, /Rerun at most once/);
});

test('silent when the output shows no failure', () => {
  const r = run(tmp(), ['hook'], payload(withLedger(), { stdout: 'ok test_retry_backoff (12 ms)\n1 passed', stderr: '' }));
  assert.equal(r.code, 0);
  assert.equal(r.out, '');
});

test('string tool_response, full id match, finds ledger in parent dir', () => {
  const d = withLedger();
  const r = run(tmp(), ['hook'], JSON.stringify({ cwd: d, tool_response: 'x net.Client::test_retry_backoff failed' }));
  assert.match(r.out, /test_retry_backoff/);
});

test('short names, expired entries and unrelated output stay silent', () => {
  const d = withLedger();
  for (const t of ['abc failed', 'test_old_one failed', 'all green']) {
    const r = run(tmp(), ['hook'], payload(d, t));
    assert.equal(r.code, 0);
    assert.equal(r.out, '');
  }
});

test('no ledger, malformed stdin, missing fields: exit 0, no output', () => {
  for (const input of [payload(tmp(), 'test_retry_backoff'), 'not json', '', '{}', 'null', '{"tool_response":42}']) {
    const r = run(tmp(), ['hook'], input);
    assert.equal(r.code, 0);
    assert.equal(r.out, '');
  }
});
