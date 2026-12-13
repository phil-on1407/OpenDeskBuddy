const { chromium } = require(
  require.resolve("playwright", { paths: [__dirname + "/../app"] }),
);
const fs = require("node:fs");
(async () => {
  const browser = await chromium.launch({
    args: ["--enable-unsafe-swiftshader"],
  });
  const ids = [
    "owl",
    "dragon",
    "mochi",
    "orbit",
    "sprout",
    "luna",
    "codex-fox",
    "codex-otter",
  ];
  const clips = [
    "idle",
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
  ];
  try {
    const page = await browser.newPage({
      viewport: { width: 13 * 122, height: 8 * 122 + 25 },
    });
    const url = "http://127.0.0.1:1432/";
    await page.route(url, (r) =>
      r.fulfill({
        contentType: "text/html",
        body: '<!doctype html><body style="margin:0"><canvas></canvas></body>',
      }),
    );
    await page.goto(url);
    const report = await page.evaluate(
      async ({ ids, clips }) => {
        const { BuddyRenderer } =
          await import("/src/renderer/BuddyRenderer.ts");
        const table = document.querySelector("canvas");
        table.width = innerWidth;
        table.height = innerHeight;
        const ctx = table.getContext("2d");
        ctx.fillStyle = "#242032";
        ctx.fillRect(0, 0, table.width, table.height);
        ctx.textAlign = "center";
        ctx.font = "bold 13px system-ui";
        ctx.fillStyle = "#ffffff";
        clips.forEach((clip, i) => ctx.fillText(clip, i * 122 + 61, 18));
        const canvas = document.createElement("canvas"),
          renderer = new BuddyRenderer(
            () => {},
            () => {},
          );
        renderer.mount(canvas);
        renderer.resize(152);
        const gl = renderer.gpu.getContext();
        const pixels = new Uint8Array(canvas.width * canvas.height * 4);
        const result = [];
        for (let row = 0; row < ids.length; row++) {
          const id = ids[row];
          await renderer.loadPack(id);
          if (canvas.dataset.pack !== id) throw Error("Pack failed: " + id);
          for (let k = 0; k < clips.length; k++) {
            const clip = clips[k];
            const action = renderer.actions.get(clip);
            renderer.play(clip);
            const duration = action.getClip().duration;
            const samples = clip === "blink" ? 5 : 12;
            let border = 0,
              changed = false,
              first = 0;
            for (let j = 0; j < samples; j++) {
              renderer.mixer.update(duration / samples);
              renderer.draw(performance.now());
              gl.readPixels(
                0,
                0,
                canvas.width,
                canvas.height,
                gl.RGBA,
                gl.UNSIGNED_BYTE,
                pixels,
              );
              let coverage = 0,
                hash = 0;
              for (let i = 0; i < pixels.length; i += 4) {
                if (pixels[i + 3] < 96) continue;
                coverage++;
                hash = (hash * 31 + pixels[i] + i) >>> 0;
                if (
                  (i / 4) % canvas.width === 0 ||
                  (i / 4) % canvas.width === canvas.width - 1 ||
                  i / 4 < canvas.width ||
                  i / 4 >= (canvas.height - 1) * canvas.width
                )
                  border++;
              }
              if (!j) first = hash;
              else if (first !== hash) changed = true;
              if (coverage < 200) throw Error("Empty " + id + " " + clip);
              if (
                j ===
                Math.floor(
                  samples * (["walk", "success"].includes(clip) ? 0.25 : 0.5),
                ) -
                  1
              ) {
                ctx.fillStyle = row % 2 ? "#e6e8fa" : "#fff1e1";
                ctx.fillRect(k * 122, 25 + row * 122, 121, 121);
                ctx.drawImage(canvas, k * 122, 25 + row * 122, 121, 121);
              }
            }
            result.push({ id, clip, changed, border });
          }
        }
        renderer.dispose();
        return result;
      },
      { ids, clips },
    );
    await page.screenshot({ path: "docs/qa/poses.png" });
    fs.writeFileSync(
      "docs/qa/pose-checks.json",
      JSON.stringify(report, null, 2) + "\n",
    );
    const failures = report.filter((x) => x.border || !x.changed);
    console.log("Checked", report.length, "clips. Issues:", failures);
    if (failures.length) process.exitCode = 1;
  } finally {
    await browser.close();
  }
})();
