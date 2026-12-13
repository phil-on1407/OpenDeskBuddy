import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  mkdtempSync,
  symlinkSync,
  rmSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  readdirSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
process.chdir(fileURLToPath(new URL("../app/", import.meta.url)));
const win = process.platform === "win32";
if (!win && process.platform !== "darwin")
  throw Error("Use a native macOS or Windows builder");
const host = execFileSync("rustc", ["-Vv"], { encoding: "utf8" })
  .match(/^host: (.+)$/m)[1]
  .trim();
if (
  ![
    "aarch64-apple-darwin",
    "x86_64-apple-darwin",
    "x86_64-pc-windows-msvc",
  ].includes(host)
)
  throw Error("Unsupported native host " + host);
const intel = process.argv.includes("--intel");
if (win && intel) throw Error("--intel is for macOS builders only");
const target = intel ? "x86_64-apple-darwin" : host;
const targetArgs = target === host ? [] : ["--target", target];
const output =
  target === host ? "target/release" : "target/" + target + "/release";
const ext = win ? ".exe" : "";
const run = (exe, args) => execFileSync(exe, args, { stdio: "inherit" });
run("node", ["../tools/verify-pack"]);
run("cargo", [
  "build",
  "--manifest-path",
  "cli/Cargo.toml",
  "--release",
  "--locked",
  ...targetArgs,
]);
mkdirSync("src-tauri/binaries", { recursive: true });
copyFileSync(
  "cli/" + output + "/deskbuddy" + ext,
  "src-tauri/binaries/deskbuddy-cli-" + target + ext,
);
const bundle = win ? "nsis" : "app";
const args = [
  ...targetArgs,
  "--bundles",
  bundle,
  "--ci",
  "--no-sign",
  "--config",
  JSON.stringify({ bundle: { externalBin: ["binaries/deskbuddy-cli"] } }),
];
run("node", ["node_modules/@tauri-apps/cli/tauri.js", "build", ...args]);
const dir = "src-tauri/" + output + "/bundle/" + (win ? "nsis" : "dmg");
const version = JSON.parse(readFileSync("package.json", "utf8")).version;
const dmg =
  "DeskBuddy-" +
  version +
  "-" +
  (target.startsWith("x86_64") ? "x64" : "arm64") +
  "-unsigned.dmg";
if (!win) {
  // Build without Apple Events. Finder may be unavailable on a CI runner.
  const stage = mkdtempSync(join(tmpdir(), "deskbuddy-dmg-"));
  mkdirSync(dir, { recursive: true });
  try {
    run("ditto", [
      "src-tauri/" + output + "/bundle/macos/DeskBuddy.app",
      join(stage, "DeskBuddy.app"),
    ]);
    symlinkSync("/Applications", join(stage, "Applications"));
    run("hdiutil", [
      "create",
      "-ov",
      "-volname",
      "DeskBuddy",
      "-srcfolder",
      stage,
      "-format",
      "UDZO",
      "-fs",
      "HFS+",
      join(dir, dmg),
    ]);
    run("hdiutil", ["verify", join(dir, dmg)]);
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
}
const artifacts = win
  ? readdirSync(dir).filter((f) => f.endsWith(".exe") && f.includes(version))
  : [dmg];
if (!artifacts.length) throw Error("Missing installer");
const destination = "../release/" + version + "/" + target;
mkdirSync(destination, { recursive: true });
if (!win)
  run("ditto", [
    "src-tauri/" + output + "/bundle/macos/DeskBuddy.app",
    join(destination, "DeskBuddy.app"),
  ]);
const manifest = artifacts.map((file) => {
  const path = join(dir, file);
  copyFileSync(path, join(destination, file));
  return {
    file,
    host,
    target,
    signed: false,
    sha256: createHash("sha256").update(readFileSync(path)).digest("hex"),
  };
});
writeFileSync(
  join(destination, "unsigned.json"),
  JSON.stringify(manifest, null, 2) + "\n",
);
console.log(manifest);
