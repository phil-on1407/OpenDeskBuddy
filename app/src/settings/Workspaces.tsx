import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { expectedProvider } from "../shared/providerMatch";
import type { SettingsV1 } from "../shared/state";
import {
  useWorkspaces,
  targetName,
  workspaceError,
  reportText,
  type Target,
  type Workspace,
  type LaunchReport,
} from "../shared/workspaces";
import "./workspaces.css";

const musicSearch = "https://www.youtube.com/results?search_query=focus+music";
const empty: Workspace = {
  id: 0,
  name: "",
  phrase: "",
  targets: [],
  autoOpen: true,
};
function Glyph({ kind }: { kind: Target["kind"] | "music" | "chat" | "play" }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      width="19"
      height="19"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {kind === "codex" && (
        <path d="m6 8 5 4-5 4m7 0h5M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2" />
      )}
      {kind === "app" && (
        <path d="M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z" />
      )}
      {kind === "folder" && <path d="M3 19V5h7l2 3h9v11H3Zm0-8h18" />}
      {kind === "link" && (
        <path d="m9 15 6-6m-5 0 4-4a4 4 0 0 1 6 6l-4 4m-2 0-4 4a4 4 0 0 1-6-6l4-4" />
      )}
      {kind === "music" && (
        <path d="M9 17V6l11-2v11M9 10l11-2M9 17a3 3 0 1 1-6 0 3 3 0 0 1 6 0m11-2a3 3 0 1 1-6 0 3 3 0 0 1 6 0" />
      )}
      {kind === "chat" && <path d="M4 5h16v12H9l-5 4V5Zm4 5h8m-8 3h4" />}
      {kind === "play" && <path d="M6 4v16l13-8z" fill="currentColor" />}
    </svg>
  );
}
export default function Workspaces({
  settings,
  configure,
}: {
  settings: SettingsV1;
  configure: () => void;
}) {
  const vi = settings.language === "vi",
    t = (en: string, vn: string) => (vi ? vn : en);
  const { items, error } = useWorkspaces();
  const { ai, llm } = settings.integrations;
  const ready =
    ai &&
    llm.provider !== "ollama" &&
    !!llm.model &&
    !expectedProvider(llm.provider, llm.model);
  const [draft, set] = useState<Workspace>();
  const [busy, working] = useState(false);
  const [problem, fail] = useState("");
  const [saved, mark] = useState(0);
  const [deleting, ask] = useState(0);
  const [result, report] = useState<LaunchReport>();
  const [help, explain] = useState(false);
  const run = async (fn: () => Promise<void>) => {
    if (busy) return;
    fail("");
    report(undefined);
    working(true);
    try {
      await fn();
    } catch (e) {
      fail(String(e));
    } finally {
      working(false);
    }
  };
  const example: Workspace = {
    ...empty,
    name: "Build app",
    phrase: t("Let's build my app", "Mình cần build app"),
    targets: [
      { kind: "codex", folder: null },
      { kind: "link", url: musicSearch },
    ],
  };
  const edit = (w: Workspace) =>
    void run(async () => {
      if (!ready) {
        configure();
        return;
      }
      await invoke("workspace_access");
      set(w);
      ask(0);
      mark(0);
      window.scrollTo(0, 0);
    });
  const save = () =>
    void run(async () => {
      if (!draft) return;
      const record = await invoke<Workspace>("workspace_save", {
        workspace: draft,
      });
      mark(record.id);
      set(undefined);
      window.scrollTo(0, 0);
    });
  const chat = () =>
    void run(async () => {
      await invoke("open_chat");
    });
  const pick = (application: boolean) =>
    invoke<string | null>("workspace_pick", { application });
  const message = problem || error;
  const feedback = message ? (
    <div role="alert" className="ws-error">
      {workspaceError(message, vi)}{" "}
      {message === "key_required" && (
        <button type="button" onClick={configure}>
          {t("Set up AI", "Thiết lập AI")}
        </button>
      )}
    </div>
  ) : null;
  if (draft) {
    const change = (data: Partial<Workspace>) => {
      fail("");
      set({ ...draft, ...data });
    };
    const replace = (i: number, next: Target) =>
      change({
        targets: draft.targets.map((item, j) => (i === j ? next : item)),
      });
    const append = (target: Target) =>
      change({ targets: [...draft.targets, target] });
    const add = (kind: Target["kind"]) =>
      void run(async () => {
        if (kind === "codex") return append({ kind, folder: null });
        if (kind === "link") return append({ kind, url: "" });
        const path = await pick(kind === "app");
        if (path)
          append(
            kind === "app" ? { kind, path, folder: null } : { kind, path },
          );
      });
    return (
      <fieldset className="spaces ws-editor" disabled={busy}>
        <div className="ws-heading">
          <h2>
            {draft.id
              ? t("Edit workspace", "Sửa workspace")
              : t("New workspace", "Tạo workspace")}
          </h2>
          <button
            type="button"
            onClick={() => {
              set(undefined);
              fail("");
            }}
          >
            {t("Cancel", "Hủy")}
          </button>
        </div>
        <div className="ws-fields">
          <label>
            {t("Workspace name", "Tên workspace")}
            <input
              maxLength={48}
              placeholder="Build app"
              value={draft.name}
              onChange={(e) => change({ name: e.target.value })}
            />
          </label>
          <label>
            {t("What will you say?", "Bạn sẽ nhắn gì?")}
            <input
              maxLength={140}
              placeholder={example.phrase}
              value={draft.phrase}
              onChange={(e) => change({ phrase: e.target.value })}
            />
          </label>
        </div>
        <small>
          {t(
            "Only the name and phrase are shared with your chat provider. Leave out private details.",
            "Chỉ tên và câu gọi được gửi kèm tin nhắn đến nhà cung cấp AI. Đừng nhập thông tin riêng tư vào hai ô này.",
          )}
        </small>
        <h3>
          {t("What to open", "Những mục cần mở")}{" "}
          <small>{draft.targets.length}/10</small>
        </h3>
        {draft.targets.map((item, i) => (
          <div className="ws-target" key={i}>
            <span className={"ws-icon " + item.kind}>
              <Glyph kind={item.kind} />
            </span>
            <div>
              {item.kind === "link" ? (
                <>
                  <input
                    type="url"
                    aria-label={
                      t("HTTPS link", "Liên kết HTTPS") + " " + (i + 1)
                    }
                    placeholder="https://…"
                    value={item.url}
                    maxLength={2048}
                    onChange={(e) =>
                      replace(i, { ...item, url: e.target.value.trim() })
                    }
                  />
                  {item.url === musicSearch && (
                    <small>
                      {t(
                        "Opens YouTube search. Paste a video or playlist URL here to open it directly.",
                        "Đang mở trang tìm kiếm YouTube. Dán link video hoặc playlist vào đây để mở đúng nhạc của bạn.",
                      )}
                    </small>
                  )}
                </>
              ) : (
                <>
                  <strong>{targetName(item)}</strong>
                  {item.kind !== "codex" && (
                    <small title={item.path}>{item.path}</small>
                  )}
                  {item.kind !== "folder" && (
                    <div className="ws-folder">
                      <button
                        type="button"
                        onClick={() =>
                          void run(async () => {
                            const folder = await pick(false);
                            if (folder) replace(i, { ...item, folder });
                          })
                        }
                      >
                        <Glyph kind="folder" />
                        {item.folder ??
                          t(
                            "Choose project folder (optional)",
                            "Chọn thư mục dự án (tùy chọn)",
                          )}
                      </button>
                      {item.folder && (
                        <button
                          type="button"
                          onClick={() => replace(i, { ...item, folder: null })}
                        >
                          {t("Unlink", "Bỏ liên kết")}
                        </button>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
            <button
              type="button"
              className="ws-x"
              aria-label={t("Remove item", "Bỏ mục") + " " + (i + 1)}
              onClick={() =>
                change({ targets: draft.targets.filter((_, j) => i !== j) })
              }
            >
              ×
            </button>
          </div>
        ))}
        {draft.targets.length < 10 && (
          <div className="ws-actions">
            {(["codex", "app", "folder", "link"] as const).map((kind) => (
              <button key={kind} type="button" onClick={() => add(kind)}>
                <Glyph kind={kind} />
                {
                  {
                    codex: "Codex",
                    app: t("App", "Ứng dụng"),
                    folder: t("Folder", "Thư mục"),
                    link: t("Link", "Liên kết"),
                  }[kind]
                }
              </button>
            ))}
          </div>
        )}
        <label className="ws-auto">
          <input
            type="checkbox"
            checked={draft.autoOpen}
            onChange={(e) => change({ autoOpen: e.target.checked })}
          />
          <span>
            {t("Open automatically when I ask", "Tự mở khi mình nhắn")}
            <small>
              {t(
                "Use the name or phrase above. Other matches ask first.",
                "Nhắn tên hoặc câu gọi ở trên. Nếu câu khác, Buddy sẽ hỏi trước khi mở.",
              )}
            </small>
          </span>
        </label>
        {feedback}
        <button
          type="button"
          className="ws-primary"
          disabled={
            !draft.name.trim() ||
            !draft.phrase.trim() ||
            !draft.targets.length ||
            draft.targets.some((v) => v.kind === "link" && !v.url)
          }
          onClick={save}
        >
          {t("Save workspace", "Lưu workspace")}
        </button>
      </fieldset>
    );
  }
  return (
    <fieldset className="spaces" disabled={busy}>
      <div className="ws-banner">
        <div className="ws-copy">
          <div className="ws-kicker">
            <span /> {t("WORKSPACE ASSISTANT", "TRỢ LÝ WORKSPACE")}
          </div>
          <h2>
            {t(
              "One message.\nYour whole workspace.",
              "Một câu gọi.\nSẵn sàng làm việc.",
            )}
          </h2>
          <p>
            {t(
              "Save the apps, projects and links you use together. Your buddy opens them when you ask.",
              "Lưu ứng dụng, dự án và liên kết thường dùng cùng nhau. Nhắn Buddy để mở cả nhóm.",
            )}
          </p>
          <button
            className="ws-primary"
            type="button"
            onClick={() =>
              !ready ? configure() : items.length ? chat() : edit(example)
            }
          >
            <Glyph kind="chat" />
            {!ready
              ? t("Set up AI", "Thiết lập AI")
              : items.length
                ? t("Chat with buddy", "Nhắn Buddy")
                : t("Set up Build app", "Tạo mẫu Build app")}
          </button>
        </div>
        <div className="ws-scene" aria-hidden="true">
          <div className="ws-halo" />
          <span className="ws-quote">
            “{items[0]?.phrase || example.phrase}”
          </span>
          <img
            src={
              settings.buddyId.includes(".")
                ? "/owl.svg"
                : "/buddies/" + settings.buddyId + "/poster.png"
            }
            alt=""
          />
          <span className="ws-badge ws-terminal">
            <Glyph kind="codex" />
          </span>
          <span className="ws-badge ws-music">
            <Glyph kind="music" />
          </span>
        </div>
      </div>
      {feedback}
      {!ready && (
        <p className="ws-lock">
          {t(
            "Requires AI chat, a saved API key and a selected model. Local Ollama alone cannot open workspaces.",
            "Cần bật Trò chuyện AI, lưu API key và chọn model. Ollama không dùng khóa nên không mở được workspace.",
          )}
        </p>
      )}
      {items.length > 0 && (
        <div className="ws-heading">
          <h2>{t("My workspaces", "Workspace của mình")}</h2>
          <button type="button" className="ws-add" onClick={() => edit(empty)}>
            ＋ {t("New workspace", "Tạo workspace")}
          </button>
        </div>
      )}
      {result && (
        <p
          className={result.failed.length ? "ws-error" : "ws-success"}
          role="status"
        >
          {reportText(result, vi)}
        </p>
      )}
      {items.map((w) => (
        <article
          key={w.id}
          className={"ws-card" + (saved === w.id ? " ws-just-saved" : "")}
        >
          <div className="ws-heading">
            <strong>{w.name}</strong>
            <small>
              {w.autoOpen
                ? t("Auto-open", "Tự mở")
                : t("Ask first", "Hỏi trước")}
            </small>
          </div>
          <p>“{w.phrase}”</p>
          <div className="ws-tags">
            {w.targets.map((item, i) => (
              <span key={i}>
                <Glyph kind={item.kind} />
                {targetName(item)}
              </span>
            ))}
          </div>
          {deleting === w.id ? (
            <div className="ws-actions">
              <span>{t("Delete this workspace?", "Xóa workspace này?")}</span>
              <button onClick={() => ask(0)}>{t("Cancel", "Hủy")}</button>
              <button
                onClick={() =>
                  void run(async () => {
                    await invoke("workspace_remove", { id: w.id });
                    ask(0);
                  })
                }
              >
                {t("Confirm delete", "Xác nhận xóa")}
              </button>
            </div>
          ) : (
            <div className="ws-actions">
              {saved === w.id ? (
                <button className="ws-primary" type="button" onClick={chat}>
                  <Glyph kind="chat" />
                  {t("Try in chat", "Thử trong chat")}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() =>
                    void run(async () =>
                      report(
                        await invoke<LaunchReport>("workspace_launch", {
                          id: w.id,
                        }),
                      ),
                    )
                  }
                >
                  <Glyph kind="play" />
                  {t("Open", "Mở")}
                </button>
              )}
              <button type="button" onClick={() => edit(w)}>
                {t("Edit", "Sửa")}
              </button>
              <button
                type="button"
                className="ws-remove"
                onClick={() => ask(w.id)}
              >
                {t("Delete", "Xóa")}
              </button>
            </div>
          )}
        </article>
      ))}
      <div className="ws-heading">
        <h3>{t("How it works", "Cách sử dụng")}</h3>
        <button
          className="ws-link"
          type="button"
          aria-expanded={help}
          onClick={() => explain(!help)}
        >
          {help
            ? t("Hide guide", "Thu gọn")
            : t("Step-by-step guide", "Xem hướng dẫn")}
        </button>
      </div>
      {(!items.length || help) && (
        <ol className="ws-steps">
          <li>
            <b>1</b>
            <span>
              <strong>{t("Connect AI", "Kết nối AI")}</strong>
              <small>
                {t(
                  "Enable AI chat, save your provider key and apply a chat model.",
                  "Bật AI, lưu khóa của nhà cung cấp rồi chọn model chat và nhấn Áp dụng.",
                )}
              </small>
            </span>
          </li>
          <li>
            <b>2</b>
            <span>
              <strong>{t("Choose your tools", "Chọn công cụ")}</strong>
              <small>
                {t(
                  "Try Codex with your project and a YouTube focus playlist.",
                  "Chọn Codex, thư mục dự án và link nhạc tập trung trên YouTube.",
                )}
              </small>
            </span>
          </li>
          <li>
            <b>3</b>
            <span>
              <strong>{t("Ask your buddy", "Nhắn Buddy")}</strong>
              <small>
                {t(
                  "Double-click the mascot and send your saved phrase.",
                  "Nhấp đúp linh vật và gửi câu gọi đã lưu.",
                )}
              </small>
            </span>
          </li>
        </ol>
      )}
      {help && (
        <div className="ws-help">
          <p>
            {t(
              "In Integrations, turn on AI chat and click Apply. Choose your key’s provider, then Save & load models. Select a chat model and click Apply. Return here to create your first workspace.",
              "Trong Tích hợp, bật Trò chuyện AI và nhấn Áp dụng. Chọn đúng nhà cung cấp, nhấn Lưu và tải model, chọn model chat và nhấn Áp dụng. Quay lại đây để tạo workspace.",
            )}
          </p>
          <p>
            {t(
              "Use Build app or start from scratch. Paste your own playlist link. Save and send “Build app” in chat. Your browser may ask you to press Play. Existing windows stay open.",
              "Dùng mẫu Build app hoặc tự tạo. Thay link tìm kiếm bằng playlist của bạn. Lưu rồi nhắn “Build app”. Trình duyệt có thể yêu cầu nhấn Phát. Các cửa sổ cũ vẫn mở.",
            )}
          </p>
        </div>
      )}
      {ready && (
        <div className="ws-actions">
          {items.length > 0 && (
            <button onClick={() => edit(example)}>
              {t("Use Build app template", "Dùng mẫu Build app")}
            </button>
          )}
          {!items.length && (
            <button onClick={() => edit(empty)}>
              ＋ {t("Start from scratch", "Tạo từ đầu")}
            </button>
          )}
          <button className="ws-link" onClick={configure}>
            {t("AI settings", "Cài đặt AI")}
          </button>
        </div>
      )}
    </fieldset>
  );
}
