import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { deflateSync } from "node:zlib";
import {
  verifyPack,
  verifyPacks,
  validateManifest,
  inspectAnimations,
  safeRelative,
} from "./verify-pack.mjs";
function crc(bytes) {
  let v = 0xffffffff;
  for (const b of bytes) {
    v ^= b;
    for (let i = 0; i < 8; i++) v = (v >>> 1) ^ (v & 1 ? 0xedb88320 : 0);
  }
  return (v ^ 0xffffffff) >>> 0;
}
function png(size) {
  const chunk = (type, data) => {
    const name = Buffer.from(type),
      head = Buffer.alloc(4),
      tail = Buffer.alloc(4);
    head.writeUInt32BE(data.length);
    tail.writeUInt32BE(crc(Buffer.concat([name, data])));
    return Buffer.concat([head, name, data, tail]);
  };
  const hdr = Buffer.alloc(13);
  hdr.writeUInt32BE(size);
  hdr.writeUInt32BE(size, 4);
  hdr[8] = 8;
  hdr[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", hdr),
    chunk("IDAT", deflateSync(Buffer.alloc(size * (size * 4 + 1)))),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}
function fixture() {
  const pieces = [],
    bufferViews = [],
    accessors = [];
  let offset = 0;
  const accessor = (data, type, componentType, min, max) => {
    const raw = Buffer.from(data.buffer);
    const padding = Buffer.alloc((4 - (raw.length % 4)) % 4);
    const bufferView = bufferViews.length;
    bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: raw.length });
    pieces.push(raw, padding);
    offset += raw.length + padding.length;
    const components = { SCALAR: 1, VEC3: 3, VEC4: 4 }[type];
    accessors.push({
      bufferView,
      componentType,
      count: data.length / components,
      type,
      ...(min ? { min, max } : {}),
    });
    return accessors.length - 1;
  };
  const position = accessor(
    new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
    "VEC3",
    5126,
    [0, 0, 0],
    [1, 1, 0],
  );
  const normal = accessor(
    new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
    "VEC3",
    5126,
  );
  const joints = accessor(new Uint16Array(12), "VEC4", 5123);
  const weights = accessor(
    new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]),
    "VEC4",
    5126,
  );
  const input = accessor(new Float32Array([0, 1]), "SCALAR", 5126, [0], [1]);
  const output = accessor(new Float32Array([0, 0, 0, 0, 0.1, 0]), "VEC3", 5126);
  const json = {
    asset: { version: "2.0" },
    scene: 0,
    scenes: [{ nodes: [0, 1] }],
    nodes: [{ name: "root" }, { name: "body", mesh: 0, skin: 0 }],
    skins: [{ joints: [0] }],
    meshes: [
      {
        primitives: [
          {
            attributes: {
              POSITION: position,
              NORMAL: normal,
              JOINTS_0: joints,
              WEIGHTS_0: weights,
            },
          },
        ],
      },
    ],
    buffers: [{ byteLength: offset }],
    bufferViews,
    accessors,
    animations: [
      {
        name: "idle",
        channels: [{ sampler: 0, target: { node: 0, path: "translation" } }],
        samplers: [{ input, output }],
      },
    ],
  };
  return { json, bin: Buffer.concat(pieces), output };
}
function glb(json, bin) {
  let text = Buffer.from(JSON.stringify(json));
  text = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 32)]);
  const header = Buffer.alloc(12),
    a = Buffer.alloc(8),
    b = Buffer.alloc(8);
  header.writeUInt32LE(0x46546c67);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(12 + 8 + text.length + 8 + bin.length, 8);
  a.writeUInt32LE(text.length);
  a.writeUInt32LE(0x4e4f534a, 4);
  b.writeUInt32LE(bin.length);
  b.writeUInt32LE(0x004e4942, 4);
  return Buffer.concat([header, a, text, b, bin]);
}
async function pack(t, mutate = () => {}) {
  const dir = await mkdtemp(join(tmpdir(), "deskbuddy-pack-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const f = fixture();
  mutate(f);
  const bytes = glb(f.json, f.bin);
  const manifest = {
    schemaVersion: 1,
    id: "fixture",
    name: "Fixture",
    kind: "glb",
    model: "buddy.glb",
    poster: "poster.png",
    thumbnail: "thumbnail.png",
    fallback: { idle: "thumbnail.png", blink: "blink.png" },
    license: "CC0-1.0",
    footAnchor: [0.5, 0.9],
    sha256: createHash("sha256").update(bytes).digest("hex"),
    source: "art/source/fixture.blend",
    provenance: "Synthetic verifier fixture",
    collision: "Projected hull",
    clips: { idle: { name: "idle", loop: true, duration: 1 } },
  };
  await Promise.all([
    writeFile(join(dir, "buddy.glb"), bytes),
    writeFile(join(dir, "manifest.json"), JSON.stringify(manifest)),
    writeFile(join(dir, "poster.png"), png(512)),
    writeFile(join(dir, "thumbnail.png"), png(256)),
    writeFile(join(dir, "blink.png"), png(256)),
  ]);
  return { dir, manifest };
}
test("valid rigged GLB loads through Three and plays the full animation", async (t) => {
  const { dir } = await pack(t);
  const r = await verifyPack(dir);
  assert.equal(r.status, "PASS");
  assert.equal(r.triangles, 1);
  assert.equal(r.skinnedMeshes, 1);
  assert.equal(r.validator.errors, 0);
  assert.equal(r.clips[0].name, "idle");
});
test("missing idle is rejected", async (t) => {
  const { manifest } = await pack(t);
  delete manifest.clips.idle;
  assert.throws(() => validateManifest(manifest), /idle/);
});
test("NaN animation output is rejected", async (t) => {
  const { dir } = await pack(t, (f) => {
    const view = f.json.bufferViews[f.json.accessors[f.output].bufferView];
    f.bin.writeFloatLE(NaN, view.byteOffset);
  });
  await assert.rejects(() => verifyPack(dir), /Khronos|finite|NaN/);
});
test("empty clip is rejected", async (t) => {
  const { dir } = await pack(t, (f) => {
    f.json.animations[0].channels = [];
    f.json.animations[0].samplers = [];
  });
  await assert.rejects(() => verifyPack(dir), /Khronos|Empty/);
});
test("corrupt embedded texture is rejected", async (t) => {
  const { dir } = await pack(t, (f) => {
    f.json.images = [{ bufferView: 0, mimeType: "image/png" }];
  });
  await assert.rejects(() => verifyPack(dir), /PNG/);
});
test("corrupt fallback PNG is rejected", async (t) => {
  const { dir } = await pack(t);
  await writeFile(join(dir, "blink.png"), Buffer.from("not a png"));
  await assert.rejects(() => verifyPack(dir), /PNG/);
});
test("external URI is rejected before loader can fetch", async (t) => {
  const { dir } = await pack(t, (f) => {
    f.json.buffers[0].uri = "https://example.invalid/model.bin";
  });
  await assert.rejects(() => verifyPack(dir), /External URI/);
});
test("path traversal and URL paths are rejected", () => {
  for (const p of [
    "../outside.glb",
    "a/../../b",
    "/tmp/b",
    "https://host/file",
    "C:\\a.glb",
    "a/%2e%2e/b",
  ])
    assert.throws(() => safeRelative(p), /Unsafe/);
});
test("duplicate IDs fail the second pack", async (t) => {
  const a = await pack(t),
    b = await pack(t);
  const results = await verifyPacks([a.dir, b.dir]);
  assert.equal(results[0].status, "PASS");
  assert.match(results[1].error, /Duplicate pack ID/);
});
test("finite clip duration still rejects non-finite track values", () => {
  assert.throws(
    () =>
      inspectAnimations(
        [
          {
            name: "idle",
            duration: 1,
            tracks: [
              {
                name: "bone.position",
                times: [0, 1],
                values: [0, NaN],
                validate: () => true,
              },
            ],
          },
        ],
        { clips: { idle: { name: "idle", duration: 1 } } },
      ),
    /Non-finite/,
  );
});
