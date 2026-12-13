import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useSnapshot } from "../shared/useSnapshot";
import "./focus.css";
type Action =
  | "start"
  | "pause"
  | "resume"
  | "cancel"
  | "finish"
  | "break"
  | "done"
  | "configure"
  | "hide";
export default function Focus() {
  const { snapshot, error: loadError } = useSnapshot();
  const [now, setNow] = useState(Date.now());
  const [error, setError] = useState("");
  const [anchor, setAnchor] = useState({ flipped: false, arrow: 150 });
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 250);
    const listener = listen<typeof anchor>("focus_anchor", (e) =>
      setAnchor(e.payload),
    );
    const failure = listen<string>("focus_error", (e) => setError(e.payload));
    return () => {
      clearInterval(timer);
      void listener.then((off) => off());
      void failure.then((off) => off());
    };
  }, []);
  const act = (
    action: Action,
    options?: { durationMinutes?: number; breakMinutes?: number },
  ) => {
    void invoke("focus_action", { action, ...options })
      .then(() => setError(""))
      .catch((e) => setError(String(e)));
  };
  if (!snapshot)
    return (
      <section className="focus-popover">
        <p role="status">{loadError || "Loading focus session…"}</p>
      </section>
    );
  const f = snapshot.settings.focus,
    vi = snapshot.settings.language === "vi";
  const active = f.status === "running" || f.status === "paused";
  const remaining =
    f.status === "running" && f.endsAt !== null
      ? Math.max(0, Math.min(f.sessionDurationMs, f.endsAt - now))
      : f.status === "idle"
        ? f.durationMinutes * 60_000
        : f.remainingMs;
  const seconds = Math.ceil(remaining / 1000),
    time = `${Math.floor(seconds / 60)
      .toString()
      .padStart(2, "0")}:${(seconds % 60).toString().padStart(2, "0")}`;
  const fraction =
    f.status === "idle"
      ? 1
      : Math.max(0, Math.min(1, remaining / (f.sessionDurationMs || 1)));
  return (
    <section
      className={`focus-popover ${anchor.flipped ? "focus-flipped" : ""}`}
      style={{ "--focus-arrow": `${anchor.arrow}px` } as React.CSSProperties}
      aria-label={vi ? "Phiên tập trung" : "Focus session"}
    >
      <button
        className="focus-close"
        aria-label={vi ? "Ẩn bộ đếm" : "Hide timer"}
        onClick={() => act("hide")}
      >
        ×
      </button>
      <h1>
        {f.phase === "break" && f.status !== "idle"
          ? vi
            ? "Giờ nghỉ"
            : "Break time"
          : vi
            ? "Phiên tập trung"
            : "Focus session"}
      </h1>
      <div className="focus-dial">
        <svg viewBox="0 0 180 180" aria-hidden="true">
          <circle className="focus-track" cx="90" cy="90" r="77" />
          <circle
            className="focus-progress"
            cx="90"
            cy="90"
            r="77"
            pathLength="100"
            strokeDasharray={`${fraction * 100} 100`}
          />
        </svg>
        <div className="focus-clock">
          <strong role="timer" aria-label={time}>
            {time}
          </strong>
          <span>
            {f.status === "paused"
              ? vi
                ? "Đã tạm dừng"
                : "Paused"
              : f.status === "finished"
                ? vi
                  ? "Hoàn tất"
                  : "Complete"
                : f.phase === "break" && active
                  ? vi
                    ? "Thư giãn một chút"
                    : "Take a breath"
                  : vi
                    ? "Từng việc một"
                    : "One thing at a time"}
          </span>
        </div>
      </div>
      <div className="focus-actions">
        {f.status === "idle" ? (
          <button className="focus-primary" onClick={() => act("start")}>
            {vi ? "Bắt đầu" : "Start focus"}
          </button>
        ) : f.status === "finished" ? (
          <>
            <button className="focus-primary" onClick={() => act("break")}>
              {vi ? "Nghỉ" : "Take a break"}
            </button>
            <button onClick={() => act("done")}>{vi ? "Xong" : "Done"}</button>
          </>
        ) : (
          <>
            <button
              aria-label={
                f.status === "paused"
                  ? vi
                    ? "Tiếp tục"
                    : "Resume"
                  : vi
                    ? "Tạm dừng"
                    : "Pause"
              }
              onClick={() => act(f.status === "paused" ? "resume" : "pause")}
            >
              {f.status === "paused" ? "▶" : "Ⅱ"}
            </button>
            <button
              aria-label={vi ? "Dừng" : "Stop"}
              onClick={() => act("cancel")}
            >
              ■
            </button>
          </>
        )}
      </div>
      <div className="focus-durations">
        <div>
          <span>{vi ? "Tập trung" : "Focus"}</span>
          <button
            disabled={active || f.durationMinutes <= 1}
            aria-label="Shorter focus"
            onClick={() =>
              act("configure", { durationMinutes: f.durationMinutes - 1 })
            }
          >
            −
          </button>
          <b>{f.durationMinutes}m</b>
          <button
            disabled={active || f.durationMinutes >= 180}
            aria-label="Longer focus"
            onClick={() =>
              act("configure", { durationMinutes: f.durationMinutes + 1 })
            }
          >
            +
          </button>
        </div>
        <div>
          <span>{vi ? "Nghỉ" : "Break"}</span>
          <button
            disabled={active || f.breakMinutes <= 1}
            aria-label="Shorter break"
            onClick={() =>
              act("configure", { breakMinutes: f.breakMinutes - 1 })
            }
          >
            −
          </button>
          <b>{f.breakMinutes}m</b>
          <button
            disabled={active || f.breakMinutes >= 60}
            aria-label="Longer break"
            onClick={() =>
              act("configure", { breakMinutes: f.breakMinutes + 1 })
            }
          >
            +
          </button>
        </div>
      </div>
      {f.clockAdjusted && (
        <p className="focus-note" role="status">
          {vi
            ? "Đồng hồ hệ thống đã đổi; thời gian còn lại được giữ đúng."
            : "System clock changed; elapsed time was preserved."}
        </p>
      )}
      {(error || loadError) && (
        <p className="focus-error" role="alert">
          {error || loadError}
        </p>
      )}
    </section>
  );
}
