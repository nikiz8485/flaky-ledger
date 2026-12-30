# flaky-ledger

A repo-local ledger of known flaky tests, a CI check that ignores them, and a Claude Code hook that tells the agent about them.

## Problem

When a test fails at random, a coding agent often tries to "fix" correct code or reruns the suite repeatedly, which costs tokens and can break working code. CI quarantine services exist (Datadog, Trunk), but they are paid and keep no memory the agent can see inside the repo. flaky-ledger keeps that memory in a committed JSON file. When the output of a Bash command mentions a known flaky test, the hook adds a note to the agent's context.

Zero dependencies, Node 20 or newer.

## Install

CLI, no install needed:

```
npx -y github:nikiz8485/flaky-ledger#v0.1.1 --help
```

Claude Code plugin, via the marketplace in this repository:

```
/plugin marketplace add nikiz8485/flaky-ledger
/plugin install flaky-ledger@flaky-ledger
```

The plugin registers a PostToolUse hook for the Bash tool that runs `node ${CLAUDE_PLUGIN_ROOT}/bin/flaky-ledger.js hook`.

## Usage

```
flaky-ledger ingest <junit.xml...> [--commit <sha>]
flaky-ledger mark <test id> --reason <text> [--expires 30d|YYYY-MM-DD|never]
flaky-ledger unmark <test id>
flaky-ledger list [--json]
flaky-ledger prune
flaky-ledger check <junit.xml...> [--json]
flaky-ledger hook
```

- Test id is `<classname>::<name>` from the JUnit XML, or just the name when there is no classname.
- `ingest` records pass/fail per commit (default `git rev-parse HEAD`, or none outside a git repo). A test is marked flaky (`source: detected`, expires in 30 days) when the same commit has both a pass and a fail for it.
- `mark` adds an entry by hand; the default expiry is 30 days.
- `list` shows expired entries as expired; `prune` removes them.
- `check` exits 0 if every failing test is a known, non-expired flaky test, 1 if there is an unknown failure, 2 on usage or parse errors.
- `hook` reads Claude Code hook JSON on stdin. It never fails and never calls git.
- The ledger `.flaky-ledger.json` is found by walking up from the current directory. `mark`, `ingest` and `prune` create or update it. For tests, `FLAKY_LEDGER_TODAY=YYYY-MM-DD` overrides today's date.

Most runners can write JUnit XML: jest-junit, `vitest --reporter=junit`, `pytest --junitxml`, go-junit-report, cargo-nextest, Gradle, Maven.

## Example output

Real output, from a run on two small fixtures (`fail.xml`: two failing tests; `pass.xml`: the same two passing):

```
$ flaky-ledger ingest fail.xml --commit abc1234def
ingested 2 results from 1 file(s)
no new flaky tests detected

$ flaky-ledger ingest pass.xml --commit abc1234def
ingested 2 results from 1 file(s)
newly detected flaky:
  net.Client::test_retry_backoff
  app.Core::test_real_bug

$ flaky-ledger unmark app.Core::test_real_bug
unmarked: app.Core::test_real_bug

$ flaky-ledger list
net.Client::test_retry_backoff
  expires 2027-01-14, detected, 1 pass / 1 fail, last fail 2026-12-15
  passed and failed on commit abc1234d

$ flaky-ledger check fail.xml
known flaky, ignored: net.Client::test_retry_backoff
unknown failures:
  app.Core::test_real_bug
(exit 1)
```

Hook, given this stdin (one line):

```
{"tool_name":"Bash","cwd":"/work/repo","tool_input":{"command":"npm test"},"tool_response":{"stdout":"FAIL test_retry_backoff\n1 failed","stderr":""}}
```

it prints:

```
{"hookSpecificOutput":{"hookEventName":"PostToolUse","additionalContext":"flaky-ledger: the command output mentions tests that are recorded as known flaky:\n- net.Client::test_retry_backoff: passed and failed on commit abc1234d (since 2026-12-15)\nDo not change code to fix these failures unless the user asks. Rerun at most once."}}
```

When nothing matches, it prints nothing.

## Ledger format

`.flaky-ledger.json`, meant to be committed:

```json
{
  "version": 1,
  "tests": {
    "<test id>": {
      "reason": "free text",
      "added": "YYYY-MM-DD",
      "expires": "YYYY-MM-DD or null",
      "source": "manual or detected",
      "passes": 1,
      "fails": 1,
      "lastFail": "YYYY-MM-DD or null"
    }
  },
  "history": {
    "<test id>": [ { "commit": "<sha or null>", "outcome": "pass or fail", "date": "YYYY-MM-DD" } ]
  }
}
```

History keeps at most the last 20 entries per test and exists only for tests that have failed. An entry is expired when `expires` is before today; expired entries are ignored by `check` and `hook`.

## CI example

See [examples/github-actions.yml](examples/github-actions.yml): run the tests with a JUnit reporter, then `npx -y github:nikiz8485/flaky-ledger#v0.1.1 check junit.xml`. An optional `ingest` step records results; commit the updated ledger yourself.

## Limits

- Needs JUnit XML. There is no parser for other formats.
- Detection needs a pass and a fail for the same test on the same commit, so it needs a rerun on that commit. With no commit (outside git) nothing is detected.
- A pass is only recorded for tests that already have a failure in the ledger history or fail in the same `ingest` call. If a pass is ingested first and the failing rerun later in a separate call, the pass is not remembered. Ingest the failing run first, or both together.
- The hook matches plain substrings of the test name and the full id in the command output (names under 4 characters are ignored). It can miss tests that print under another name and can match unrelated text that contains the name. It stays silent unless the output also contains a failure word (fail, error, ✗, ✕, ×).
- It does not rerun tests itself.
- It is not a CI quarantine service: it does not skip tests, it only lets `check` ignore known failures.

## License

MIT
