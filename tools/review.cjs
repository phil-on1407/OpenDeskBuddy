const { chromium } = require(
  require.resolve("playwright", { paths: [__dirname + "/../app"] }),
);
(async () => {
  const browser = await chromium.launch({
    args: ["--enable-unsafe-swiftshader"],
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 1152, height: 320 },
    });
    page.on("pageerror", (e) => console.error(e));
    page.on("console", (msg) => {
      if (msg.type() === "error") console.error(msg.text());
    });
    await page.route("http://127.0.0.1:1432/", (route) =>
      route.fulfill({
        contentType: "text/html",
        body: "<!doctype html><body></body>",
      }),
    );
    await page.goto("http://127.0.0.1:1432/");
    for (const id of process.argv.slice(2)) {
      await page.evaluate(async (id) => {
        const { BuddyRenderer } =
          await import("/src/renderer/BuddyRenderer.ts");
        document.body.replaceChildren();
        document.body.style = "display:flex;align-items:flex-end";
        for (const size of [96, 160, 320, 96, 160, 320]) {
          const el = document.createElement("canvas");
          el.style =
            "width:" +
            size +
            "px;height:" +
            size +
            "px;background:" +
            (document.body.children.length < 3 ? "#fff" : "#221c32");
          document.body.appendChild(el);
          const r = new BuddyRenderer(
            () => {},
            () => {},
          );
          r.mount(el);
          r.resize(size);
          r.suspend(false);
          await r.loadPack(id);
          window.review = r;
        }
      }, id);
      await page.waitForFunction(
        () => document.querySelectorAll("canvas[data-pack]").length === 6,
        null,
        { timeout: 5500 },
      );
      await page.screenshot({ path: "art/review/" + id + "/runtime.png" });
      console.log(
        id,
        await page.evaluate(() => [
          review.gpu.info.render.calls,
          review.gpu.info.render.triangles,
          review.actions.size,
        ]),
      );
      await page.reload();
    }
  } finally {
    await browser.close();
  }
})();
