import { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { invoke } from "@tauri-apps/api/core";
import "./Bubble.css";
import { useSnapshot } from "../shared/useSnapshot";
type DevEvent = {
  runId: string;
  summary: string;
  success: boolean;
  counts?: { passed: number; failed: number; skipped: number };
  failures: string[];
};
export default function Bubble() {
  const vi = useSnapshot().snapshot?.settings.language === "vi";
  const [text, setText] = useState("Hello! / Xin chào!");
  const [event, setEvent] = useState<DevEvent | null>(null);
  const [expanded, setExpanded] = useState(false);
  useEffect(() => {
    let disposed = false;
    const stops: (() => void)[] = [];
    const register = (stop: () => void) => {
      if (disposed) stop();
      else stops.push(stop);
    };
    void listen<string>("bubble_text", (e) => {
      setText(e.payload);
      setEvent(null);
      setExpanded(false);
    }).then(register);
    void listen<DevEvent>("dev_event", (e) => {
      setEvent(e.payload);
      setExpanded(false);
      setText(e.payload.summary);
    }).then(register);
    return () => {
      disposed = true;
      stops.forEach((stop) => stop());
    };
  }, []);
  const close = async () => {
    await invoke("close_dev_failures");
    setExpanded(false);
    setEvent(null);
  };
  const showFailures = async () => {
    const latest = await invoke<DevEvent | null>("get_dev_event");
    if (latest) {
      setEvent(latest);
      setText(latest.summary);
    }
    await invoke("show_dev_failures");
    setExpanded(true);
  };
  return (
    <div
      className={`bubble dev-bubble${expanded ? " expanded" : ""}`}
      role="status"
    >
      <button
        className="dev-close"
        aria-label="Close / Đóng"
        onClick={() => void close()}
      >
        ×
      </button>
      <p>{text}</p>
      {event && !event.success && !expanded && (
        <button
          aria-label="Show failures / Xem lỗi"
          className="dev-show"
          onClick={() => void showFailures()}
        >
          {vi ? "Xem lỗi" : "Show failures"}
        </button>
      )}
      {expanded && event && (
        <section
          aria-label="Test failures / Kiểm thử lỗi"
          className="dev-failures"
        >
          {event.counts && (
            <p>
              {event.counts.passed} passed · {event.counts.failed} failed ·{" "}
              {event.counts.skipped} skipped
            </p>
          )}
          <ul>
            {event.failures.map((name, i) => (
              <li key={i}>{name}</li>
            ))}
          </ul>
          {!event.failures.length && (
            <p>
              No test details supplied. Check your terminal.
              <br />
              Xem chi tiết trong terminal.
            </p>
          )}
          {event.counts && event.counts.failed > event.failures.length && (
            <p>
              Showing {event.failures.length} of {event.counts.failed} failures.
            </p>
          )}
        </section>
      )}
    </div>
  );
}
