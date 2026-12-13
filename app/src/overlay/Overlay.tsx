import { CommunitySprite } from "../shared/Community";
import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { type SettingsV1, updateSettings } from "../shared/state";
import Character from "../renderer/Character";
import { useSnapshot } from "../shared/useSnapshot";
export default function Overlay() {
  const { snapshot: saved } = useSnapshot();
  const [preview, setPreview] = useState<SettingsV1 | null>(null);
  const snapshot = saved && preview ? { ...saved, settings: preview } : saved;
  const introduced = useRef(false);
  useEffect(() => {
    const sub = listen<SettingsV1 | null>("buddy_preview", (e) =>
      setPreview(e.payload),
    );
    return () => {
      void sub.then((fn) => fn());
    };
  }, []);
  useEffect(() => {
    if (!saved || saved.settings.onboarded || introduced.current) return;
    introduced.current = true;
    void invoke("show_bubble", {
      text:
        saved.settings.language === "vi"
          ? "Nhấp đúp để chat. Nhấp chuột phải để tạo workspace."
          : "Double-click to chat. Right-click to set up a workspace.",
    })
      .then(() => updateSettings(saved.revision, { onboarded: true }))
      .catch(console.error);
  }, [saved]);
  const down = useRef<{ x: number; y: number; dragging: boolean } | undefined>(
    undefined,
  );
  const [drag, setDrag] = useState(false);
  const dragStart = useRef<Promise<unknown>>(Promise.resolve());
  const finishDrag = () => {
    const wasDragging = down.current?.dragging;
    down.current = undefined;
    setDrag(false);
    if (wasDragging)
      void dragStart.current
        .then(() => invoke("end_drag"))
        .catch(console.error);
  };
  useEffect(() => {
    const sub = listen("drag_ended", () => {
      down.current = undefined;
      setDrag(false);
    });
    return () => {
      void sub.then((fn) => fn());
    };
  }, []);
  const [pose, setPose] = useState({
    clip: "idle",
    generation: 0,
    blink: false,
  });
  const pending = useRef<string | null>(null);
  useEffect(() => {
    if (!snapshot?.visible) return;
    let active = true;
    let timer = 0;
    const tick = async () => {
      const now = new Date();
      const reaction = pending.current;
      pending.current = null;
      try {
        const next = await invoke<typeof pose>("behavior", {
          minute: now.getHours() * 60 + now.getMinutes(),
          drag,
          reaction,
        });
        if (active)
          setPose((old) =>
            next.clip === old.clip &&
            next.generation === old.generation &&
            next.blink === old.blink
              ? old
              : next,
          );
      } catch (error) {
        console.error(error);
      } finally {
        if (active) timer = window.setTimeout(tick, 200);
      }
    };
    void tick();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [
    drag,
    snapshot?.visible,
    snapshot?.settings.buddyId,
    saved?.settings.focus.status,
  ]);
  return (
    <div
      className={
        snapshot?.settings.solidBackground ? "overlay solid" : "overlay"
      }
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        down.current = { x: e.clientX, y: e.clientY, dragging: false };
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        const d = down.current;
        if (
          d &&
          !d.dragging &&
          Math.hypot(e.clientX - d.x, e.clientY - d.y) >= 5
        ) {
          d.dragging = true;
          setDrag(true);
          dragStart.current = invoke("begin_drag", {
            offset: { x: d.x, y: d.y },
          }).catch((error) => {
            if (down.current === d) {
              down.current = undefined;
              setDrag(false);
            }
            console.error(error);
          });
        }
      }}
      onPointerUp={() => {
        const d = down.current;
        finishDrag();
        if (d && !d.dragging) pending.current = "wave";
      }}
      onDoubleClick={() => void invoke("open_chat")}
      onLostPointerCapture={finishDrag}
      onPointerCancel={finishDrag}
      onContextMenu={(e) => {
        e.preventDefault();
        void invoke("open_context_menu").catch(console.error);
      }}
    >
      {snapshot?.settings.buddyId.includes(".") ? (
        <CommunitySprite
          id={snapshot.settings.buddyId}
          clip={pose.clip}
          visible={snapshot.visible}
          reduced={snapshot.settings.motion === "reduced"}
        />
      ) : (
        snapshot && (
          <Character
            id={snapshot.settings.buddyId}
            visible={snapshot.visible}
            reduced={snapshot.settings.motion === "reduced"}
            clip={drag ? "drag" : pose.clip}
            generation={pose.generation}
            blink={pose.blink}
            gaze={snapshot.settings.gaze}
            pixel={snapshot.settings.pixel}
            headphones={snapshot.settings.headphones}
          />
        )
      )}
    </div>
  );
}
