import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { BuddyRenderer } from "./BuddyRenderer";
import type { Regions } from "./hull";
const publish = (mask: Regions) => {
  if ("__TAURI_INTERNALS__" in window)
    void invoke("set_hit_regions", mask).catch(console.error);
};
export default function Character({
  id,
  visible,
  reduced,
  clip = "idle",
  pixel = false,
  headphones = false,
  blink = false,
  gaze = false,
  generation = 0,
}: {
  id: string;
  visible: boolean;
  reduced: boolean;
  clip?: string;
  pixel?: boolean;
  headphones?: boolean;
  blink?: boolean;
  gaze?: boolean;
  generation?: number;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const engine = useRef<BuddyRenderer | undefined>(undefined);
  const [fallback, setFallback] = useState(true);
  const sprite = pixel && id === "mochi";
  useEffect(() => {
    const el = canvas.current!;
    const renderer = new BuddyRenderer(publish, setFallback);
    const resize = () => {
      const size = el.clientWidth;
      if (!size) return;
      engine.current?.resize(size);
      publish({
        hulls: [
          Array.from({ length: 16 }, (_, i) => ({
            x: size * (0.5 + 0.35 * Math.cos((i * Math.PI) / 8)),
            y: size * (0.53 + 0.4 * Math.sin((i * Math.PI) / 8)),
          })),
        ],
        footAnchor: { x: size * 0.5, y: size * 0.92 },
      });
    };
    const observer = new ResizeObserver(resize);
    observer.observe(el);
    if (!sprite && !reduced) {
      try {
        renderer.mount(el);
        engine.current = renderer;
      } catch {
        setFallback(true);
      }
    }
    resize();
    return () => {
      observer.disconnect();
      renderer.dispose();
      engine.current = undefined;
    };
  }, [sprite, reduced]);
  useEffect(() => {
    void engine.current?.loadPack(id, undefined, undefined, headphones);
  }, [id, sprite, reduced, headphones]);
  useEffect(() => {
    engine.current?.play(clip);
  }, [clip, id, sprite, reduced, generation]);
  useEffect(() => {
    const sync = () => engine.current?.suspend(!visible || document.hidden);
    sync();
    document.addEventListener("visibilitychange", sync);
    return () => document.removeEventListener("visibilitychange", sync);
  }, [visible, sprite, reduced]);
  useEffect(() => {
    if (blink) engine.current?.play("blink");
  }, [blink]);
  useEffect(() => {
    const move = (e: PointerEvent) =>
      engine.current?.setGaze(
        (e.clientX / window.innerWidth) * 2 - 1,
        (e.clientY / window.innerHeight) * 2 - 1,
      );
    const reset = () => engine.current?.setGaze(0, 0);
    if (gaze) {
      window.addEventListener("pointermove", move);
      document.addEventListener("pointerleave", reset);
    }
    return () => {
      window.removeEventListener("pointermove", move);
      document.removeEventListener("pointerleave", reset);
      reset();
    };
  }, [gaze]);
  const show = fallback || sprite || reduced;
  return (
    <>
      <canvas ref={canvas} style={{ opacity: show ? 0 : 1 }} aria-label={id} />
      {show && (
        <img
          alt={id}
          draggable={false}
          style={{
            position: "absolute",
            inset: 0,
            width: "100%",
            imageRendering: sprite ? "pixelated" : "auto",
          }}
          src={"/buddies/" + id + (sprite ? "/pixel.png" : "/poster.png")}
          onError={(e) => {
            e.currentTarget.onerror = null;
            e.currentTarget.src = "/owl.svg";
          }}
        />
      )}
    </>
  );
}
