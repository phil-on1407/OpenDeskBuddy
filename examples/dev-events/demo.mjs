// DELIBERATE DEMO, run from the repository root after building the CLI.
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
const cli = resolve("app/cli/target/debug/deskbuddy");
const report = resolve("examples/dev-events/demo-live-report.json");
const result = spawnSync(cli, ["run", "--vitest-report", report, "--", process.execPath,
  resolve("app/node_modules/vitest/vitest.mjs"), "run", "examples/dev-events/demo.test.ts",
  "--reporter=json", `--outputFile=${report}`], { stdio: "inherit" });
if (result.error) console.error(result.error.message);
process.exit(result.status ?? 1);
