// Browser-only harness: injects Tauri mocks through Playwright routes, never into the app bundle.
import { chromium } from "playwright";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import assert from "node:assert/strict";
const root = resolve(import.meta.dirname, "../..");
const fixture = JSON.parse(
  readFileSync(resolve(root, "fixtures/settings-v1.json"), "utf8"),
);
const browser = await chromium.launch({ headless: true });
const errors = [];
async function setup(options = {}) {
  const page = await browser.newPage({
    viewport: { width: 1020, height: 790 },
    colorScheme: "light",
    ...options,
  });
  page.on("pageerror", (error) => {
    errors.push(error.message);
    console.error("PAGE ERROR", error.stack);
  });

  await page.route("http://127.0.0.1:1432/", async (route) => {
    const response = await route.fetch();
    const html = await response.text();
    await route.fulfill({
      response,
      body: html.replace(
        /src="\/src\/main.tsx[^"]*"/,
        'src="/__gallery_qa.js"',
      ),
    });
  });
  await page.route("**/__gallery_qa.js", (route) =>
    route.fulfill({
      contentType: "application/javascript",
      body: `
    import { mockIPC, mockWindows } from '/node_modules/@tauri-apps/api/mocks.js';
    import { emit, listen } from '/node_modules/@tauri-apps/api/event.js';
    window.qa = { calls: [], previews: [], fail: '', emit };
    let snapshot = { revision: 2, settings: ${JSON.stringify(fixture)}, visible: true, storageError: null };
    const persisted = localStorage.getItem('qa-settings');
    if (persisted) snapshot = JSON.parse(persisted);
    mockWindows('settings');
    mockIPC(async (cmd, args) => {
      if(cmd==='chat_key'){
        window.qa.calls.push({cmd,provider:args.provider,removed:args.secret===null})
        if(args.secret==='bad-key')throw 'Provider HTTP 401'
        return [args.provider+'-first',args.provider+'-second']
      }
      if(cmd==='chat_key_saved')return false
      window.qa.calls.push({cmd, args});
      if(cmd==='chat_models'){
        if(args.provider==='groq')throw 'Provider HTTP 401'
        if(args.provider==='openai')await new Promise(r=>window.qa.resolveModels=r)
        return [args.provider+'-first',args.provider+'-second']
      }
      if (cmd === 'pack_list') return [];
      if (cmd === 'get_snapshot') return structuredClone(snapshot);
      if (cmd === 'update_settings') {
        if (window.qa.fail) throw window.qa.fail;
        snapshot.revision += 1;
        snapshot.settings = { ...snapshot.settings, ...args.patch, revision: snapshot.revision };
        localStorage.setItem('qa-settings', JSON.stringify(snapshot));
        await emit('state_changed', structuredClone(snapshot));
        return structuredClone(snapshot);
      }
    }, {shouldMockEvents: true});
    await listen('buddy_preview', ({payload}) => window.qa.previews.push(payload));
    await import('/src/main.tsx');
  `,
    }),
  );
  await page.goto("http://127.0.0.1:1432/");
  await page.getByRole("button", { name: "Companion", exact: true }).click();
  await page.getByRole("radio", { name: /^Owl/ }).waitFor();
  await page
    .locator(".buddy-art img")
    .evaluateAll((images) =>
      Promise.all(images.map((image) => image.decode())),
    );
  return page;
}
try {
  const page = await setup();
  await page.screenshot({
    path: resolve(root, "../docs/qa/gallery-light.png"),
    fullPage: true,
    animations: "disabled",
  });
  await page.setViewportSize({ width: 900, height: 650 });
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollHeight <= innerHeight,
    ),
    "Native gallery fits height",
  );
  await page.screenshot({
    path: resolve(root, "../docs/qa/gallery-native-size.png"),
    fullPage: true,
    animations: "disabled",
  });
  assert.equal(await page.getByRole("radio").count(), 6);
  await page.getByRole("radio", { name: /^Mochi/ }).click();
  await page.getByRole("button", { name: "Headphones during focus" }).click();
  await page.waitForFunction(
    () => window.qa.previews.at(-1)?.headphones === true,
  );
  await page.getByRole("button", { name: "Pixel", exact: true }).click();
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollHeight <= innerHeight,
    ),
    "Native Mochi controls fit height",
  );
  await page.waitForFunction(() => window.qa.previews.at(-1)?.pixel === true);
  assert.equal(
    await page.evaluate(
      () => window.qa.calls.filter((c) => c.cmd === "update_settings").length,
    ),
    0,
  );
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  assert.equal(
    await page
      .getByRole("radio", { name: /^Owl/ })
      .getAttribute("aria-checked"),
    "true",
  );
  await page.waitForFunction(() => window.qa.previews.at(-1) === null);
  await page.getByRole("radio", { name: /^Owl/ }).focus();
  await page.keyboard.press("ArrowRight");
  assert.equal(
    await page
      .getByRole("radio", { name: /^Dragon/ })
      .getAttribute("aria-checked"),
    "true",
  );
  await page.keyboard.press("Escape");
  assert.equal(
    await page
      .getByRole("radio", { name: /^Owl/ })
      .getAttribute("aria-checked"),
    "true",
  );
  await page.getByRole("radio", { name: /^Mochi/ }).click();
  await page.getByRole("button", { name: "Pixel", exact: true }).click();
  await page.getByRole("button", { name: "Apply", exact: true }).click();
  await page.getByText("Changes saved", { exact: true }).waitFor();
  const savedCall = await page.evaluate(() =>
    window.qa.calls.find((c) => c.cmd === "update_settings"),
  );
  assert.equal(savedCall.args.expectedRevision, 2);
  assert.deepEqual(savedCall.args.patch, { buddyId: "mochi", pixel: true });
  await page.reload();
  await page.getByRole("button", { name: "Companion", exact: true }).click();
  await page.getByRole("button", { name: "Pixel", exact: true }).waitFor();
  assert.equal(
    await page
      .getByRole("button", { name: "Pixel", exact: true })
      .getAttribute("aria-pressed"),
    "true",
  );
  await page.getByRole("radio", { name: /^Dragon/ }).click();
  await page.evaluate(() => window.qa.emit("settings_closed"));
  await page.locator('#buddy-mochi[aria-checked="true"]').waitFor();
  assert.equal(
    await page
      .getByRole("radio", { name: /^Mochi/ })
      .getAttribute("aria-checked"),
    "true",
  );
  await page.getByRole("radio", { name: /^Dragon/ }).click();
  await page.evaluate(() => {
    window.qa.fail = "permission denied";
  });
  await page.getByRole("button", { name: "Apply", exact: true }).click();
  await page
    .getByRole("alert")
    .filter({ hasText: "Permission was denied" })
    .waitFor();
  assert.equal(
    await page
      .getByRole("radio", { name: /^Dragon/ })
      .getAttribute("aria-checked"),
    "true",
  );
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await page.getByRole("button", { name: "Integrations", exact: true }).click();
  await page.getByRole("button", { name: "Start focus", exact: true }).click();
  await page.getByRole("button", { name: "Open chat", exact: true }).click();
  assert.ok(
    await page.evaluate(() =>
      window.qa.calls.some(
        (c) => c.cmd === "focus_action" && c.args.action === "start",
      ),
    ),
  );
  assert.ok(
    await page.evaluate(() =>
      window.qa.calls.some((c) => c.cmd === "open_chat"),
    ),
  );
  await page.evaluate(() => (window.qa.fail = ""));
  const enable = page.getByRole("switch", { name: /AI chat/ });
  await enable.click();
  await page.getByRole("button", { name: "Apply", exact: true }).click();
  const provider = page.getByRole("combobox", { name: "Provider" });
  await provider.waitFor();
  assert.equal(await provider.locator("option").count(), 12);
  assert.equal(
    await page.evaluate(
      () => window.qa.calls.filter((c) => c.cmd === "chat_models").length,
    ),
    0,
  );
  const key = page.locator("#llm-key");
  await page.locator("#llm-model").fill("deepseek-flash");
  await page.getByText("Model and provider do not match").waitFor();
  assert.ok(
    await page.getByRole("button", { name: "Apply", exact: true }).isDisabled(),
  );
  await page.screenshot({
    path: resolve(root, "../docs/qa/provider-mismatch.png"),
    animations: "disabled",
  });
  await page.getByRole("button", { name: "Switch to DeepSeek" }).click();
  assert.equal(await provider.inputValue(), "deepseek");
  assert.equal(await page.locator("#llm-model").inputValue(), "deepseek-flash");
  await key.fill("bad-key");
  await page.getByRole("button", { name: "Save & load models" }).click();
  await page.getByText(/New key not saved/).waitFor();
  await provider.selectOption("openai");
  await key.fill("fixture-never-return");
  await provider.selectOption("deepseek");
  assert.equal(await key.inputValue(), "");
  await key.fill("fixture-never-return");
  await page.getByRole("button", { name: "Save & load models" }).click();
  await page.locator("#llm-model").selectOption("deepseek-second");
  assert.equal(await key.inputValue(), "");
  await page.getByRole("button", { name: "Apply", exact: true }).click();
  await page.getByText("Changes saved", { exact: true }).waitFor();
  assert.ok(
    await page.evaluate(
      () =>
        !localStorage.getItem("qa-settings").includes("fixture-never-return"),
    ),
  );
  await page.reload();
  await page.getByRole("button", { name: "Companion", exact: true }).click();
  await page.getByRole("button", { name: "Integrations", exact: true }).click();
  assert.equal(await provider.inputValue(), "deepseek");
  assert.equal(
    await page.locator("#llm-model").inputValue(),
    "deepseek-second",
  );
  await page.getByRole("button", { name: "Load models", exact: true }).click();
  await page.getByRole("combobox", { name: "Model", exact: true }).waitFor();
  await page.screenshot({
    path: resolve(root, "../docs/qa/models.png"),
    animations: "disabled",
  });
  await provider.selectOption("openai");
  await page.getByRole("button", { name: "Load models", exact: true }).click();
  await page.waitForFunction(() => !!window.qa.resolveModels);
  await provider.selectOption("anthropic");
  await page.evaluate(() => window.qa.resolveModels());
  await page.getByRole("button", { name: "Load models", exact: true }).click();
  await page.locator("#llm-model").selectOption("anthropic-first");
  assert.equal(
    await page.locator("#llm-model option[value=openai-first]").count(),
    0,
  );
  await page.getByRole("button", { name: "Forget key" }).click();
  await page.getByText("Key removed from this device.").waitFor();
  await provider.selectOption("groq");
  await page.getByRole("button", { name: "Load models", exact: true }).click();
  await page.getByText("Check your API key and account permissions.").waitFor();
  await provider.selectOption("remote");
  await page.getByLabel("HTTPS API base").fill("https://example.invalid/v1");
  await page.locator("#llm-model").fill("manual-test");
  await provider.selectOption("ollama");
  assert.equal(await key.count(), 0);
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await page.getByRole("button", { name: "Companion", exact: true }).click();
  await page.evaluate(() => window.qa.emit("configure_ai"));
  await provider.waitFor();
  console.log(
    "PASS: model picker, stale response, API key separation/removal, manual ID, 401, Ollama, reload, chat shortcut",
  );
  await page.getByRole("button", { name: "Companion", exact: true }).click();
  await page.emulateMedia({ colorScheme: "dark" });
  await page.mouse.move(0, 0);
  await page.screenshot({
    path: resolve(root, "../docs/qa/gallery-dark.png"),
    fullPage: true,
    animations: "disabled",
  });
  await page.getByLabel("Language", { exact: true }).first().selectOption("vi");
  await page.screenshot({
    path: resolve(root, "../docs/qa/gallery-vi.png"),
    fullPage: true,
    animations: "disabled",
  });
  await page.setViewportSize({ width: 640, height: 800 });
  assert.equal(
    await page
      .locator(".buddy-grid")
      .evaluate(
        (el) => getComputedStyle(el).gridTemplateColumns.split(" ").length,
      ),
    2,
  );
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await page.screenshot({
    path: resolve(root, "../docs/qa/gallery-narrow-vi.png"),
    fullPage: true,
    animations: "disabled",
  });
  await page.getByRole("button", { name: "Hành vi", exact: true }).click();
  await page.screenshot({
    path: resolve(root, "../docs/qa/gallery-behavior-vi.png"),
    fullPage: true,
    animations: "disabled",
  });
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await page.getByRole("button", { name: "Tích hợp", exact: true }).click();
  await page
    .getByLabel("Nhà cung cấp", { exact: true })
    .selectOption("anthropic");
  await page.getByRole("button", { name: "Tải model", exact: true }).click();
  await page.locator("#llm-model").selectOption("anthropic-first");
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await page.screenshot({
    path: resolve(root, "../docs/qa/models-vi.png"),
    animations: "disabled",
  });
  await page
    .getByLabel("API key", { exact: true })
    .fill("synthetic-test-value");
  await page.evaluate(() => window.qa.emit("settings_closed"));
  await page.waitForFunction(
    () => document.querySelector("#llm-key")?.value === "",
  );
  await page.close();
  const scaled = await setup({ deviceScaleFactor: 1.5 });
  await scaled.screenshot({
    path: resolve(root, "../docs/qa/gallery-scale-150.png"),
    fullPage: true,
    animations: "disabled",
  });
  await scaled.getByRole("button", { name: "More buddies" }).click();
  assert.equal(await scaled.getByRole("radio").count(), 8);
  await scaled.getByRole("radio", { name: /^Codex Fox/ }).click();
  await scaled.waitForFunction(
    () => window.qa.previews.at(-1)?.buddyId === "codex-fox",
  );
  await scaled
    .locator(".buddy-art img")
    .evaluateAll((images) => Promise.all(images.map((img) => img.decode())));
  await scaled.screenshot({
    path: resolve(root, "../docs/qa/gallery-all.png"),
    fullPage: true,
    animations: "disabled",
  });
  await scaled.close();
  const missing = await setup();
  await missing.route("**/buddies/dragon/poster.png", (route) =>
    route.fulfill({ status: 404, body: "" }),
  );
  await missing.reload();
  await missing.getByRole("button", { name: "Companion", exact: true }).click();
  await missing.getByText("Poster unavailable", { exact: true }).waitFor();
  await missing.getByRole("radio", { name: /^Dragon/ }).click();
  assert.equal(
    await missing
      .getByRole("radio", { name: /^Dragon/ })
      .getAttribute("aria-checked"),
    "true",
  );
  await missing.close();
  assert.deepEqual(errors, []);
  console.log(
    "PASS: gallery six posters; draft preview; cancel; keyboard; Escape; Apply revision; persisted reload; close reset; permission failure; launchers; light/dark/vi; 2-column layout; 150% browser scale; extras; missing poster. Native OS behavior NOT TESTED.",
  );
} finally {
  await browser.close();
}
