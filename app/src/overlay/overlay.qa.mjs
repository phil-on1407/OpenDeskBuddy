// Browser-only IPC fixtures. Native window management and provider network behavior are not simulated evidence.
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
const report = {
  runId: "qa-demo",
  summary: "3 tests failed. Take a look?",
  success: false,
  counts: { passed: 12, failed: 3, skipped: 1 },
  failures: [
    "settings preserves revision",
    "focus resumes remaining time",
    "drag restores pointer interaction",
  ],
};
async function setup(label, viewport) {
  const page = await browser.newPage({ viewport, colorScheme: "light" });
  page.on("pageerror", (error) => {
    errors.push(`${label}: ${error.message}`);
    console.error(error.message);
  });
  await page.route("http://127.0.0.1:1432/", async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      body: (await response.text()).replace(
        /src="\/src\/main.tsx[^"]*"/,
        'src="/__overlay_qa.js"',
      ),
    });
  });
  await page.route("**/__overlay_qa.js", (route) =>
    route.fulfill({
      contentType: "application/javascript",
      body: `
 import {mockIPC,mockWindows} from '/node_modules/@tauri-apps/api/mocks.js';
 import {emit} from '/node_modules/@tauri-apps/api/event.js';
 const settings=${JSON.stringify(fixture)};
 settings.onboarded=false; settings.motion='reduced';
 settings.focus={...settings.focus,status:'idle',phase:'work',durationMinutes:25,breakMinutes:5,remainingMs:1500000,sessionDurationMs:1500000,endsAt:null};
 let snapshot={revision:2,settings,visible:true,storageError:null};
 window.qa={calls:[],emit,fail:false,report:${JSON.stringify(report)},push:async patch=>{snapshot={...snapshot,revision:snapshot.revision+1,settings:{...snapshot.settings,...patch}};await emit('state_changed',structuredClone(snapshot));},get:()=>snapshot};
 mockWindows(${JSON.stringify(label)});
 mockIPC(async(cmd,args)=>{
 window.qa.calls.push({cmd,args});
 if(cmd==='get_snapshot') return structuredClone(snapshot);
 if(cmd==='update_settings'){await window.qa.push(args.patch);return structuredClone(snapshot);}
 if(cmd==='behavior')return {clip:args.reaction||'idle',generation:0,blink:false};
 if(cmd==='get_dev_event')return window.qa.report;

 if(cmd==='chat_summary')return 'Demo test summary: 3 failed, 12 passed.';
 if(cmd==='send_chat'){if(window.qa.answer){await emit('chat_chunk',{id:args.request.id,text:window.qa.answer});return;}if(window.qa.fail)throw 'Provider unavailable (QA fixture)';await emit('chat_chunk',{id:args.request.id,text:'Take one small step. '});await emit('chat_chunk',{id:args.request.id,text:'You can do this.'});return;}
 if(cmd==='focus_action'){
 if(window.qa.fail)throw 'Focus unavailable (QA fixture)';
 const f={...snapshot.settings.focus};const action=args.action;
 if(action==='configure'){if(args.durationMinutes)f.durationMinutes=args.durationMinutes;if(args.breakMinutes)f.breakMinutes=args.breakMinutes;}
 if(action==='start'||action==='resume'||action==='break'){f.status='running';if(action!=='resume')f.remainingMs=(action==='break'?f.breakMinutes:f.durationMinutes)*60000;f.endsAt=Date.now()+f.remainingMs;f.sessionDurationMs=f.remainingMs;if(action==='break')f.phase='break';}
 if(action==='pause'){f.remainingMs=Math.max(0,f.endsAt-Date.now());f.endsAt=null;f.status='paused';}
 if(action==='cancel'||action==='done'){f.status='idle';f.phase='work';f.endsAt=null;}
 await window.qa.push({focus:f});
 }
 },{shouldMockEvents:true});
 await import('/src/main.tsx');
 `,
    }),
  );
  await page.goto("http://127.0.0.1:1432/");
  return page;
}
async function shot(page, name) {
  await page.screenshot({
    path: resolve(root, `../docs/qa/${name}.png`),
    fullPage: true,
    animations: "disabled",
    omitBackground: true,
  });
}
try {
  const focus = await setup("focus", { width: 300, height: 400 });
  await focus
    .getByRole("button", { name: "Start focus", exact: true })
    .waitFor();
  assert.equal(await focus.getByRole("timer").innerText(), "25:00");
  await focus
    .getByRole("button", { name: "Longer focus", exact: true })
    .click();
  await focus.getByRole("timer", { name: "26:00", exact: true }).waitFor();
  await focus.getByRole("button", { name: "Start focus", exact: true }).click();
  await focus.getByRole("button", { name: "Pause", exact: true }).waitFor();
  assert.notEqual(await focus.getByRole("timer").innerText(), "26:01");
  await shot(focus, "focus-running");
  await focus.getByRole("button", { name: "Pause", exact: true }).click();
  await focus.getByText("Paused", { exact: true }).waitFor();
  assert.equal(
    await focus
      .getByRole("button", { name: "Longer focus", exact: true })
      .isDisabled(),
    true,
  );
  await focus.getByRole("button", { name: "Resume", exact: true }).click();
  await focus.getByRole("button", { name: "Pause", exact: true }).waitFor();
  await focus.getByRole("button", { name: "Stop", exact: true }).click();
  await focus
    .getByRole("button", { name: "Start focus", exact: true })
    .waitFor();
  await focus.evaluate(() =>
    window.qa.push({
      focus: {
        ...window.qa.get().settings.focus,
        status: "finished",
        remainingMs: 0,
        endsAt: null,
      },
    }),
  );
  await focus.getByText("Complete", { exact: true }).waitFor();
  await shot(focus, "focus-complete");
  await focus
    .getByRole("button", { name: "Take a break", exact: true })
    .click();
  await focus.getByRole("heading", { name: "Break time" }).waitFor();
  await focus.evaluate(() => {
    window.qa.fail = true;
  });
  await focus.getByRole("button", { name: "Pause", exact: true }).click();
  await focus
    .getByRole("alert")
    .filter({ hasText: "Focus unavailable" })
    .waitFor();
  await focus.evaluate(() => window.qa.push({ language: "vi" }));
  await focus.getByRole("heading", { name: "Giờ nghỉ" }).waitFor();
  await focus.evaluate(() =>
    window.qa.emit("focus_anchor", { flipped: true, arrow: 80 }),
  );
  await focus.locator(".focus-flipped").waitFor();
  await shot(focus, "focus-vi-error");
  await focus.close();
  const bubble = await setup("bubble", { width: 280, height: 100 });
  await bubble.getByText("Hello! / Xin chào!", { exact: true }).waitFor();
  await bubble.evaluate(() => window.qa.emit("dev_event", window.qa.report));
  await bubble
    .getByRole("button", { name: "Show failures / Xem lỗi" })
    .waitFor();
  await shot(bubble, "bubble-failure-summary");
  await bubble.getByRole("button", { name: "Show failures / Xem lỗi" }).click();
  await bubble
    .getByRole("region", { name: "Test failures / Kiểm thử lỗi" })
    .waitFor();
  await bubble.setViewportSize({ width: 360, height: 330 });
  assert.equal(await bubble.locator(".dev-failures li").count(), 3);
  assert.ok(
    await bubble.evaluate(() =>
      window.qa.calls.some((c) => c.cmd === "show_dev_failures"),
    ),
  );
  await shot(bubble, "bubble-failure-details");
  await bubble.getByRole("button", { name: "Close / Đóng" }).click();
  await bubble.locator(".dev-failures").waitFor({ state: "hidden" });
  assert.ok(
    await bubble.evaluate(() =>
      window.qa.calls.some((c) => c.cmd === "close_dev_failures"),
    ),
  );
  await bubble.close();
  const chat = await setup("chat", { width: 420, height: 560 });
  await chat.getByRole("button", { name: "Set up AI" }).click();
  assert.equal(await chat.locator("textarea").count(), 0);
  assert.ok(
    await chat.evaluate(() =>
      window.qa.calls.some((c) => c.cmd === "open_ai_settings"),
    ),
  );
  await shot(chat, "chat-setup");
  await chat.evaluate(() =>
    window.qa.push({
      integrations: {
        ...window.qa.get().settings.integrations,
        ai: true,
        llm: { provider: "openai", model: "deepseek-flash", base: "" },
      },
    }),
  );
  await chat.getByText("Check your provider").waitFor();
  assert.equal(await chat.locator("form").count(), 0);
  await chat.getByRole("button", { name: "Fix AI settings" }).click();
  assert.equal(
    await chat.evaluate(
      () => window.qa.calls.filter((c) => c.cmd === "send_chat").length,
    ),
    0,
  );
  await shot(chat, "chat-mismatch");
  await chat.evaluate(() =>
    window.qa.push({
      integrations: {
        ...window.qa.get().settings.integrations,
        ai: true,
        llm: { provider: "anthropic", base: "", model: "claude-test" },
      },
    }),
  );
  await chat.getByText("claude-test").waitFor();
  await chat
    .getByRole("textbox", { name: "Message", exact: true })
    .fill("Help me focus on one small task.");
  await chat.getByRole("button", { name: "Send", exact: true }).click();
  await chat
    .getByText("Take one small step. You can do this.", { exact: true })
    .waitFor();
  assert.equal(
    await chat.evaluate(
      () =>
        window.qa.calls.find((c) => c.cmd === "send_chat").args.request
          .provider,
    ),
    "anthropic",
  );
  await shot(chat, "chat-provider");
  await chat
    .getByRole("button", { name: "Attach test summary", exact: true })
    .click();
  await chat
    .getByRole("textbox", { name: "Message", exact: true })
    .fill("Explain this");
  await chat.getByRole("button", { name: "Send", exact: true }).click();
  await chat.waitForFunction(
    () => window.qa.calls.filter((c) => c.cmd === "send_chat").length === 2,
  );
  assert.match(
    await chat.evaluate(
      () =>
        window.qa.calls.filter((c) => c.cmd === "send_chat").at(-1).args.request
          .text,
    ),
    /3 failed, 12 passed/,
  );
  await chat.evaluate(() => {
    window.qa.fail = true;
  });
  await chat.getByRole("button", { name: "Retry", exact: true }).click();
  await chat
    .getByRole("status")
    .filter({ hasText: "Provider unavailable" })
    .waitFor();
  assert.equal(await chat.getByText("No response").count(), 0);
  await shot(chat, "chat-provider-error");
  await chat.getByRole("button", { name: "Clear", exact: true }).click();
  assert.equal(await chat.locator(".chat-feed article").count(), 0);
  assert.equal(
    await chat.evaluate(
      () => window.qa.get().settings.integrations.focusNotifications,
    ),
    false,
  );
  assert.equal(
    await chat.evaluate(() =>
      window.qa.calls.some((c) => c.cmd === "chat_models"),
    ),
    false,
  );
  await chat.evaluate(() => {
    window.qa.fail = false;
    window.qa.answer =
      '**Safe** <img src="https://remote.test/track"> [run](javascript:alert(1))';
  });
  await chat
    .getByRole("textbox", { name: "Message", exact: true })
    .fill("Show safe Markdown");
  await chat.getByRole("button", { name: "Send", exact: true }).click();
  await chat
    .locator(".chat-answer strong")
    .filter({ hasText: "Safe" })
    .waitFor();
  assert.equal(
    await chat
      .locator(".chat-answer img, .chat-answer a, .chat-answer script")
      .count(),
    0,
  );
  await shot(chat, "chat-safe-markdown");
  await chat.getByRole("button", { name: "Clear", exact: true }).click();
  await chat.evaluate(async () => {
    const old = window.qa.calls.filter((c) => c.cmd === "send_chat").at(-1).args
      .request.id;
    await window.qa.emit("chat_chunk", { id: old, text: "stale response" });
  });
  assert.equal(await chat.locator(".chat-feed article").count(), 0);
  await chat.evaluate(() =>
    window.qa.push({
      integrations: {
        ...window.qa.get().settings.integrations,
        ai: true,
        llm: { provider: "deepseek", base: "", model: "deepseek-test" },
      },
    }),
  );
  await chat.getByText("deepseek-test").waitFor();
  await chat.evaluate(() =>
    window.qa.push({
      integrations: { ...window.qa.get().settings.integrations, ai: false },
    }),
  );
  await chat.getByRole("button", { name: "Set up AI" }).waitFor();
  assert.equal(await chat.locator("textarea").count(), 0);
  await chat.evaluate(() =>
    window.qa.push({
      integrations: {
        ...window.qa.get().settings.integrations,
        ai: true,
        llm: { provider: "deepseek", base: "", model: "deepseek-flash" },
      },
    }),
  );
  const editor = chat.getByRole("textbox", { name: "Message", exact: true });
  await editor.focus();
  const before = await chat.evaluate(
    () => window.qa.calls.filter((c) => c.cmd === "send_chat").length,
  );
  const cdp = await chat.context().newCDPSession(chat);
  const compose = async (text) =>
    cdp.send("Input.imeSetComposition", {
      text,
      selectionStart: text.length,
      selectionEnd: text.length,
    });
  await compose("hoc");
  await compose("học");
  await editor.dispatchEvent("keydown", {
    key: "Enter",
    code: "Enter",
    isComposing: true,
    keyCode: 229,
  });
  await chat.evaluate(() => window.qa.push({ sizeDip: 161 }));
  assert.equal(await editor.inputValue(), "học");
  await cdp.send("Input.insertText", { text: "học" });
  await cdp.send("Input.insertText", { text: " " });
  await compose("bai");
  await compose("bài");
  await cdp.send("Input.insertText", { text: "bài 10 " });
  await compose("phut");
  await compose("phút");
  await cdp.send("Input.insertText", { text: "phút".normalize("NFD") });
  await editor.dispatchEvent("keydown", {
    key: "Enter",
    code: "Enter",
    keyCode: 229,
  });
  assert.equal((await editor.inputValue()).normalize("NFC"), "học bài 10 phút");
  assert.equal(
    await chat.evaluate(
      () => window.qa.calls.filter((c) => c.cmd === "send_chat").length,
    ),
    before,
  );
  await shot(chat, "chat-vietnamese");
  await editor.press("Enter");
  await chat.waitForFunction(
    (n) =>
      window.qa.calls.filter((c) => c.cmd === "send_chat").length === n + 1,
    before,
  );
  assert.equal(
    await chat.evaluate(
      () =>
        window.qa.calls.filter((c) => c.cmd === "send_chat").at(-1).args.request
          .text,
    ),
    "học bài 10 phút",
  );
  assert.equal(await editor.inputValue(), "");
  console.log(
    "PASS: Vietnamese IME composition, marked Enter, Unicode normalization and send",
  );
  await chat.close();
  const buddy = await setup("buddy", { width: 192, height: 192 });
  await buddy.getByAltText("owl", { exact: true }).waitFor();
  await buddy.waitForFunction(() =>
    window.qa.calls.some(
      (c) => c.cmd === "update_settings" && c.args.patch.onboarded,
    ),
  );
  assert.equal(
    await buddy.evaluate(
      () => window.qa.calls.filter((c) => c.cmd === "show_bubble").length,
    ),
    1,
  );
  await shot(buddy, "buddy-owl-reduced");
  await buddy.mouse.move(70, 70);
  await buddy.mouse.down();
  await buddy.mouse.move(90, 90);
  await buddy.mouse.up();
  await buddy.waitForFunction(
    () =>
      window.qa.calls.some((c) => c.cmd === "begin_drag") &&
      window.qa.calls.some((c) => c.cmd === "end_drag"),
  );
  await buddy.locator(".overlay").click({ button: "right" });
  await buddy.waitForFunction(() =>
    window.qa.calls.some((c) => c.cmd === "open_context_menu"),
  );
  await buddy.locator(".overlay").dblclick();
  await buddy.waitForFunction(() =>
    window.qa.calls.some((c) => c.cmd === "open_chat"),
  );
  await buddy.evaluate(() =>
    window.qa.emit("buddy_preview", {
      ...window.qa.get().settings,
      buddyId: "mochi",
      pixel: true,
    }),
  );
  await buddy.getByAltText("mochi", { exact: true }).waitFor();
  assert.match(
    await buddy.getByAltText("mochi").getAttribute("src"),
    /pixel.png$/,
  );
  await shot(buddy, "buddy-mochi-pixel");
  await buddy.evaluate(() => window.qa.emit("buddy_preview", null));
  await buddy.getByAltText("owl", { exact: true }).waitFor();
  await buddy.close();
  assert.deepEqual(errors, []);
  console.log(
    "PASS: focus configure/start/pause/resume/stop/finish/break/error/VI/anchor; developer failure summary/details/close; provider selection and chat chunks/attachment/retry/error/clear; buddy reduced poster/onboarding once/drag/context menu/chat/preview/pixel/cancel. Native lifecycle, real timer engine, real provider and real GLB rendering NOT TESTED by this harness.",
  );
} finally {
  await browser.close();
}
