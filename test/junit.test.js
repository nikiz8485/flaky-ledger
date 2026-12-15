import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseJunit } from '../src/junit.js';
import { fx } from './helpers.js';

test('parses suites, entities, self-closing, error vs failure, skipped', () => {
  const r = parseJunit(readFileSync(fx('a.xml'), 'utf8'));
  assert.deepEqual(r, [
    { id: 'auth.Login::logs in & out', outcome: 'pass' },
    { id: `net.Client::timeout <5s> "x" 'y'`, outcome: 'fail' },
    { id: 'net.Client::errors', outcome: 'fail' },
    { id: 'no_classname', outcome: 'pass' }, // CDATA <failure> is not a failure
    { id: 'db.Pool::connects', outcome: 'pass' },
  ]);
});

test('rejects non-JUnit input', () => {
  assert.throws(() => parseJunit('hello'));
});
