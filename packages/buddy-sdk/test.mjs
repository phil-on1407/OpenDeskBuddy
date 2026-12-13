import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, cp, readFile, writeFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { validate, zip } from "./cli.mjs";
async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), "buddy-sdk-"));
  await cp(new URL("./template/", import.meta.url), dir, { recursive: true });
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}
test("original sprite validates, provides idle fallbacks and packages offline", async (t) => {
  const d = await fixture(t),
    v = await validate(d);
  assert.equal(v.manifest.id, "community.example-pebble");
  assert.ok(v.fallbacks.includes("walk -> idle"));
  assert.equal(zip(v.files).readUInt32LE(0), 0x04034b50);
});
test("license and idle required", async (t) => {
  for (const field of ["license", "idle"]) {
    const d = await fixture(t),
      p = join(d, "manifest.json"),
      m = JSON.parse(await readFile(p));
    if (field === "license") delete m.license;
    else delete m.clips.idle;
    await writeFile(p, JSON.stringify(m));
    await assert.rejects(() => validate(d), /Schema/);
  }
});
test("traversal and invalid frame rejected", async (t) => {
  const d = await fixture(t),
    p = join(d, "manifest.json"),
    m = JSON.parse(await readFile(p));
  m.sheet = "../sheet.png";
  await writeFile(p, JSON.stringify(m));
  await assert.rejects(() => validate(d), /Schema/);
  m.sheet = "sheet.png";
  m.clips.idle.frames = [[0, 0, 2048, 2048]];
  await writeFile(p, JSON.stringify(m));
  await assert.rejects(() => validate(d), /outside/);
});
test("scripts cannot enter a pack", async (t) => {
  const d = await fixture(t);
  await writeFile(join(d, "evil.js"), "throw 0");
  await assert.rejects(() => validate(d), /Disallowed/);
});
test("GLB profile validates original offline fixture and rejects hostile variants", async (t) => {
  const d = await mkdtemp(join(tmpdir(), "buddy-glb-"));
  t.after(() => rm(d, { recursive: true, force: true }));
  await cp(new URL("./template-glb/", import.meta.url), d, { recursive: true });
  const original = await readFile(join(d, "buddy.glb"));
  const good = await validate(d);
  assert.equal(good.manifest.kind, "glb");
  assert.ok(good.fallbacks.includes("walk -> idle"));
  const end = 20 + original.readUInt32LE(12),
    bin = original.subarray(end + 8),
    doc = JSON.parse(original.subarray(20, end));
  function encode(json) {
    let j = Buffer.from(JSON.stringify(json));
    j = Buffer.concat([j, Buffer.alloc((4 - (j.length % 4)) % 4, 32)]);
    const head = Buffer.alloc(20);
    head.writeUInt32LE(0x46546c67);
    head.writeUInt32LE(2, 4);
    head.writeUInt32LE(28 + j.length + bin.length, 8);
    head.writeUInt32LE(j.length, 12);
    head.writeUInt32LE(0x4e4f534a, 16);
    const tail = Buffer.alloc(8);
    tail.writeUInt32LE(bin.length);
    tail.writeUInt32LE(0x004e4942, 4);
    return Buffer.concat([head, j, tail, bin]);
  }
  for (const mutate of [
    (j) => (j.buffers[0].uri = "https://bad.test/payload"),
    (j) => (j.images = [{ uri: "file:///secret" }]),
    (j) => (j.extensionsUsed = ["KHR_draco_mesh_compression"]),
    (j) => (j.nodes[0].children = [0]),
    (j) => (j.accessors[0].count = 10000000),
    (j) => (j.accessors[0].byteOffset = 9007199254740991),
    (j) => (j.meshes[0].primitives[0].indices = 200),
    (j) => (j.animations[0].channels[0].target.node = 500),
  ]) {
    const j = structuredClone(doc);
    mutate(j);
    await writeFile(join(d, "buddy.glb"), encode(j));
    await assert.rejects(() => validate(d));
  }
});
