import Workspaces from "./Workspaces";
import { expectedProvider } from "../shared/providerMatch";
import { ModelPicker } from "./ModelPicker";
import { Packs } from "../shared/Community";
import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { invoke } from "@tauri-apps/api/core";
import { emit, listen } from "@tauri-apps/api/event";
import {
  action,
  updateSettings,
  type SettingsPatch,
  type SettingsV1,
} from "../shared/state";
import { useSnapshot } from "../shared/useSnapshot";
import { strings } from "./strings";
import "./settings.css";

const buddies = ["owl", "dragon", "mochi", "orbit", "sprout", "luna"] as const;
const extraBuddies = ["codex-fox", "codex-otter"] as const;
const sections = [
  "workspaces",
  "companion",
  "behavior",
  "integrations",
  "privacy",
] as const;
type Section = (typeof sections)[number];
type Failure =
  | "saveError"
  | "permissionError"
  | "conflictError"
  | "previewError"
  | "actionError";
const names = {
  owl: "Owl",
  dragon: "Dragon",
  mochi: "Mochi",
  orbit: "Orbit",
  sprout: "Sprout",
  luna: "Luna",
  "codex-fox": "Codex Fox",
  "codex-otter": "Codex Otter",
};
function Icon({ name }: { name: Section }) {
  return (
    <svg
      width="21"
      height="21"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {name === "workspaces" && (
        <path d="M4 6h5l2 2h9v12H4zM16 1v5m-2.5-2.5h5M10 12l4 2.5-4 2.5z" />
      )}
      {name === "companion" && (
        <>
          <path d="M7 14c-4 3-2 7 1 6 3-1 5-1 8 0 3 1 5-3 1-6l-2-2c-2-2-4-2-6 0Z" />
          <ellipse cx="5" cy="9" rx="2" ry="3" />
          <ellipse cx="10" cy="5" rx="2" ry="3" />
          <ellipse cx="16" cy="5" rx="2" ry="3" />
          <ellipse cx="21" cy="10" rx="2" ry="3" />
        </>
      )}
      {name === "behavior" && (
        <>
          <path d="M3 7h8m6 0h4M3 17h3m6 0h9" />
          <circle cx="14" cy="7" r="3" />
          <circle cx="9" cy="17" r="3" />
        </>
      )}
      {name === "integrations" && (
        <path d="M9 3H4v6c4-2 5 5 0 4v7h7c-2-4 5-5 4 0h5v-7c4 2 5-5 0-4V3h-6c2-4-6-4-5 0Z" />
      )}
      {name === "privacy" && (
        <>
          <rect x="5" y="10" width="14" height="11" rx="3" />
          <path d="M8 10V7a4 4 0 0 1 8 0v3" />
          <path d="M12 15v2" />
        </>
      )}
    </svg>
  );
}
function Toggle({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <label className="setting-row">
      <span>
        <strong>{label}</strong>
        <small>{hint}</small>
      </span>
      <input
        type="checkbox"
        role="switch"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
    </label>
  );
}
function Info({
  title,
  children,
  status,
}: {
  title: string;
  children: ReactNode;
  status?: string;
}) {
  return (
    <article className="info-card">
      <div className="info-heading">
        <h3>{title}</h3>
        {status && <span className="status-pill">{status}</span>}
      </div>
      <p>{children}</p>
    </article>
  );
}
function time(minute: number) {
  return `${Math.floor(minute / 60)
    .toString()
    .padStart(2, "0")}:${(minute % 60).toString().padStart(2, "0")}`;
}
function minute(value: string) {
  const [h, m] = value.split(":").map(Number);
  return h * 60 + m;
}

