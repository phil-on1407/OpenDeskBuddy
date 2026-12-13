const { chromium } = require(
  require.resolve("playwright", { paths: [__dirname + "/../app"] }),
);
const fs = require("node:fs");
(async () => {
  const browser = await chromium.launch({
    args: ["--enable-unsafe-swiftshader"],
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 192, height: 192 },
    });
    const url = "http://127.0.0.1:1432/";
    await page.route(url, (r) =>
      r.fulfill({
        contentType: "text/html",
        body: "<!doctype html><canvas></canvas>",
      }),
    );
    await page.goto(url);
    const record = await page.evaluate(async (ids) => {
      const { BuddyRenderer } = await import("/src/renderer/BuddyRenderer.ts");
      const canvas = document.querySelector("canvas");
      const live = new Set();
      const add = canvas.addEventListener.bind(canvas),
        remove = canvas.removeEventListener.bind(canvas);
      canvas.addEventListener = (k, fn, ...args) => {
        live.add(fn);
        add(k, fn, ...args);
      };
      canvas.removeEventListener = (k, fn, ...args) => {
        live.delete(fn);
        remove(k, fn, ...args);
      };
      let fallback = true;
      const r = new BuddyRenderer(
        () => {},
        (value) => {
          fallback = value;
        },
      );
      r.mount(canvas);
      r.resize(192);
      r.suspend(false);
      const gl = r.gpu.getContext(),
        debug = gl.getExtension("WEBGL_debug_renderer_info");
      const renderer = debug && gl.getParameter(debug.UNMASKED_RENDERER_WEBGL);
      const frames = [],
        memory = [];
      const next = () =>
        new Promise((resolve) => requestAnimationFrame(resolve));
      const ready = async () => {
        for (let i = 0; i < 180; i++) {
          if (!fallback) return;
          await next();
        }
        throw Error("No model");
      };
      for (let i = 0; i < 50; i++) {
        await r.loadPack(ids[i % ids.length]);
        await ready();
        r.play(["focus", "sleep", "drag", "error", "perch", "wave"][i % 6]);
        if (i === 0 || i % 10 === 9)
          memory.push({
            load: i + 1,
            ...r.gpu.info.memory,
            listeners: live.size,
            contexts: Number(gl === r.gpu.getContext()),
          });
      }
      for (const clip of ["idle", "drag", "focus", "sleep"]) {
        r.play(clip);
        let t = performance.now();
        const delta = [];
        const original = r.gpu.render.bind(r.gpu);
        r.gpu.render = (...args) => {
          const now = performance.now();
          delta.push(now - t);
          t = now;
          original(...args);
        };
        await new Promise((resolve) =>
          setTimeout(resolve, clip === "sleep" ? 3300 : 2200),
        );
        r.gpu.render = original;
        delta.shift();
        delta.sort((a, b) => a - b);
        frames.push({
          clip,
          samples: delta.length,
          p50: delta[Math.floor(delta.length * 0.5)],
          p95: delta[Math.floor(delta.length * 0.95)],
        });
      }
      r.suspend(true);
      const before = r.gpu.info.render.frame;
      await new Promise((resolve) => setTimeout(resolve, 500));
      const suspended = r.gpu.info.render.frame === before;
      r.suspend(false);
      const lose = gl.getExtension("WEBGL_lose_context");
      if (lose) {
        lose.loseContext();
        await new Promise((resolve) => setTimeout(resolve, 300));
        if (!fallback) throw Error("context loss");
        lose.restoreContext();
        await ready();
      }
      await r.loadPack("test-invalid", "/missing.glb");
      const invalidFallback = fallback;
      r.dispose();
      return {
        renderer,
        frames,
        memory,
        suspended,
        contextRestored: !!lose,
        invalidFallback,
        listenersAfterDispose: live.size,
      };
    }, fs.readdirSync("assets/buddies").sort());
    fs.writeFileSync(
      "docs/profile.json",
      JSON.stringify(record, null, 2) + "\n",
    );
    console.log(record);
    if (
      !record.suspended ||
      !record.invalidFallback ||
      record.listenersAfterDispose ||
      record.memory.some(
        (m) => m.geometries !== 2 || m.listeners !== record.memory[0].listeners,
      )
    )
      process.exitCode = 1;
  } finally {
    await browser.close();
  }
})();
