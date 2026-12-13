#!/usr/bin/env node
import { inspectGlb } from "./glb-profile.mjs";
import { createRequire } from "node:module";
import {
  readFile,
  readdir,
  writeFile,
  mkdir,
  cp,
  lstat,
} from "node:fs/promises";
import { resolve, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { inflateSync } from "node:zlib";
const here = dirname(fileURLToPath(import.meta.url));
let require = createRequire(import.meta.url);
try {
  require.resolve("ajv");
} catch {
  require = createRequire(resolve(here, "../../app/package.json"));
}
const Ajv = require("ajv");
const gltf = require("gltf-validator");
const schema = JSON.parse(await readFile(join(here, "schema-v1.json"), "utf8"));
const check = new Ajv({ allErrors: true, strict: false }).compile(schema);
export function crc(bytes) {
  let c = 0xffffffff;
  for (const byte of bytes) {
    c ^= byte;
    for (let i = 0; i < 8; i++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
  }
  return (c ^ 0xffffffff) >>> 0;
}
export function png(bytes) {
  if (
    bytes.length < 33 ||
    !bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  )
    throw Error("Invalid PNG");
  const width = bytes.readUInt32BE(16),
    height = bytes.readUInt32BE(20);
  if (!width || !height || width > 2048 || height > 2048)
    throw Error("PNG size exceeds 2048");
  let at = 8;
  const chunks = [];
  let end = false;
  while (at < bytes.length) {
    if (at + 12 > bytes.length) throw Error("Truncated PNG");
    const n = bytes.readUInt32BE(at);
    if (n > bytes.length - at - 12) throw Error("Truncated PNG chunk");
    const type = bytes.toString("ascii", at + 4, at + 8);
    if (
      crc(bytes.subarray(at + 4, at + 8 + n)) !== bytes.readUInt32BE(at + 8 + n)
    )
      throw Error("PNG CRC failure");
    if (type === "IDAT") chunks.push(bytes.subarray(at + 8, at + 8 + n));
    if (type === "IEND") {
      end = true;
      break;
    }
    at += 12 + n;
  }
  if (!end || !chunks.length) throw Error("Incomplete PNG");
  inflateSync(Buffer.concat(chunks), { maxOutputLength: 32 * 1024 * 1024 });
  return { width, height };
}
export async function validate(dir) {
  if ((await lstat(join(dir, "manifest.json"))).size > 65536)
    throw Error("Manifest exceeds 64 KiB");
  const m = JSON.parse(await readFile(join(dir, "manifest.json"), "utf8"));
  if (!check(m))
    throw Error(
      "Schema: " +
        check.errors.map((e) => e.instancePath + " " + e.message).join("; "),
    );
  const names = await readdir(dir);
  if (names.length > 64) throw Error("Maximum 64 files");
  let total = 0,
    pixels = 0;
  const files = new Map(),
    images = new Map();
  for (const name of names) {
    if (
      name.length > 80 ||
      !/^(manifest\.json|[a-z0-9_-]+\.(png|glb))$/.test(name)
    )
      throw Error("Disallowed file " + name);
    const path = join(dir, name);
    const meta = await lstat(path);
    if (!meta.isFile()) throw Error("Symlinks and directories are forbidden");
    if (meta.size > 8 * 1024 * 1024) throw Error("File byte budget exceeded");
    if (m.kind === "sprite" && name.endsWith(".glb"))
      throw Error("Sprite packs cannot contain GLB");
    const bytes = await readFile(path);
    total += bytes.length;
    if (total > 32 * 1024 * 1024 || bytes.length > 8 * 1024 * 1024)
      throw Error("Expanded byte budget exceeded");
    files.set(name, bytes);
    if (name.endsWith(".png")) {
      const dimensions = png(bytes);
      pixels += dimensions.width * dimensions.height;
      if (pixels > 8388608) throw Error("Pixel budget exceeded");
      images.set(name, dimensions);
    }
  }
  if (!images.has(m.poster)) throw Error("Missing poster");
  if (!m.license.trim() || !m.attribution.trim())
    throw Error("Missing license or attribution");
  for (const target of Object.values(m.aliases ?? {}))
    if (!m.clips[target]) throw Error("Alias target is missing");
  const fallbacks = [
    "blink",
    "look",
    "walk",
    "jump",
    "perch",
    "drag",
    "sleep",
    "wake",
    "success",
    "error",
    "focus",
    "wave",
  ]
    .filter((k) => !m.clips[k] && !m.aliases?.[k])
    .map((k) => `${k} -> idle`);
  if (m.kind === "sprite") {
    const sheet = images.get(m.sheet);
    if (!sheet) throw Error("Missing sheet");
    let count = 0;
    for (const c of Object.values(m.clips)) {
      count += c.frames.length;
      for (const [x, y, w, h] of c.frames)
        if (!w || !h || x + w > sheet.width || y + h > sheet.height)
          throw Error("Frame outside sprite sheet");
    }
    if (count > 1024) throw Error("Maximum 1024 frames");
  } else {
    if ([...files.keys()].filter((n) => n.endsWith(".glb")).length !== 1)
      throw Error("GLB pack requires exactly one model");
    const b = files.get(m.model);
    if (!b) throw Error("Missing model");
    const { doc: json, pixels: allPixels } = inspectGlb(b, png, pixels);
    pixels = allPixels;
    const report = await gltf.validateBytes(new Uint8Array(b), {
      maxIssues: 100,
    });
    if (report.issues.numErrors) throw Error("Khronos GLB validation failed");
    for (const c of Object.values(m.clips))
      if (!json.animations?.some((a) => a.name === c.name))
        throw Error("Missing GLB animation");
  }
  return {
    manifest: m,
    files,
    total,
    pixels,
    fallbacks,
    warnings: [],
  };
}
export function zip(files) {
  let at = 0;
  const local = [],
    central = [];
  for (const [name, data] of files) {
    const n = Buffer.from(name),
      checksum = crc(data),
      h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50);
    h.writeUInt16LE(20, 4);
    h.writeUInt32LE(checksum, 14);
    h.writeUInt32LE(data.length, 18);
    h.writeUInt32LE(data.length, 22);
    h.writeUInt16LE(n.length, 26);
    local.push(h, n, data);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50);
    c.writeUInt16LE(20, 4);
    c.writeUInt16LE(20, 6);
    c.writeUInt32LE(checksum, 16);
    c.writeUInt32LE(data.length, 20);
    c.writeUInt32LE(data.length, 24);
    c.writeUInt16LE(n.length, 28);
    c.writeUInt32LE(at, 42);
    central.push(c, n);
    at += h.length + n.length + data.length;
  }
  const directory = Buffer.concat(central),
    tail = Buffer.alloc(22);
  tail.writeUInt32LE(0x06054b50);
  tail.writeUInt16LE(files.size, 8);
  tail.writeUInt16LE(files.size, 10);
  tail.writeUInt32LE(directory.length, 12);
  tail.writeUInt32LE(at, 16);
  return Buffer.concat([...local, directory, tail]);
}
export async function main(args = process.argv.slice(2)) {
  const [command, path, output] = args;
  if (command === "template") {
    if (!path) throw Error("Usage: buddy-sdk template DIRECTORY");
    await mkdir(path, { recursive: false });
    await cp(join(here, "template"), path, { recursive: true });
    console.log(path);
    return;
  }
  if (!["validate", "preview", "pack"].includes(command) || !path)
    throw Error("Usage: buddy-sdk validate|preview|pack DIRECTORY [OUTPUT]");
  const result = await validate(resolve(path));
  if (command === "validate") {
    console.log(
      JSON.stringify(
        {
          id: result.manifest.id,
          bytes: result.total,
          pixels: result.pixels,
          fallbacks: result.fallbacks,
          warnings: result.warnings,
        },
        null,
        2,
      ),
    );
    return;
  }
  if (command === "pack") {
    const bytes = zip(result.files);
    if (bytes.length > 8 * 1024 * 1024)
      throw Error("ZIP compressed budget exceeds 8 MiB");
    const target = resolve(output ?? `${result.manifest.id}.zip`);
    await writeFile(target, bytes, { flag: "wx" });
    console.log(target);
    return;
  }
  if (result.manifest.kind === "glb") {
    let build;
    try {
      ({ build } = require("esbuild"));
    } catch {
      ({ build } = createRequire(require.resolve("vite/package.json"))(
        "esbuild",
      ));
    }
    const data = result.files.get(result.manifest.model).toString("base64");
    const manifest = JSON.stringify(result.manifest).replaceAll("<", "\\u003c");
    const script = `import * as T from 'three';import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';const m=${manifest};document.querySelector('h1').textContent=m.name;const renderer=new T.WebGLRenderer({alpha:true,antialias:true});renderer.setSize(384,384);document.body.appendChild(renderer.domElement);const scene=new T.Scene(),camera=new T.OrthographicCamera(-.63,.63,1.16,-.1,.01,10);camera.position.set(0,0,4);scene.add(new T.HemisphereLight(0xffffff,0xcccccc,3));const key=new T.DirectionalLight(0xffffff,3);key.position.set(-3,5,4);scene.add(key);const bytes=Uint8Array.from(atob('${data}'),c=>c.charCodeAt(0));new GLTFLoader().parseAsync(bytes.buffer,'').then(g=>{scene.add(g.scene);const mixer=new T.AnimationMixer(g.scene);const clip=g.animations.find(c=>c.name===m.clips.idle.name);const action=mixer.clipAction(clip);if(!m.clips.idle.loop)action.setLoop(T.LoopOnce,1);action.play();let last=performance.now();function tick(t){mixer.update(Math.min(.1,(t-last)/1000));last=t;renderer.render(scene,camera);requestAnimationFrame(tick)}requestAnimationFrame(tick)}).catch(e=>document.querySelector('p').textContent=e.message);`;
    const bundled = await build({
      stdin: {
        contents: script,
        resolveDir: dirname(require.resolve("three")),
      },
      bundle: true,
      write: false,
      format: "iife",
      minify: true,
    });
    const html = `<!doctype html><meta charset="utf-8"><title>DeskBuddy GLB preview</title><style>body{background:#242032;color:white;font:16px system-ui;text-align:center}canvas{display:block;margin:auto}</style><h1></h1><p>Offline GLB preview · idle</p><script>${bundled.outputFiles[0].text.replaceAll("</script", "<\\/script")}</script>`;
    const target = resolve(output ?? "buddy-preview.html");
    if (dirname(target) === resolve(path))
      throw Error("Write preview outside the pack");
    await writeFile(target, html, { flag: "wx" });
    console.log(target);
    return;
  }
  const m = JSON.stringify(result.manifest).replaceAll("<", "\\u003c");
  const data = result.files.get(result.manifest.sheet).toString("base64");
  const html = `<!doctype html><meta charset="utf-8"><title>DeskBuddy sprite preview</title><style>body{background:#242032;color:white;font:16px system-ui;text-align:center}canvas{width:256px;height:256px;image-rendering:${result.manifest.rendering === "pixelated" ? "pixelated" : "auto"}}</style><h1></h1><canvas width="256" height="256"></canvas><p>Offline preview · missing clips fall back to idle</p><script>const m=${m};document.querySelector('h1').textContent=m.name;const c=document.querySelector('canvas'),ctx=c.getContext('2d'),i=new Image();i.src='data:image/png;base64,${data}';const clip=m.clips.idle;let start=performance.now();function tick(t){const f=clip.frames[Math.floor((t-start)/1000*clip.fps)%clip.frames.length];ctx.clearRect(0,0,256,256);ctx.imageSmoothingEnabled=m.rendering!=='pixelated';if(i.complete)ctx.drawImage(i,...f,0,0,256,256);requestAnimationFrame(tick)}i.onload=()=>requestAnimationFrame(tick)</script>`;
  const target = resolve(output ?? "buddy-preview.html");
  if (dirname(target) === resolve(path))
    throw Error("Write preview outside the pack");
  await writeFile(target, html, { flag: "wx" });
  console.log(target);
}
if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
  main().catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  });
