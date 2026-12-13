import Composer from "./Composer";
import {
  useWorkspaces,
  type LaunchReport,
  reportText,
  workspaceError,
  targetName,
} from "../shared/workspaces";
import { expectedProvider } from "../shared/providerMatch";
import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useSnapshot } from "../shared/useSnapshot";
import "./chat.css";
import providers from "../shared/providers.json";
import ChatMarkdown from "./ChatMarkdown";
type Turn = { question: string; answer: string; workspace?: LaunchReport };
export default function Chat() {
  const { snapshot } = useSnapshot();
  const vi = snapshot?.settings.language === "vi";
  const t = (en: string, vn: string) => (vi ? vn : en);
  const enabled = snapshot?.settings.integrations.ai;
  const selection = snapshot?.settings.integrations.llm;
  const { provider = "", base = "", model = "" } = selection ?? {};
  const company = providers.find((p) => p.id === provider);
  const suggested = providers.find(
    (p) => p.id === expectedProvider(provider, model),
  );
  const ready = enabled && !!company && !!model && !suggested;
  const { items: spaces } = useWorkspaces();
  const canRoute = ready && provider !== "ollama" && spaces.length > 0;
  const manage = () =>
    void invoke("open_workspaces").catch((e) => notify(String(e)));
  const [draft, resetDraft] = useState({ revision: 0, initial: "" });
  const replaceDraft = (initial: string) =>
    resetDraft((d) => ({ revision: d.revision + 1, initial }));
  const [attachment, attach] = useState("");
  const [notice, notify] = useState("");
  const [history, setHistory] = useState<Turn[]>([]);
  const [busy, setBusy] = useState(false);
  const id = useRef(0);
  const feed = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const off = listen<{ id: number; text: string }>(
      "chat_chunk",
      ({ payload }) => {
        if (payload.id !== id.current) return;
        setHistory((h) =>
          h.map((turn, i) =>
            i === h.length - 1
              ? {
                  ...turn,
                  answer: (turn.answer + payload.text).slice(0, 32000),
                }
              : turn,
          ),
        );
      },
    );
    return () => {
      void off.then((f) => f());
    };
  }, []);
  useEffect(() => {
    id.current++;
    void invoke("cancel_chat").catch(() => {});
    setBusy(false);
    setHistory([]);
    notify("");
    attach("");
    replaceDraft("");
  }, [enabled, provider, base, model]);
  useEffect(() => {
    if (feed.current)
      feed.current.scrollTop = history.length ? feed.current.scrollHeight : 0;
  }, [history]);
  const cancel = () => {
    id.current++;
    void invoke("cancel_chat").catch((e) => notify(String(e)));
    setBusy(false);
  };
  const confirmSpace = async (index: number, workspaceId: number) => {
    if (busy) return;
    setBusy(true);
    notify("");
    const token = ++id.current;
    try {
      const report = await invoke<LaunchReport>("workspace_launch", {
        id: workspaceId,
      });
      if (id.current === token)
        setHistory((h) =>
          h.map((turn, i) =>
            i === index ? { ...turn, workspace: report } : turn,
          ),
        );
    } catch (e) {
      notify(workspaceError(String(e), vi));
    } finally {
      setBusy(false);
    }
  };
  const send = async (text: string, retry = false) => {
    if (!text.trim() || busy || !ready) return;
    const request = {
      id: ++id.current,
      provider,
      base,
      model,
      text,
      allowWorkspace: canRoute && !retry && !attachment,
    };
    setHistory((h) => [...h.slice(-11), { question: text, answer: "" }]);
    setBusy(true);
    notify("");
    attach("");
    try {
      const workspace = await invoke<LaunchReport | null>("send_chat", {
        request,
      });
      if (request.id === id.current && workspace) {
        setHistory((h) =>
          h.map((turn, i) =>
            i === h.length - 1 ? { ...turn, workspace } : turn,
          ),
        );
      }
    } catch (e) {
      if (request.id === id.current) {
        const message = String(e);
        if (message.startsWith("workspace_") || message === "key_required") {
          notify(workspaceError(message, vi));
          return;
        }
        notify(
          message === "API key required"
            ? t(
                "Save your API key in Integrations.",
                "Hãy lưu API key trong Tích hợp.",
              )
            : message.includes("401")
              ? t(
                  `${company.name} rejected the key (401). Save a valid key for this provider.`,
                  `${company.name} từ chối khóa (401). Hãy nhập lại API key đúng dịch vụ.`,
                )
              : message.includes("403")
                ? t(
                    "Your account cannot use this model (403). Check its permissions.",
                    "Tài khoản chưa có quyền dùng model này (403).",
                  )
                : message.includes("404")
                  ? t(
                      "Model or endpoint not found (404). Reload models in Settings.",
                      "Không tìm thấy model hoặc địa chỉ API (404). Hãy tải lại danh sách model.",
                    )
                  : message.includes("400")
                    ? t(
                        "This model rejected the chat request (400). Try another chat model.",
                        "Model từ chối yêu cầu (400). Hãy thử model chat khác.",
                      )
                    : message.includes("429")
                      ? t(
                          "Rate limit reached. Try again later.",
                          "Đã đạt giới hạn yêu cầu. Hãy thử lại sau.",
                        )
                      : message,
        );
      }
    } finally {
      if (request.id === id.current) setBusy(false);
    }
  };
  const configure = () =>
    void invoke("open_ai_settings").catch((e) => notify(String(e)));
  if (!snapshot) return null;
  if (enabled && suggested)
    return (
      <section className="conversation setup">
        <img src="/owl.svg" alt="" width={60} />
        <h2>{t("Check your provider", "Kiểm tra nhà cung cấp")}</h2>
        <p>
          {t(
            `${model} belongs to ${suggested.name}. Your current provider is ${company?.name}. No message was sent.`,
            `${model} thuộc ${suggested.name}, nhưng bạn đang chọn ${company?.name}. Chưa gửi tin nhắn nào.`,
          )}
        </p>
        <button className="send" onClick={configure}>
          {t("Fix AI settings", "Sửa cài đặt AI")}
        </button>
      </section>
    );
  if (!ready)
    return (
      <section className="conversation setup">
        <img src="/owl.svg" alt="" width={60} />
        <h2>
          {enabled
            ? t("Choose a chat model", "Chọn model trò chuyện")
            : t("AI chat is off", "Trò chuyện AI đang tắt")}
        </h2>
        <p>
          {enabled
            ? t(
                "Choose a provider and a model in Integrations. You can also use Ollama locally.",
                "Chọn nhà cung cấp và model trong Tích hợp. Bạn cũng có thể dùng Ollama trên máy.",
              )
            : t(
                "Enable AI in Integrations to connect your own account or use Ollama.",
                "Bật AI trong Tích hợp để kết nối tài khoản của bạn hoặc dùng Ollama.",
              )}
        </p>
        <button className="send" onClick={configure}>
          {t("Set up AI", "Thiết lập AI")}
        </button>
        {notice && <small role="status">{notice}</small>}
      </section>
    );
  return (
    <section className="conversation">
      <header>
        <strong>DeskBuddy</strong>
        <button
          onClick={() => {
            cancel();
            setHistory([]);
            attach("");
            notify("");
          }}
        >
          {t("Clear", "Xóa")}
        </button>
      </header>
      <button
        className="chat-model"
        type="button"
        disabled={busy}
        onClick={configure}
      >
        <span>
          <strong>{company.name}</strong>
          <small>{model}</small>
        </span>
        <span>{t("Change", "Thay đổi")} ›</span>
      </button>
      <small className="chat-destination">{company.url || base}</small>
      <section className="chat-spaces">
        <div>
          <strong>Workspace</strong>
          <button type="button" onClick={manage}>
            {spaces.length
              ? t("Manage", "Quản lý")
              : t("+ Create workspace", "+ Tạo workspace")}
          </button>
        </div>
        {canRoute && (
          <div className="chat-shortcuts">
            {spaces.map((w) => (
              <button
                key={w.id}
                type="button"
                disabled={busy || !!attachment}
                onClick={() => replaceDraft(w.phrase)}
              >
                ↗ {w.name}
              </button>
            ))}
          </div>
        )}
      </section>
      <div ref={feed} className="chat-feed" aria-live="polite">
        {!history.length && (
          <div className="chat-welcome">
            <img
              alt=""
              src={
                snapshot.settings.buddyId.includes(".")
                  ? "/owl.svg"
                  : "/buddies/" + snapshot.settings.buddyId + "/thumbnail.png"
              }
            />
            <strong>
              {canRoute
                ? t("Ready to get started?", "Sẵn sàng vào việc chưa?")
                : t("What are you working on?", "Hôm nay bạn làm gì?")}
            </strong>
            <p>
              {canRoute
                ? t(
                    `Try “${spaces[0].phrase}” or choose a workspace above and send.`,
                    `Thử nhắn “${spaces[0].phrase}” hoặc chọn một workspace bên trên rồi gửi.`,
                  )
                : t(
                    "Save a workspace to open your apps and links with one message. Requires an API key.",
                    "Tạo workspace để mở nhóm ứng dụng và liên kết bằng một tin nhắn. Cần có API key.",
                  )}
            </p>
            <small>
              {canRoute
                ? t(
                    "Your provider receives workspace names and phrases, not the saved paths or links.",
                    "AI nhận tên và câu gọi. Đường dẫn và link đã lưu được giữ trên máy.",
                  )
                : t(
                    "Only your message and any attached summary are sent.",
                    "Chỉ gửi tin nhắn và tóm tắt bạn đính kèm.",
                  )}
            </small>
          </div>
        )}
        {history.map((turn, i) => (
          <article key={i}>
            <p>{turn.question}</p>
            {turn.workspace ? (
              <div className="chat-launch">
                <strong>{turn.workspace.name}</strong>
                {turn.workspace.confirm ? (
                  <>
                    <p>{t("Open this workspace?", "Mở workspace này?")}</p>
                    <small>
                      {spaces
                        .find((w) => w.id === turn.workspace?.id)
                        ?.targets.map(targetName)
                        .join(" · ")}
                    </small>
                    <button
                      className="send"
                      disabled={
                        busy || !spaces.some((w) => w.id === turn.workspace?.id)
                      }
                      onClick={() => void confirmSpace(i, turn.workspace!.id)}
                    >
                      {t("Open workspace", "Mở workspace")}
                    </button>
                  </>
                ) : (
                  <p>{reportText(turn.workspace, vi)}</p>
                )}
              </div>
            ) : turn.answer ? (
              <ChatMarkdown text={turn.answer} />
            ) : busy && i === history.length - 1 ? (
              <p aria-live="polite">…</p>
            ) : null}
          </article>
        ))}
      </div>
      {notice && (
        <div className="chat-error" role="status">
          <span>{notice}</span>
          <button onClick={configure}>{t("AI settings", "Cài đặt AI")}</button>
        </div>
      )}
      {attachment && <button onClick={() => attach("")}>{attachment} ×</button>}
      <Composer
        key={draft.revision}
        initial={draft.initial}
        vi={vi}
        busy={busy}
        cancel={cancel}
        submit={(text) =>
          void send(text + (attachment ? "\n" + attachment : ""))
        }
      />
      <footer>
        <button
          onClick={() =>
            void invoke<string | null>("chat_summary")
              .then((s) =>
                s ? attach(s) : notify(t("No test report", "Chưa có báo cáo")),
              )
              .catch((e) => notify(String(e)))
          }
        >
          {t("Attach test summary", "Đính kèm kết quả")}
        </button>
        <button
          disabled={busy || !history.length || !!history.at(-1)?.workspace}
          onClick={() => void send(history[history.length - 1].question, true)}
        >
          {t("Retry", "Thử lại")}
        </button>
      </footer>
    </section>
  );
}
