import { expectedProvider } from "../shared/providerMatch";
import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { ModelSelection } from "../shared/state";
import providers from "../shared/providers.json";

export function ModelPicker({
  value,
  change,
  vi,
}: {
  value: ModelSelection;
  change: (value: ModelSelection) => void;
  vi: boolean;
}) {
  const t = (en: string, vn: string) => (vi ? vn : en);
  const { provider, base, model } = value;
  const suggested = providers.find(
    (p) => p.id === expectedProvider(provider, model),
  );
  const company = providers.find((p) => p.id === provider)?.name ?? provider;
  const [saved, setSaved] = useState<boolean>();
  const custom = provider === "remote";
  const local = provider === "ollama";
  const url = providers.find((p) => p.id === provider)?.url || base;
  const secret = useRef<HTMLInputElement>(null);
  const [hasInput, setHasInput] = useState(false);
  const [models, setModels] = useState<string[]>([]);
  const [manual, enter] = useState(false);
  const [working, setWorking] = useState(false);
  const [status, setStatus] = useState("");
  const [problem, setProblem] = useState("");
  const pending = useRef(0);
  const generation = useRef(0);
  useEffect(() => {
    const current = ++generation.current;
    setSaved(undefined);
    if (!local && url) {
      const timer = window.setTimeout(
        () =>
          void invoke<boolean>("chat_key_saved", { provider, base })
            .then((ok) => {
              if (generation.current === current) setSaved(ok);
            })
            .catch(() => {}),
        custom ? 400 : 0,
      );
      pending.current = timer;
    }
    setWorking(false);
    setModels([]);
    setStatus("");
    setProblem("");
    enter(false);
    if (secret.current) secret.current.value = "";
    setHasInput(false);
    return () => {
      window.clearTimeout(pending.current);
      generation.current++;
    };
  }, [provider, base, local, url, custom]);
  const execute = async (action: "forget" | "save" | "load") => {
    const token = ++generation.current;
    setProblem("");
    setStatus("");
    setWorking(true);
    try {
      const key = secret.current;
      const items =
        action === "load"
          ? await invoke<string[]>("chat_models", { provider, base })
          : await invoke<string[]>("chat_key", {
              provider,
              base,
              secret: action === "forget" ? null : key?.value.trim(),
            });
      if (token !== generation.current) return;
      if (action !== "load") {
        if (key) key.value = "";
        setHasInput(false);
        setSaved(action === "save");
        setModels([]);
        if (action === "forget") {
          setStatus(
            t("Key removed from this device.", "Đã xóa khóa trên máy này."),
          );
          return;
        }
      }
      setModels(items);
      enter(!!model && !items.includes(model));
      setStatus(
        (action === "save" ? t("Key saved. ", "Đã lưu khóa. ") : "") +
          t(
            `${items.length} models returned. Choose a chat model.`,
            `Tìm thấy ${items.length} model. Hãy chọn model hỗ trợ chat.`,
          ),
      );
    } catch (err) {
      if (token !== generation.current) return;
      const msg = String(err);
      const error =
        msg.includes("401") || msg.includes("403") || msg === "API key required"
          ? t(
              "Check your API key and account permissions.",
              "Kiểm tra API key và quyền truy cập tài khoản.",
            )
          : msg.includes("429")
            ? t(
                "Rate limit reached. Try again later.",
                "Đã đạt giới hạn yêu cầu. Hãy thử lại sau.",
              )
            : msg.includes("credential") ||
                msg.includes("Credential") ||
                msg === "Invalid API key"
              ? t(
                  "Check the key and access to your system credential store.",
                  "Kiểm tra khóa và quyền truy cập kho khóa hệ thống.",
                )
              : msg.includes("endpoint") || msg.includes("HTTPS")
                ? t(
                    "Enter a valid HTTPS base URL with no query or credentials.",
                    "Nhập URL gốc HTTPS không chứa khóa hoặc tham số truy vấn.",
                  )
                : local
                  ? t(
                      "Start Ollama and install a chat model, then retry.",
                      "Hãy chạy Ollama và cài model chat rồi thử lại.",
                    )
                  : t(
                      "Could not load models. Enter a model ID manually or retry.",
                      "Không tải được danh sách. Nhập ID model thủ công hoặc thử lại.",
                    );
      if (action === "save") {
        if (secret.current) secret.current.value = "";
        setHasInput(false);
      }
      setProblem(
        (action === "save"
          ? t("New key not saved. ", "Chưa lưu khóa mới. ")
          : "") + error,
      );
    } finally {
      if (token === generation.current) setWorking(false);
    }
  };
  return (
    <div className="model-picker">
      {suggested && (
        <div role="alert" className="provider-mismatch">
          <strong>
            {t(
              "Model and provider do not match",
              "Model và nhà cung cấp không khớp",
            )}
          </strong>
          <p>
            {t(
              `${model} belongs to ${suggested.name}, not ${company}. Switch providers and enter your key there.`,
              `${model} thuộc ${suggested.name}. Hãy chuyển nhà cung cấp và nhập lại khóa của ${suggested.name}.`,
            )}
          </p>
          <button
            type="button"
            onClick={() => change({ provider: suggested.id, base: "", model })}
          >
            {t("Switch to ", "Chuyển sang ")}
            {suggested.name}
          </button>
        </div>
      )}
      <label>
        {t("Provider", "Nhà cung cấp")}
        <select
          aria-label={t("Provider", "Nhà cung cấp")}
          value={provider}
          onChange={(e) =>
            change({ provider: e.target.value, base: "", model: "" })
          }
        >
          {providers.map((p) => (
            <option value={p.id} key={p.id}>
              {p.id === "remote"
                ? t("Other · OpenAI-compatible", "Khác · tương thích OpenAI")
                : p.name}
            </option>
          ))}
        </select>
      </label>
      {custom ? (
        <label>
          {t("HTTPS API base", "URL gốc API (HTTPS)")}
          <input
            placeholder="https://example.com/v1"
            type="url"
            value={base}
            maxLength={512}
            autoComplete="off"
            onChange={(e) =>
              change({ provider, base: e.target.value.trim(), model: "" })
            }
          />
        </label>
      ) : (
        <small className="model-url">{url}</small>
      )}
      {!local && (
        <div>
          <label htmlFor="llm-key">
            API key{" "}
            {saved === true && (
              <span className="key-saved">
                {t("· Saved for ", "· Đã lưu cho ")}
                {company}
              </span>
            )}{" "}
            {custom ? t("(optional)", "(tùy chọn)") : ""}
          </label>
          <div className="key-controls">
            <input
              id="llm-key"
              aria-label="API key"
              type="password"
              autoComplete="off"
              spellCheck={false}
              maxLength={2048}
              disabled={working}
              ref={secret}
              placeholder={t("Paste a new key", "Dán khóa mới")}
              onChange={(e) => setHasInput(!!e.target.value.trim())}
            />
            <button
              type="button"
              className="model-save"
              disabled={working || !hasInput || !url || !!suggested}
              onClick={() => void execute("save")}
            >
              {t("Save & load models", "Lưu và tải model")}
            </button>
            <button
              type="button"
              disabled={working || !url}
              onClick={() => void execute("forget")}
            >
              {t("Forget key", "Xóa khóa")}
            </button>
          </div>
          <small>
            {t(
              "Keys are saved separately in Keychain or Windows Credential Manager. No need to re-enter a saved key.",
              "Mỗi khóa được lưu riêng trong Keychain hoặc Windows Credential Manager. Không cần nhập lại khóa đã lưu.",
            )}
          </small>
        </div>
      )}
      <div>
        <div className="model-top">
          <label htmlFor="llm-model">Model</label>
          {!!models.length && (
            <button
              className="model-link"
              type="button"
              onClick={() => enter(!manual)}
            >
              {manual
                ? t("Choose from list", "Chọn từ danh sách")
                : t("Enter ID", "Nhập ID")}
            </button>
          )}
        </div>
        <div className="key-controls">
          {models.length && !manual ? (
            <select
              id="llm-model"
              value={models.includes(model) ? model : ""}
              onChange={(e) => change({ ...value, model: e.target.value })}
            >
              <option value="" disabled>
                {t("Select a chat model", "Chọn model chat")}
              </option>
              {models.map((id) => (
                <option key={id} value={id}>
                  {id}
                </option>
              ))}
            </select>
          ) : (
            <input
              id="llm-model"
              type="text"
              value={model}
              maxLength={256}
              autoComplete="off"
              spellCheck={false}
              placeholder={t(
                "Enter model ID or load the list",
                "Nhập ID model hoặc tải danh sách",
              )}
              onChange={(e) =>
                change({ ...value, model: e.target.value.trim() })
              }
            />
          )}
          <button
            type="button"
            disabled={working || !url || hasInput || !!suggested}
            onClick={() => void execute("load")}
          >
            {working
              ? t("Loading…", "Đang tải…")
              : t("Load models", "Tải model")}
          </button>
        </div>
        {hasInput && (
          <small>
            {t(
              "Use Save & load models to verify the new key before applying.",
              "Chọn Lưu và tải model để kiểm tra khóa mới trước khi áp dụng.",
            )}
          </small>
        )}
        {status && <small role="status">{status}</small>}
        {problem && (
          <small className="model-error" role="alert">
            {problem}
          </small>
        )}
      </div>
    </div>
  );
}
