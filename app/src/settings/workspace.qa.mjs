import { chromium } from "playwright";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import assert from "node:assert/strict";
const root = resolve(import.meta.dirname, "../..");
const prefs = JSON.parse(
  readFileSync(resolve(root, "fixtures/settings-v1.json"), "utf8"),
);
const browser = await chromium.launch();
const errors = [];
const url = "http://127.0.0.1:1432/";
async function setup(label, ready, language = "vi") {
  const page = await browser.newPage({
    viewport:
      label === "chat"
        ? { width: 380, height: 530 }
        : { width: 900, height: 650 },
  });
  page.setDefaultTimeout(5000);
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route(url, async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      body: (await response.text()).replace(
        /src="\/src\/main.tsx[^"]*"/,
        'src="/__workspace_qa.js"',
      ),
    });
  });
  await page.route("**/__workspace_qa.js", (route) =>
    route.fulfill({
      contentType: "application/javascript",
      body: `
  import {mockIPC,mockWindows} from "/node_modules/@tauri-apps/api/mocks.js";
  import {emit} from "/node_modules/@tauri-apps/api/event.js";
  const settings=${JSON.stringify(prefs)}
  settings.language="${language}"
  settings.integrations.ai=${ready}
  settings.integrations.llm={provider:"deepseek",base:"",model:"deepseek-flash"}
  const seed={id:1,name:"Build app",phrase:"Mình cần build app",autoOpen:true,targets:[{kind:"codex",folder:"/Projects/DeskBuddy"},{kind:"link",url:"https://www.youtube.com/playlist?list=demo"}]}
  window.qa={items:${label === "chat"}?[seed]:[],key:${ready},calls:[],emit,confirm:false}
  mockWindows("${label}")
  mockIPC(async(cmd,args)=>{
   const q=window.qa
   q.calls.push({cmd,args})
   if(cmd==="get_snapshot")return {settings,revision:2,visible:true,storageError:null}
   if(cmd==="workspace_list")return structuredClone(q.items)
   if(cmd==="workspace_access"&&!q.key)throw "key_required"
   if(cmd==="workspace_pick")return args.application?"/Applications/Editor.app":"/Projects/DeskBuddy"
   if(cmd==="workspace_save"){const item={...args.workspace,id:1};q.items=[item];await emit("workspaces_changed");return item}
   if(cmd==="workspace_remove"){q.items=[];await emit("workspaces_changed")}
   if(cmd==="workspace_launch"||cmd==="send_chat"){
     const confirm=cmd==="send_chat"&&q.confirm
     return {id:1,name:"Build app",confirm,opened:confirm?[]:["Codex","www.youtube.com"],failed:[]}
   }
   if(cmd==="pack_list")return []
  },{shouldMockEvents:true})
  await import("/src/main.tsx")
 `,
    }),
  );
  await page.goto(url);
  return page;
}
async function shot(page, name) {
  await page
    .locator("img")
    .evaluateAll((images) => Promise.all(images.map((i) => i.decode())));
  await page.screenshot({
    path: resolve(root, "../docs/qa/workspace-" + name + ".png"),
    animations: "disabled",
  });
}
try {
  const en = await setup("settings", true, "en");
  await en.getByText("Set up Build app", { exact: true }).click();
  await en
    .getByText("Choose project folder (optional)", { exact: true })
    .click();
  await en.getByText("/Projects/DeskBuddy").waitFor();
  await en
    .getByLabel("HTTPS link 2")
    .fill("https://www.youtube.com/playlist?list=demo");
  await en.getByRole("button", { name: "Save workspace", exact: true }).click();
  await en.getByText("Try in chat", { exact: true }).waitFor();
  await shot(en, "english");
  await en.close();
  const locked = await setup("settings", false);
  await locked.getByText("Thiết lập AI", { exact: true }).waitFor();
  await shot(locked, "start");
  await locked.getByText("Thiết lập AI", { exact: true }).click();
  await locked.getByRole("switch", { name: /Trò chuyện AI/ }).waitFor();
  await locked.close();
  const page = await setup("settings", true);
  const button = (name) => page.getByRole("button", { name, exact: true });
  await page.evaluate(() => (window.qa.key = false));
  await button("Tạo mẫu Build app").click();
  await page.getByRole("alert").waitFor();
  assert.equal(await button("Lưu workspace").count(), 0);
  await page.evaluate(() => (window.qa.key = true));
  await button("Tạo mẫu Build app").click();
  await button("Chọn thư mục dự án (tùy chọn)").click();
  await button("/Projects/DeskBuddy").waitFor();
  await page
    .getByLabel("Liên kết HTTPS 2")
    .fill("https://www.youtube.com/playlist?list=demo");
  await shot(page, "editor");
  await button("Lưu workspace").click();
  await button("Thử trong chat").waitFor();
  const item = await page.evaluate(() => window.qa.items[0]);
  assert.equal(item.targets[0].folder, "/Projects/DeskBuddy");
  assert.equal(
    item.targets[1].url,
    "https://www.youtube.com/playlist?list=demo",
  );
  assert.equal(item.autoOpen, true);
  await shot(page, "saved");
  await button("Thử trong chat").click();
  await button("Sửa").click();
  await button("Ứng dụng").click();
  await page.getByText("Editor", { exact: true }).waitFor();
  await page.getByRole("checkbox").uncheck();
  await button("Lưu workspace").click();
  await page.getByText("Hỏi trước", { exact: true }).waitFor();
  await button("Xóa").click();
  await button("Xác nhận xóa").click();
  await button("Tạo mẫu Build app").waitFor();
  await page.setViewportSize({ width: 590, height: 760 });
  await page.emulateMedia({ colorScheme: "dark" });
  await shot(page, "compact");
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await page.close();
  const chat = await setup("chat", true);
  const send = chat.getByRole("button", { name: "Gửi", exact: true });
  await chat.getByText("↗ Build app").waitFor();
  await shot(chat, "chat");
  await chat.getByText("↗ Build app").click();
  await send.click();
  await chat.getByText(/Đã yêu cầu mở/).waitFor();
  const request = await chat.evaluate(
    () => window.qa.calls.find((c) => c.cmd === "send_chat").args.request,
  );
  assert.equal(request.allowWorkspace, true);
  assert.equal(request.text, "Mình cần build app");
  assert.ok(!JSON.stringify(request).includes("/Projects"));
  assert.equal(
    await chat.getByRole("button", { name: "Thử lại" }).isDisabled(),
    true,
  );
  await shot(chat, "opened");
  await chat.evaluate(() => (window.qa.confirm = true));
  await chat.locator("form textarea").fill("Vào dự án nhé");
  await send.click();
  await chat.getByRole("button", { name: "Mở workspace", exact: true }).click();
  await chat.waitForFunction(() =>
    window.qa.calls.some(
      (c) => c.cmd === "workspace_launch" && c.args.id === 1,
    ),
  );
  await chat.close();
  assert.deepEqual(errors, []);
  console.log(
    "PASS workspace key gate, editor, project folder, playlist, edit, remove, narrow dark layout, chat launch and confirmation",
  );
} finally {
  await browser.close();
}