export default function Settings() {
  const { snapshot, error } = useSnapshot();
  const [patch, setPatch] = useState<SettingsPatch>({});
  const [resetKey, resetPicker] = useState(0);
  const [section, setSection] = useState<Section>("workspaces");
  const [failure, setFailure] = useState<Failure>();
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [showExtras, setShowExtras] = useState(false);
  const [broken, setBroken] = useState<string[]>([]);
  const draft: SettingsV1 | undefined = snapshot && {
    ...snapshot.settings,
    ...patch,
  };
  const language = draft?.language ?? "en";
  const t = strings[language];
  const badModel =
    patch.integrations?.ai &&
    !!expectedProvider(
      patch.integrations.llm.provider,
      patch.integrations.llm.model,
    );
  const dirty = Object.keys(patch).length > 0;
  const change = (next: SettingsPatch) => {
    setPatch((p) => ({ ...p, ...next }));
    setSaved(false);
    setFailure(undefined);
  };
  const cancel = () => {
    resetPicker((n) => n + 1);
    if (!busy) {
      setPatch({});
      setFailure(undefined);
      setSaved(false);
    }
  };
  useEffect(() => {
    const spaces = listen("open_workspaces", () => {
      setSection("workspaces");
      window.scrollTo(0, 0);
    });
    const navigate = listen("configure_ai", () => {
      setSection("integrations");
      window.scrollTo(0, 0);
    });
    const off = listen("settings_closed", () => {
      resetPicker((n) => n + 1);
      setPatch({});
      setFailure(undefined);
      setSaved(false);
    }).catch(() => {
      setFailure("previewError");
      return () => {};
    });
    return () => {
      void off.then((stop) => stop());
      void spaces.then((stop) => stop());
      void navigate.then((stop) => stop());
    };
  }, []);
  const previewing = useRef(false);
  useEffect(() => {
    if (!dirty && !previewing.current) return;
    previewing.current = dirty;
    void emit(
      "buddy_preview",
      dirty && snapshot ? { ...snapshot.settings, ...patch } : null,
    ).catch(() => setFailure("previewError"));
  }, [patch, snapshot, dirty]);
  useEffect(() => {
    const escape = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape" && !busy) {
        resetPicker((n) => n + 1);
        setPatch({});
        setFailure(undefined);
        setSaved(false);
      }
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [busy]);
  const save = async () => {
    if (!snapshot || !dirty || busy) return;
    setBusy(true);
    setFailure(undefined);
    try {
      await updateSettings(snapshot.revision, patch);
      setPatch({});
      setSaved(true);
    } catch (error) {
      const message = String(error).toLowerCase();
      setFailure(
        /permission|denied|access/.test(message)
          ? "permissionError"
          : /revision|conflict/.test(message)
            ? "conflictError"
            : "saveError",
      );
    } finally {
      setBusy(false);
    }
  };
  const run = (task: Promise<unknown>) => {
    void task.catch(() => setFailure("actionError"));
  };
  const selectBuddy = (id: string) =>
    change({
      buddyId: id,
      pixel: id === "mochi" ? (draft?.pixel ?? false) : false,
    });
  const visibleBuddies =
    showExtras || extraBuddies.some((id) => id === draft?.buddyId)
      ? [...buddies, ...extraBuddies]
      : [...buddies];
  const navigateBuddies = (
    event: KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) => {
    const columns = window.matchMedia("(max-width: 760px)").matches ? 2 : 3;
    const offset = {
      ArrowLeft: -1,
      ArrowRight: 1,
      ArrowUp: -columns,
      ArrowDown: columns,
    }[event.key];
    const next =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? visibleBuddies.length - 1
          : offset === undefined
            ? undefined
            : (index + offset + visibleBuddies.length) % visibleBuddies.length;
    if (next === undefined) return;
    event.preventDefault();
    selectBuddy(visibleBuddies[next]);
    document.getElementById(`buddy-${visibleBuddies[next]}`)?.focus();
  };
  return (
    <main className="settings-shell" lang={language}>
      <aside className="settings-sidebar">
        <div className="settings-brand">
          <img src="/owl.svg" alt="" />
          <span>DeskBuddy</span>
        </div>
        <nav aria-label={language === "vi" ? "Cài đặt" : "Settings"}>
          {sections.map((id) => (
            <button
              key={id}
              className={section === id ? "nav-item active" : "nav-item"}
              onClick={() => {
                setSection(id);
                window.scrollTo(0, 0);
              }}
              aria-current={section === id ? "page" : undefined}
              title={t[id]}
            >
              <Icon name={id} />
              <span>{t[id]}</span>
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <span className="local-label">
            <span aria-hidden="true">◈</span> {t.local}
          </span>
          <label className="language-control">
            <span>{t.language}</span>
            <select
              aria-label={t.language}
              value={language}
              disabled={!draft || busy}
              onChange={(e) =>
                change({ language: e.target.value as "en" | "vi" })
              }
            >
              <option value="en">English</option>
              <option value="vi">Tiếng Việt</option>
            </select>
          </label>
          <span className="version-label">DeskBuddy · 0.4</span>
        </div>
      </aside>
      <div className="settings-main">
        <header className="settings-heading">
          <div>
            {section !== "companion" && section !== "workspaces" && (
              <p className="eyebrow">{t[section]}</p>
            )}
            <h1>{section === "companion" ? t.title : t[`${section}Title`]}</h1>
            {section !== "workspaces" && (
              <p>
                {section === "companion" ? t.subtitle : t[`${section}Subtitle`]}
              </p>
            )}
          </div>
          <select
            className="mobile-language"
            aria-label={t.language}
            value={language}
            disabled={!draft || busy}
            onChange={(e) =>
              change({ language: e.target.value as "en" | "vi" })
            }
          >
            <option value="en">EN</option>
            <option value="vi">VI</option>
          </select>
        </header>
        {error && (
          <p role="alert" className="settings-alert">
            {t.loadError}
          </p>
        )}
        {failure && (
          <p role="alert" className="settings-alert">
            {t[failure]}
          </p>
        )}
        {snapshot?.storageError && (
          <p role="alert" className="settings-alert">
            {t.storageError}
          </p>
        )}
        {!draft && !error && (
          <p className="empty-state" role="status">
            {t.loading}
          </p>
        )}
        {draft && (
          <>
            <fieldset className="settings-content" disabled={busy}>
              {section === "workspaces" && snapshot && (
                <Workspaces
                  key={resetKey}
                  settings={{ ...snapshot.settings, language }}
                  configure={() => {
                    setSection("integrations");
                    window.scrollTo(0, 0);
                  }}
                />
              )}
              {section === "companion" && (
                <>
                  <div
                    className="buddy-grid"
                    role="radiogroup"
                    aria-label={t.title}
                  >
                    {visibleBuddies.map((id, index) => (
                      <button
                        id={`buddy-${id}`}
                        type="button"
                        role="radio"
                        aria-checked={draft.buddyId === id}
                        aria-label={`${names[id]} — ${t[id]}`}
                        tabIndex={
                          draft.buddyId === id ||
                          (!visibleBuddies.some((b) => b === draft.buddyId) &&
                            index === 0)
                            ? 0
                            : -1
                        }
                        onKeyDown={(e) => navigateBuddies(e, index)}
                        onClick={() => selectBuddy(id)}
                        key={id}
                        className={`buddy-card buddy-${id}${draft.buddyId === id ? " selected" : ""}`}
                      >
                        <div className="buddy-art">
                          {broken.includes(id) ? (
                            <span className="poster-error">{t.packError}</span>
                          ) : (
                            <img
                              src={`/buddies/${id}/poster.png`}
                              alt=""
                              draggable="false"
                              onError={() =>
                                setBroken((current) => [...current, id])
                              }
                            />
                          )}
                        </div>
                        <span className="buddy-name">{names[id]}</span>
                        <span className="buddy-description">{t[id]}</span>
                        {draft.buddyId === id && (
                          <span className="selected-tick" aria-hidden="true">
                            ✓
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                  <div className="gallery-options">
                    <button
                      className="more-buddies"
                      aria-expanded={
                        showExtras ||
                        extraBuddies.some((id) => id === draft.buddyId)
                      }
                      onClick={() => setShowExtras((value) => !value)}
                    >
                      {t.moreBuddies}{" "}
                      <span aria-hidden="true">{showExtras ? "−" : "+"}</span>
                    </button>
                    {draft.buddyId === "mochi" && (
                      <div className="skin-control">
                        <span>{t.skin}</span>
                        <div role="group" aria-label={t.skin}>
                          <button
                            aria-pressed={!draft.pixel && !draft.headphones}
                            onClick={() =>
                              change({ pixel: false, headphones: false })
                            }
                          >
                            {t.classic}
                          </button>
                          <button
                            aria-pressed={!draft.pixel && draft.headphones}
                            aria-label={
                              language === "vi"
                                ? "Tai nghe khi tập trung"
                                : "Headphones during focus"
                            }
                            title={
                              language === "vi"
                                ? "Tai nghe khi tập trung"
                                : "Headphones during focus"
                            }
                            onClick={() =>
                              change({ pixel: false, headphones: true })
                            }
                          >
                            3D + 🎧
                          </button>
                          <button
                            aria-pressed={draft.pixel}
                            onClick={() => change({ pixel: true })}
                          >
                            {t.pixel}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </>
              )}
              {section === "behavior" && (
                <div className="settings-panel">
                  <div className="select-row">
                    <label>
                      {t.motion}
                      <select
                        value={draft.motion}
                        onChange={(e) =>
                          change({
                            motion: e.target.value as SettingsV1["motion"],
                          })
                        }
                      >
                        <option value="full">{t.full}</option>
                        <option value="reduced">{t.reduced}</option>
                        <option value="silent">{t.silent}</option>
                      </select>
                    </label>
                    <label>
                      {t.personality}
                      <select
                        value={draft.personality}
                        onChange={(e) =>
                          change({
                            personality: e.target
                              .value as SettingsV1["personality"],
                          })
                        }
                      >
                        <option value="quiet">{t.quiet}</option>
                        <option value="friendly">{t.friendly}</option>
                        <option value="playful">{t.playful}</option>
                      </select>
                    </label>
                  </div>
                  <Toggle
                    label={t.top}
                    hint={t.topHint}
                    checked={draft.alwaysOnTop}
                    onChange={(alwaysOnTop) => change({ alwaysOnTop })}
                  />
                  <Toggle
                    label={t.gaze}
                    hint={t.gazeHint}
                    checked={draft.gaze}
                    onChange={(gaze) => change({ gaze })}
                  />
                  <label className="setting-row">
                    <span>
                      <strong>{t.interaction}</strong>
                      <small>{t.interactionHint}</small>
                    </span>
                    <select
                      value={draft.interactionMode}
                      onChange={(e) =>
                        change({
                          interactionMode: e.target
                            .value as SettingsV1["interactionMode"],
                        })
                      }
                    >
                      <option value="auto">{t.auto}</option>
                      <option value="passthrough">{t.passthrough}</option>
                      <option value="interactive">{t.interactive}</option>
                    </select>
                  </label>
                  <Toggle
                    label={t.anchor}
                    hint={t.anchorHint}
                    checked={draft.anchor.followWindow}
                    onChange={(followWindow) =>
                      change({ anchor: { ...draft.anchor, followWindow } })
                    }
                  />
                  <Toggle
                    label={t.hours}
                    hint={t.hoursHint}
                    checked={draft.quietHours.enabled}
                    onChange={(enabled) =>
                      change({ quietHours: { ...draft.quietHours, enabled } })
                    }
                  />
                  {draft.quietHours.enabled && (
                    <div className="time-row">
                      <label>
                        {t.from}
                        <input
                          type="time"
                          required
                          value={time(draft.quietHours.startMinute)}
                          onChange={(e) =>
                            e.target.value &&
                            change({
                              quietHours: {
                                ...draft.quietHours,
                                startMinute: minute(e.target.value),
                              },
                            })
                          }
                        />
                      </label>
                      <label>
                        {t.until}
                        <input
                          type="time"
                          required
                          value={time(draft.quietHours.endMinute)}
                          onChange={(e) =>
                            e.target.value &&
                            change({
                              quietHours: {
                                ...draft.quietHours,
                                endMinute: minute(e.target.value),
                              },
                            })
                          }
                        />
                      </label>
                    </div>
                  )}
                  <Toggle
                    label={t.autostart}
                    hint={t.autostartHint}
                    checked={draft.autostart}
                    onChange={(autostart) => change({ autostart })}
                  />
                  <Toggle
                    label={t.solid}
                    hint={t.solidHint}
                    checked={draft.solidBackground}
                    onChange={(solidBackground) => change({ solidBackground })}
                  />
                  <div className="utility-actions">
                    <button onClick={() => run(action("resetPosition"))}>
                      {t.reset}
                    </button>
                    <button onClick={() => run(action("toggleVisibility"))}>
                      {t.visibility}
                    </button>
                  </div>
                </div>
              )}
              {section === "integrations" && (
                <div className="settings-panel integrations-panel">
                  <Toggle
                    label={language === "vi" ? "Trò chuyện AI" : "AI chat"}
                    hint={t.chatHint}
                    checked={draft.integrations.ai}
                    onChange={(ai) =>
                      change({ integrations: { ...draft.integrations, ai } })
                    }
                  />
                  {draft.integrations.ai &&
                    (snapshot?.settings.integrations.ai ? (
                      <ModelPicker
                        key={resetKey}
                        vi={language === "vi"}
                        value={draft.integrations.llm}
                        change={(llm) =>
                          change({
                            integrations: { ...draft.integrations, llm },
                          })
                        }
                      />
                    ) : (
                      <p className="integration-hint">
                        {language === "vi"
                          ? "Nhấn Áp dụng để bật AI và cấu hình API key."
                          : "Click Apply to enable AI and configure your API key."}
                      </p>
                    ))}
                  <div className="integration-actions">
                    <button
                      disabled={dirty}
                      onClick={() => run(invoke("open_chat"))}
                    >
                      {t.openChat}
                    </button>
                    {draft.integrations.ai && (
                      <button
                        disabled={dirty}
                        onClick={() => {
                          setSection("workspaces");
                          window.scrollTo(0, 0);
                        }}
                      >
                        {t.workspaces} →
                      </button>
                    )}
                    {dirty &&
                      draft.integrations.ai &&
                      snapshot?.settings.integrations.ai && (
                        <small>
                          {language === "vi"
                            ? "Nhấn Áp dụng để lưu model đã chọn."
                            : "Click Apply to save your model selection."}
                        </small>
                      )}
                  </div>
                  <Info title={t.focus}>{t.focusHint}</Info>
                  <div className="integration-actions">
                    <label>
                      {t.minutes}
                      <select
                        value={draft.focus.durationMinutes}
                        onChange={(e) =>
                          change({
                            focus: {
                              ...draft.focus,
                              durationMinutes: Number(e.target.value),
                            },
                          })
                        }
                      >
                        {[15, 25, 45, 60].map((value) => (
                          <option key={value} value={value}>
                            {value}
                          </option>
                        ))}
                      </select>
                    </label>
                    <button
                      onClick={() =>
                        run(invoke("focus_action", { action: "start" }))
                      }
                      disabled={dirty}
                    >
                      {t.startFocus}
                    </button>
                  </div>
                  <Toggle
                    label={
                      language === "vi"
                        ? "Thông báo khi hết giờ"
                        : "Focus completion notifications"
                    }
                    hint={
                      language === "vi"
                        ? "Chỉ khi bạn bật tùy chọn này."
                        : "Only when you explicitly enable this option."
                    }
                    checked={draft.integrations.focusNotifications}
                    onChange={(focusNotifications) =>
                      change({
                        integrations: {
                          ...draft.integrations,
                          focusNotifications,
                        },
                      })
                    }
                  />
                  <p className="integration-hint">
                    {language === "vi"
                      ? "Tắt mặc định. Không gửi trong giờ yên tĩnh hoặc chế độ im lặng. Hệ điều hành có thể chặn thông báo."
                      : "Off by default. Suppressed during quiet hours and Still & quiet mode. Your OS may block delivery."}
                  </p>
                  {dirty && <p className="integration-hint">{t.applyFirst}</p>}
                  <Packs
                    selected={draft.buddyId}
                    select={selectBuddy}
                    vi={language === "vi"}
                  />
                </div>
              )}
              {section === "privacy" && (
                <div className="privacy-panel">
                  <p className="privacy-promise">
                    <Icon name="privacy" />
                    {t.noCapture}
                  </p>
                  <Info title={t.device}>{t.deviceHint}</Info>
                  <Info
                    title={t.windows}
                    status={draft.anchor.followWindow ? t.enabled : t.disabled}
                  >
                    {t.windowsHint}
                  </Info>
                  <Info
                    title={t.ai}
                    status={draft.integrations.ai ? t.enabled : t.disabled}
                  >
                    {t.aiHint}
                  </Info>
                  <Info
                    title={t.developer}
                    status={
                      draft.integrations.developer ? t.enabled : t.disabled
                    }
                  >
                    {t.developerHint}
                  </Info>
                </div>
              )}
            </fieldset>
            {(section !== "workspaces" || dirty) && (
              <footer className="settings-footer">
                <label className="size-control">
                  <span>
                    {t.size}
                    <output>{draft.sizeDip} DIP</output>
                  </span>
                  <input
                    aria-label={t.size}
                    type="range"
                    min="80"
                    max="320"
                    step="10"
                    disabled={busy}
                    value={draft.sizeDip}
                    onChange={(e) =>
                      change({ sizeDip: Number(e.target.value) })
                    }
                  />
                </label>
                <div className="save-actions">
                  <span className="save-status" role="status">
                    {saved ? t.saved : dirty ? t.draft : t.ready}
                  </span>
                  <button
                    className="cancel-button"
                    onClick={cancel}
                    disabled={!dirty || busy}
                  >
                    {t.cancel}
                  </button>
                  <button
                    className="apply-button"
                    onClick={() => void save()}
                    disabled={!dirty || busy || badModel}
                  >
                    {busy ? t.saving : t.apply}
                  </button>
                </div>
              </footer>
            )}
          </>
        )}
      </div>
    </main>
  );
}
