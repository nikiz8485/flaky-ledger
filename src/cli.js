import { readFileSync } from 'node:fs';
import { UsageError } from './ledger.js';
import * as c from './commands.js';

const HELP = `flaky-ledger - repo-local memory of known flaky tests

Usage:
  flaky-ledger ingest <junit.xml...> [--commit <sha>]
  flaky-ledger mark <test id> --reason <text> [--expires 30d|YYYY-MM-DD|never]
  flaky-ledger unmark <test id>
  flaky-ledger list [--json]
  flaky-ledger prune
  flaky-ledger check <junit.xml...> [--json]
  flaky-ledger hook            (Claude Code PostToolUse hook, reads JSON on stdin)

Ledger file: .flaky-ledger.json (found by walking up from the current directory).
Exit codes: 0 ok, 1 unknown failures / not found, 2 usage or parse error.`;

const VALUE_FLAGS = new Set(['--commit', '--reason', '--expires']);

function parseArgs(argv) {
  const pos = [], opt = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (VALUE_FLAGS.has(a)) {
      if (i + 1 >= argv.length) throw new UsageError(`${a} needs a value`);
      opt[a.slice(2)] = argv[++i];
    } else if (a === '--json') opt.json = true;
    else if (a.startsWith('--')) throw new UsageError(`unknown option ${a}`);
    else pos.push(a);
  }
  return { pos, opt };
}

export function main(argv) {
  const out = (s) => process.stdout.write(s + '\n');
  const [cmd, ...rest] = argv;
  if (cmd === 'hook') {
    let s = '';
    try { s = readFileSync(0, 'utf8'); } catch {}
    const o = c.hookOutput(s);
    if (o) out(o);
    return 0;
  }
  try {
    if (!cmd || cmd === '--help' || cmd === '-h' || cmd === 'help') { out(HELP); return cmd ? 0 : 2; }
    if (cmd === '--version' || cmd === '-v') {
      out(JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version);
      return 0;
    }
    const { pos, opt } = parseArgs(rest);
    switch (cmd) {
      case 'ingest': return c.ingest(pos, opt, out);
      case 'mark': return c.mark(pos[0], opt, out);
      case 'unmark': return c.unmark(pos[0], out);
      case 'list': return c.list(opt, out);
      case 'prune': return c.prune(out);
      case 'check': return c.check(pos, opt, out);
      default: throw new UsageError(`unknown command "${cmd}"`);
    }
  } catch (e) {
    process.stderr.write(`flaky-ledger: ${e.message}\n`);
    return 2;
  }
}
