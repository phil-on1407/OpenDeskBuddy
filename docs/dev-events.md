# Developer events

Developer integration is **off by default**. This preview shows developer status in Settings → Privacy. Quit DeskBuddy, back up settings.json and set integrations.developer to true in that file, then restart. The listener accepts data only; it cannot execute commands, open URLs, read source files, or navigate to event-supplied paths. The failure button opens a text list inside the app's bubble window. Project/file opening is intentionally absent until a project picker exists.

Build the separate CLI with `cargo build --manifest-path app/cli/Cargo.toml`. Its package is `deskbuddy-dev-cli`, library `deskbuddy_events`, executable `deskbuddy`; this avoids a Cargo package collision with the desktop app. Packaging may rename the bundled CLI to `deskbuddy-cli`.

```sh
app/cli/target/debug/deskbuddy run -- cargo test
app/cli/target/debug/deskbuddy run --vitest-report report.json -- node app/node_modules/vitest/vitest.mjs run --reporter=json --outputFile=report.json
printf '%s' '{"runId":"manual-1","summary":"Build failed","success":false,"failures":[]}' | app/cli/target/debug/deskbuddy notify
node examples/dev-events/demo.mjs
```

`run` starts the exact program and OS arguments without shell evaluation, inherits stdin/stdout/stderr, and returns its exit code (or re-raises its termination signal on Unix). Notification failure, a stopped desktop app, disabled integration, missing reports, and malformed reports never change the child's result. Explicit `notify` returns nonzero when rejected/unavailable. `--vitest-report` reads up to 8 MiB after the command exits, requires the report to have been refreshed by that run, validates Vitest assertion totals, and selects only failed test names. Status always comes from the child exit status. Without a valid report, no test counts are claimed.

`examples/dev-events/demo.test.ts` intentionally runs six passing and three failing tests with installed Vitest; `demo-vitest.json` is a clearly marked synthetic parser fixture. The demo returns 1. The generated `demo-live-report.json` is local evidence, not a shipped fixture.

## Data and transport

The event JSON schema rejects unknown fields at every level. Accepted fields are `runId` (80 bytes), `summary` (240 bytes), `success` (boolean), optional `counts` (`passed`, `failed`, `skipped`, each ≤1,000,000), and `failures` (up to 25 plain strings, 240 bytes each). Control characters are rejected. HTML remains inert React text. No log, stack trace, environment, source content, file path field, executable action, or URL field is transmitted. Test names may themselves contain user-chosen information; only run this integration for projects whose selected names you want displayed locally.

macOS: `/tmp/deskbuddy-<effective UID>/events.sock`, private directory mode 0700, socket mode 0600, directory owner/type verification, and `getpeereid` verification on both sides. Linux development uses `SO_PEERCRED`. Windows: `\\.\pipe\DeskBuddy-<current user SID>`, protected DACL granting only that SID access, remote clients rejected, first-instance reservation, client checks server process token SID, and identification-only client impersonation level. Same-user processes are trusted; this is not a security boundary between apps belonging to the same user.

Frames are capped at 16 KiB. Reads have an absolute 400 ms deadline; the receiver processes one connection at a time without spawning per-event threads. Ten attempts/minute are admitted, and the brain's error cooldown further suppresses repetitive notifications. Hidden state, an active focus timer, and local quiet hours suppress notification bubbles and reactions. The latest accepted event stays only in app memory. Listener shutdown is requested on app exit, and the Unix socket is removed on clean shutdown. A stale socket is recovered on startup. No TCP port is opened.

## Validation and remaining platform checks

`cargo test --manifest-path app/cli/Cargo.toml` covers strict schema, HTML text payloads, bounded input, report parsing, a real Unix socket burst of 100 events (10 admitted), socket teardown, same-user peer verification, child exit 0/7, Unix termination-signal preservation, stale-report rejection, an executable path with spaces, spaces and shell metacharacters in literal arguments, invalid notification JSON, and malformed report fallback. `node examples/dev-events/demo.mjs` produces a genuine Vitest JSON report (6 passed, 3 failed) and returns 1 with the desktop app stopped. `cargo check --manifest-path app/src-tauri/Cargo.toml` and `pnpm --dir app typecheck` validate native/UI wiring.

The CLI also passes `cargo check --manifest-path app/cli/Cargo.toml --target x86_64-pc-windows-gnu`. Native Windows ACL rejection by another logged-in SID, macOS rejection from a different UID, visual failure-button clicking and keyboard interaction, and signal handling on Windows still require platform smoke checks. A cross-target compile is not a native Windows test. Development events react with success/error; focus state remains the app's own focus timer and cannot be overridden by arbitrary external events.
