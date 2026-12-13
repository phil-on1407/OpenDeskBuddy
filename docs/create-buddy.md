# Create a community buddy

The SDK is in `packages/buddy-sdk`. It contains the version 1 JSON Schema, a CLI, and two original examples: Pebble (a two-frame sprite) and Crystal (an animated GLB), both with release licensing pending. It is independent of the eight built-in characters. Community IDs have a namespace, such as `your-name.pebble`; an imported pack cannot overwrite `owl` or another installed ID.

From this checkout, run:

```sh
node packages/buddy-sdk/cli.mjs template /tmp/my-buddy
node packages/buddy-sdk/cli.mjs validate /tmp/my-buddy
node packages/buddy-sdk/cli.mjs preview /tmp/my-buddy /tmp/my-buddy-preview.html
node packages/buddy-sdk/cli.mjs pack /tmp/my-buddy /tmp/my-buddy.zip
```

Open the generated preview HTML locally. It embeds the validated sprite and works offline. It is a development artifact and must stay outside the pack. For the GLB example, copy `packages/buddy-sdk/template-glb` to a new directory and use the same validate/preview/pack commands. Both previews are fully bundled, work from local files without a server, and never contact a CDN. The CLI refuses to overwrite existing outputs. For standalone SDK use, run `npm install` in its directory first.

Edit `manifest.json`: supply your own namespace, title, license identifier and attribution. A sprite requires `poster`, `sheet`, `rendering` (`pixelated` or `smooth`), normalized `footAnchor`, and an `idle` clip. Frames are `[x, y, width, height]` pixel rectangles, with `fps` and `loop` on each clip. Optional aliases map behavior names to existing clips. Any missing behavior falls back to idle; validation lists those fallbacks. Installing selects the new buddy in the draft. Choose Apply to save it.

For Blender artwork, keep your editable `.blend` outside the runtime pack. Model at approximately one unit tall, with feet at Y=0 after export and facing the +Z camera. Create an idle action, bake transforms and export a binary glTF 2.0 (`.glb`) with animations. Use LINEAR or STEP interpolation, triangle meshes and non-interleaved accessors. Skinning supports up to 128 total joints. Embed PNG textures (no larger than 2048×2048); do not enable Draco, Meshopt, texture compression, extensions, shape keys, or external resources. Export one scene, give each action a unique name, and declare that action in `clips`, for example `"idle": {"name": "Idle", "duration": 2, "loop": true}`. A GLB manifest uses `model` and omits `sheet`/`rendering`. Supply a PNG poster. The desktop validates the complete binary before previewing it; SDK validation also runs the Khronos validator. If your export is outside the restricted profile, adjust it or render a sprite sheet instead.

For a sprite, render transparent PNG frames with a fixed orthographic camera. Assemble frames into a sheet no larger than 2048×2048. Render a poster, record source attribution and license, then validate and preview. Reviewed built-in packs require all 13 behavior clips; community packs require idle and show explicit fallbacks for missing clips.

In Settings → Integrations, choose Import local ZIP and select the ZIP. The app stages and validates it, shows a live model or sprite preview (with a poster fallback), then installs only after explicit Install. Cancel/discard deletes the staged copy. Uninstalling the active community pack selects Owl first. No account or network is required, and no pack can execute JavaScript, HTML, commands or plugins.

The importer accepts only flat, lowercase `manifest.json`, PNG, and GLB files. It rejects absolute paths, drive letters, traversal, symlinks, duplicate names including case collisions, unsupported compression, malformed PNGs and external resources. Limits: 8 MiB ZIP/compressed and individual-file size, 32 MiB expanded, 64 files, 2048 pixels per image edge, 8,388,608 total image pixels, 64 clips and 1024 total sprite frames. GLB limits are one binary buffer, one scene, 64 meshes/primitives/materials/textures, 100,000 vertices and triangles, 256 nodes, 128 total bones, 512 buffer views/accessors, two million decoded accessor components, 100,000 animation keyframes and 600 seconds per animation. All URI fields, extensions, sparse accessors, interleaved buffers, morph targets, unsupported attributes and compression decoders are rejected; index ranges, skin weights/joints, finite values, animation inputs, graph cycles and embedded PNG bytes are checked before loading. Stored and DEFLATE ZIPs are supported. Installed packs are revalidated on startup/read; installation is an atomic directory rename on the same volume. Native PNG decoding is bounded. Import opens an OS file picker; webviews cannot supply arbitrary source paths.

Before submitting a PR, include the editable source, exported runtime files, attribution, license evidence, screenshots on light/dark backgrounds, and the validator report. Do not copy copyrighted characters or claim rights to third-party art you do not own. Run SDK tests, Rust pack security tests, and the renderer tests. A technical PASS does not establish ownership of artwork.
