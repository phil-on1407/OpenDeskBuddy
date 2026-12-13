import { expectedProvider } from "../shared/providerMatch";
import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useSnapshot } from "../shared/useSnapshot";
import "./chat.css";
import providers from "../shared/providers.json";
import ChatMarkdown from "./ChatMarkdown";
type Turn = { question: string; answer: string };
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
  const [question, setQuestion] = useState("");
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
    setQuestion("");
  }, [enabled, provider, base, model]);
  useEffect(() => {
    if (feed.current) feed.current.scrollTop = feed.current.scrollHeight;
  }, [history]);
  const cancel = () => {
    id.current++;
    void invoke("cancel_chat").catch((e) => notify(String(e)));
    setBusy(false);
  };
  const send = async (text: string) => {
    if (!text.trim() || busy || !ready) return;
    const request = { id: ++id.current, provider, base, model, text };
    setHistory((h) => [...h.slice(-11), { question: text, answer: "" }]);
    setBusy(true);
    notify("");
    setQuestion("");
    attach("");
    try {
      await invoke("send_chat", { request });
    } catch (e) {
      if (request.id === id.current) {
        const message = String(e);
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
            setQuestion("");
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
      <div ref={feed} className="chat-feed" aria-live="polite">
        {!history.length && (
          <p>
            {t(
              "Only the message you send and any attached summary go to the selected provider.",
              "Chỉ gửi tin nhắn hiện tại và tóm tắt bạn đính kèm tới nhà cung cấp đã chọn.",
            )}
          </p>
        )}
        {history.map((turn, i) => (
          <article key={i}>
            <p>{turn.question}</p>
            {turn.answer ? (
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
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void send(question + (attachment ? "\n" + attachment : ""));
        }}
      >
        <input
          maxLength={3000}
          value={question}
          aria-label="Message"
          placeholder={t("Write a message…", "Nhập tin nhắn…")}
          onChange={(e) => setQuestion(e.target.value)}
        />
        {busy ? (
          <button type="button" onClick={cancel}>
            {t("Stop", "Dừng")}
          </button>
        ) : (
          <button className="send" disabled={!question.trim()}>
            {t("Send", "Gửi")}
          </button>
        )}
      </form>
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
          disabled={busy || !history.length}
          onClick={() => void send(history[history.length - 1].question)}
        >
          {t("Retry", "Thử lại")}
        </button>
      </footer>
    </section>
  );
}
