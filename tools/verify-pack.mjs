import { createRequire } from "node:module";
import { readFile, readdir, realpath, stat } from "node:fs/promises";
import { dirname, resolve, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { inflateSync } from "node:zlib";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(resolve(root, "app/package.json"));
const Ajv = require("ajv");
const validator = require("gltf-validator");
const THREE = await import(require.resolve("three"));
const { GLTFLoader } = await import(
  require.resolve("three/addons/loaders/GLTFLoader.js")
);
const schema = JSON.parse(
  await readFile(
    new URL("./schemas/pack-v1.schema.json", import.meta.url),
    "utf8",
  ),
);
const validate = new Ajv({
  allErrors: true,
  strict: true,
  allowMatchingProperties: true,
}).compile(schema);
export function validateManifest(manifest) {
  if (!validate(manifest))
    throw Error(
      "Manifest schema: " +
        validate.errors.map((e) => `${e.instancePath} ${e.message}`).join("; "),
    );
  return manifest;
}
export function safeRelative(path) {
  if (
    typeof path !== "string" ||
    path.includes("\\") ||
    path.includes("%") ||
    path.startsWith("/") ||
    /^[a-z][a-z0-9+.-]*:/i.test(path) ||
    path.split("/").some((s) => s === ".." || s === "." || !s)
  )
    throw Error("Unsafe pack path / external URI: " + path);
  return path;
}
async function localFile(dir, path) {
  safeRelative(path);
  const base = await realpath(dir);
  const target = await realpath(resolve(base, path));
  const rel = relative(base, target);
  if (rel === ".." || rel.startsWith(".." + sep))
    throw Error("Pack symlink escapes directory");
  const s = await stat(target);
  if (!s.isFile()) throw Error("Pack reference is not a file");
  return target;
}
export function parseGlb(bytes) {
  if (
    bytes.length < 20 ||
    bytes.readUInt32LE(0) !== 0x46546c67 ||
    bytes.readUInt32LE(4) !== 2 ||
    bytes.readUInt32LE(8) !== bytes.length
  )
    throw Error("Invalid GLB header or length");
  let offset = 12,
    json,
    bin;
  while (offset < bytes.length) {
    if (offset + 8 > bytes.length) throw Error("Truncated GLB chunk");
    const len = bytes.readUInt32LE(offset),
      kind = bytes.readUInt32LE(offset + 4);
    offset += 8;
    if (len % 4 || offset + len > bytes.length)
      throw Error("Invalid GLB chunk length");
    if (kind === 0x4e4f534a) {
      if (json) throw Error("Duplicate GLB JSON");
      json = JSON.parse(bytes.subarray(offset, offset + len).toString());
    } else if (kind === 0x004e4942) bin = bytes.subarray(offset, offset + len);
    offset += len;
  }
  if (!json) throw Error("Missing GLB JSON");
  return { json, bin };
}
export function rejectExternalUris(json) {
  function visit(value) {
    if (!value || typeof value !== "object") return;
    for (const [key, child] of Object.entries(value)) {
      if (key === "uri")
        throw Error(
          "External URI is forbidden; embed all buffers and textures",
        );
      visit(child);
    }
  }
  visit(json);
}
function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++)
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}
export function inspectPng(bytes) {
  if (
    bytes.length < 33 ||
    !bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  )
    throw Error("Invalid PNG texture signature");
  let offset = 8,
    width,
    height,
    depth,
    color,
    interlace;
  const data = [];
  let end = false,
    alpha = false;
  while (offset < bytes.length) {
    if (offset + 12 > bytes.length) throw Error("Truncated PNG texture");
    const length = bytes.readUInt32BE(offset),
      type = bytes.toString("ascii", offset + 4, offset + 8);
    if (length > bytes.length - offset - 12) throw Error("Truncated PNG chunk");
    const payload = bytes.subarray(offset + 8, offset + 8 + length);
    if (
      crc32(bytes.subarray(offset + 4, offset + 8 + length)) !==
      bytes.readUInt32BE(offset + 8 + length)
    )
      throw Error("PNG CRC mismatch");
    if (type === "IHDR") {
      width = payload.readUInt32BE(0);
      height = payload.readUInt32BE(4);
      depth = payload[8];
      color = payload[9];
      interlace = payload[12];
      alpha = color === 4 || color === 6;
    }
    if (type === "tRNS") alpha = true;
    if (type === "IDAT") data.push(payload);
    if (type === "IEND") {
      end = true;
      break;
    }
    offset += 12 + length;
  }
  if (
    !end ||
    !width ||
    !height ||
    width > 1024 ||
    height > 1024 ||
    !data.length
  )
    throw Error("Invalid PNG dimensions or missing image data");
  if (interlace !== 0)
    throw Error(
      "Interlaced PNG is not supported by pack verifier; export non-interlaced PNG",
    );
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[color];
  if (!channels || ![1, 2, 4, 8, 16].includes(depth))
    throw Error("Unsupported PNG pixel format");
  const row = Math.ceil((width * channels * depth) / 8) + 1;
  const pixels = inflateSync(Buffer.concat(data), {
    maxOutputLength: row * height,
  });
  if (pixels.length !== row * height)
    throw Error("PNG decoded length mismatch");
  for (let y = 0; y < height; y++)
    if (pixels[y * row] > 4) throw Error("Invalid PNG filter");
  return { width, height, alpha, bytes: bytes.length };
}
export function inspectAnimations(animations, manifest) {
  const names = new Set();
  for (const clip of animations) {
    if (names.has(clip.name)) throw Error("Duplicate animation " + clip.name);
    names.add(clip.name);
    if (
      !Number.isFinite(clip.duration) ||
      clip.duration <= 0 ||
      !clip.tracks.length
    )
      throw Error("Empty animation " + clip.name);
    for (const track of clip.tracks) {
      if (
        !track.times.length ||
        !track.values.length ||
        ![...track.times, ...track.values].every(Number.isFinite)
      )
        throw Error("Non-finite / empty animation track " + track.name);
      if (!track.validate())
        throw Error("Invalid animation track " + track.name);
    }
  }
  for (const [key, expected] of Object.entries(manifest.clips)) {
    const clip = animations.find((c) => c.name === expected.name);
    if (!clip) throw Error("Missing animation " + key);
    if (Math.abs(clip.duration - expected.duration) > 0.001)
      throw Error(
        `Animation duration mismatch ${key}: ${clip.duration} vs ${expected.duration}`,
      );
  }
  if (names.size !== Object.keys(manifest.clips).length)
    throw Error("Animation manifest count differs from GLB");
}
export async function verifyPack(dir) {
  const manifest = validateManifest(
    JSON.parse(await readFile(resolve(dir, "manifest.json"), "utf8")),
  );
  safeRelative(manifest.source);
  const model = await localFile(dir, manifest.model);
  const bytes = await readFile(model);
  if (bytes.length > 5 * 1024 * 1024) throw Error("GLB exceeds 5 MiB");
  if (createHash("sha256").update(bytes).digest("hex") !== manifest.sha256)
    throw Error("GLB SHA-256 mismatch");
  const { json, bin } = parseGlb(bytes);
  rejectExternalUris(json);
  if (json.cameras?.length || json.extensions?.KHR_lights_punctual)
    throw Error("Runtime GLB contains cameras or lights");
  const images = {};
  for (const [role, file, dimension] of [
    ["poster", manifest.poster, 512],
    ["thumbnail", manifest.thumbnail, 256],
    ["idle", manifest.fallback.idle, 256],
    ["blink", manifest.fallback.blink, 256],
  ]) {
    const image = inspectPng(await readFile(await localFile(dir, file)));
    if (image.width !== dimension || image.height !== dimension || !image.alpha)
      throw Error(`${role} requires ${dimension}×${dimension} alpha PNG`);
    images[role] = image;
  }
  const textures = [];
  for (const image of json.images ?? []) {
    const view = json.bufferViews?.[image.bufferView];
    if (!view || !bin || view.buffer !== 0)
      throw Error("Texture is not embedded");
    const imageBytes = bin.subarray(
      view.byteOffset ?? 0,
      (view.byteOffset ?? 0) + view.byteLength,
    );
    if (image.mimeType !== "image/png")
      throw Error("Texture verifier currently requires PNG");
    const info = inspectPng(imageBytes);
    if (info.width > 1024 || info.height > 1024)
      throw Error("Texture exceeds 1024 atlas budget");
    textures.push(info);
  }
  const report = await validator.validateBytes(new Uint8Array(bytes), {
    uri: manifest.model,
    maxIssues: 100,
    writeTimestamp: false,
    externalResourceFunction: () =>
      Promise.reject(Error("External resources forbidden")),
  });
  if (report.issues.numErrors)
    throw Error(
      "Khronos errors: " +
        report.issues.messages
          .filter((m) => m.severity === 0)
          .map((m) => m.code + ": " + m.message)
          .join("; "),
    );
  // Three uses object URLs and ImageBitmapLoader for PNGs stored in the BIN.
  // Supply genuine decoded RGBA data in Node. Browser QA verifies GPU upload.
  if (textures.length && !globalThis.createImageBitmap) {
    globalThis.self = globalThis;
    const { PNG } = require("pngjs");
    globalThis.createImageBitmap = async (blob) =>
      PNG.sync.read(Buffer.from(await blob.arrayBuffer()));
  }
  const gltf = await new GLTFLoader().parseAsync(
    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    "",
  );
  inspectAnimations(gltf.animations, manifest);
  const decoded = new Set();
  gltf.scene.traverse((node) => {
    if (!node.isMesh) return;
    for (const m of [node.material].flat()) {
      for (const t of Object.values(m))
        if (t?.isTexture && t.image?.data?.length) decoded.add(t.image);
    }
  });
  if (decoded.size < textures.length) throw Error("Missing decoded texture");

  let triangles = 0,
    drawCalls = 0,
    skinnedMeshes = 0;
  gltf.scene.traverse((object) => {
    if (!object.isMesh) return;
    if (object.isSkinnedMesh) skinnedMeshes++;
    const geometry = object.geometry;
    const count = geometry.index?.count ?? geometry.attributes.position.count;
    triangles += count / 3;
    drawCalls += geometry.groups.length || 1;
    for (const attr of Object.values(geometry.attributes))
      if (!Array.from(attr.array).every(Number.isFinite))
        throw Error("Non-finite mesh attribute");
    if (!geometry.attributes.normal) throw Error("Mesh lacks normals");
  });
  if (!skinnedMeshes) throw Error("Pack must contain a real skinned mesh");
  if (triangles > 35000 || drawCalls > 10)
    throw Error(
      `Budget exceeded: ${triangles} triangles, ${drawCalls} draw calls`,
    );
  const mixer = new THREE.AnimationMixer(gltf.scene);
  const animatedBounds = new THREE.Box3();
  for (const clip of gltf.animations) {
    mixer.stopAllAction();
    mixer.clipAction(clip).setLoop(THREE.LoopOnce, 1).play();
    const ticks = Math.ceil(clip.duration * 30);
    for (let tick = 0; tick <= ticks; tick++) {
      const t = Math.min(tick / 30, clip.duration);
      mixer.setTime(t);
      gltf.scene.updateMatrixWorld(true);
      gltf.scene.traverse((node) => {
        if (!node.matrixWorld.elements.every(Number.isFinite))
          throw Error("Animation produced non-finite transform");
        if (node.isSkinnedMesh) node.computeBoundingBox();
      });
      if (tick % Math.max(1, Math.floor(ticks / 4)) !== 0 && tick !== ticks)
        continue;
      const box = new THREE.Box3().setFromObject(gltf.scene, true);
      if (box.isEmpty() || ![...box.min, ...box.max].every(Number.isFinite))
        throw Error("Invalid animated bounding box");
      animatedBounds.union(box);
    }
  }
  mixer.stopAllAction();
  mixer.uncacheRoot(gltf.scene);
  gltf.scene.traverse((node) => {
    node.geometry?.dispose();
    if (node.material)
      for (const m of Array.isArray(node.material)
        ? node.material
        : [node.material])
        m.dispose();
  });
  return {
    id: manifest.id,
    status: "PASS",
    bytes: bytes.length,
    triangles,
    drawCalls,
    skinnedMeshes,
    textures,
    images,
    clips: gltf.animations.map((c) => ({
      name: c.name,
      duration: c.duration,
      tracks: c.tracks.length,
      playbackTicks: Math.ceil(c.duration * 30) + 1,
    })),
    bounds: {
      min: animatedBounds.min.toArray(),
      max: animatedBounds.max.toArray(),
    },
    validator: {
      version: validator.version(),
      errors: report.issues.numErrors,
      warnings: report.issues.numWarnings,
      messages: report.issues.messages,
    },
    releaseWarnings: manifest.license.includes("Pending")
      ? ["Art license is pending; pack is not release-cleared"]
      : [],
  };
}
export async function verifyPacks(dirs) {
  const ids = new Set(),
    results = [];
  for (const dir of dirs) {
    try {
      const result = await verifyPack(dir);
      if (ids.has(result.id)) throw Error("Duplicate pack ID " + result.id);
      ids.add(result.id);
      results.push(result);
    } catch (error) {
      results.push({
        directory: relative(root, dir),
        status: "FAIL",
        error: String(error.message ?? error),
      });
    }
  }
  return results;
}
export async function main(args = process.argv.slice(2)) {
  const dirs = args.length
    ? args.map((p) => resolve(p))
    : (await readdir(resolve(root, "assets/buddies"), { withFileTypes: true }))
        .filter((e) => e.isDirectory())
        .map((e) => resolve(root, "assets/buddies", e.name));
  const results = await verifyPacks(dirs);
  console.log(
    JSON.stringify(
      {
        packs: results,
        passed: results.filter((r) => r.status === "PASS").length,
        failed: results.filter((r) => r.status === "FAIL").length,
      },
      null,
      2,
    ),
  );
  if (results.some((r) => r.status === "FAIL") || !results.length)
    process.exitCode = 1;
}
