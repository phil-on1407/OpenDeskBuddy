import { useEffect, useRef, useState } from "react";
import { BuddyRenderer } from "../renderer/BuddyRenderer";
import { invoke } from "@tauri-apps/api/core";

type Clip = {
  frames: [number, number, number, number][];
  fps: number;
  loop: boolean;
};
type Pack = {
  token?: string;
  posterDataUrl: string;
  sheetDataUrl: string;
  modelDataUrl: string;
  fallbacks: string[];
  manifest: {
    id: string;
    kind: "sprite" | "glb";
    name: string;
    footAnchor: [number, number];
    rendering: string;
    license: string;
    attribution: string;
    clips: Record<string, Clip & { name: string; duration: number }>;
    aliases?: Record<string, string>;
  };
};

export function Packs({
  selected,
  select,
  vi,
}: {
  selected: string;
  select: (id: string) => void;
  vi: boolean;
}) {
  const [packs, list] = useState<Pack[]>([]);
  const [pending, preview] = useState<Pack | null>(null);
  const [message, error] = useState("");
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    error("");
    try {
      await fn();
    } catch (e) {
      error(String(e));
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    void run(async () => list(await invoke<Pack[]>("pack_list")));
  }, []);
  useEffect(
    () => () => {
      if (pending?.token)
        void invoke("pack_discard", { token: pending.token }).catch(() => {});
    },
    [pending],
  );
  return (
    <section className="community">
      <h3>{vi ? "Bạn đồng hành cộng đồng" : "Community buddies"}</h3>
      <button
        disabled={busy || !!pending}
        onClick={() =>
          void run(async () =>
            preview(await invoke<Pack | null>("pack_import")),
          )
        }
      >
        {vi ? "Nhập từ ZIP" : "Import local ZIP"}
      </button>
      {pending && (
        <article>
          <div style={{ width: 160, height: 160, position: "relative" }}>
            <PackVisual
              pack={pending}
              clip="idle"
              visible
              reduced={false}
              publish={false}
            />
          </div>
          <p>{pending.fallbacks.join(", ")}</p>
          <p>
            {pending.manifest.name} · {pending.manifest.license} ·{" "}
            {pending.manifest.attribution}
          </p>
          <button
            disabled={busy}
            onClick={() =>
              void run(async () => {
                const pack = await invoke<Pack>("pack_install", {
                  token: pending.token,
                });
                list([...packs, pack]);
                preview(null);
                select(pack.manifest.id);
              })
            }
          >
            {vi ? "Cài đặt" : "Install"}
          </button>
          <button disabled={busy} onClick={() => preview(null)}>
            {vi ? "Hủy" : "Cancel"}
          </button>
        </article>
      )}
      {packs.map((p) => (
        <article key={p.manifest.id}>
          <img src={p.posterDataUrl} width="48" alt="" />
          <button
            aria-pressed={selected === p.manifest.id}
            onClick={() => select(p.manifest.id)}
          >
            {p.manifest.name} {selected === p.manifest.id ? "✓" : ""}
          </button>
          <button
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await invoke("pack_uninstall", { id: p.manifest.id });
                list(packs.filter((x) => x !== p));
                if (selected === p.manifest.id) select("owl");
              })
            }
          >
            {vi ? "Gỡ" : "Remove"}
          </button>
        </article>
      ))}
      <p role="status">{message}</p>
    </section>
  );
}

export function CommunitySprite({
  id,
  clip,
  visible,
  reduced,
}: {
  id: string;
  clip: string;
  visible: boolean;
  reduced: boolean;
}) {
  const [pack, set] = useState<Pack>();
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let live = true;
    set(undefined);
    void invoke<Pack>("pack_get", { id })
      .then((p) => {
        if (live) set(p);
      })
      .catch(console.error);
    return () => {
      live = false;
    };
  }, [id]);
  return pack ? (
    <PackVisual pack={pack} clip={clip} visible={visible} reduced={reduced} />
  ) : (
    <canvas ref={ref} />
  );
}

function PackVisual({
  pack,
  clip,
  visible,
  reduced,
  publish = true,
}: {
  pack: Pack;
  clip: string;
  visible: boolean;
  reduced: boolean;
  publish?: boolean;
}) {
  return pack.manifest.kind === "glb" ? (
    <CommunityModel
      pack={pack}
      clip={clip}
      visible={visible}
      reduced={reduced}
      publish={publish}
    />
  ) : (
    <SpriteVisual
      pack={pack}
      clip={clip}
      visible={visible}
      reduced={reduced}
      publish={publish}
    />
  );
}
function SpriteVisual({
  pack,
  clip,
  visible,
  reduced,
  publish,
}: {
  pack: Pack;
  clip: string;
  visible: boolean;
  reduced: boolean;
  publish: boolean;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!pack || !visible) return;
    const { manifest: m } = pack;
    const canvas = ref.current!;
    const ctx = canvas.getContext("2d")!;
    const img = new Image();
    const seq = m.clips[m.aliases?.[clip] ?? clip] ?? m.clips.idle;
    let index = 0,
      timer = 0;
    const draw = () => {
      const [x, y, w, h] = seq.frames[index];
      ctx.clearRect(0, 0, 512, 512);
      ctx.imageSmoothingEnabled = m.rendering !== "pixelated";
      ctx.drawImage(img, x, y, w, h, 0, 0, 512, 512);
      index++;
      if (
        !reduced &&
        seq.frames.length > 1 &&
        (seq.loop || index < seq.frames.length)
      ) {
        index %= seq.frames.length;
        timer = window.setTimeout(draw, 1000 / seq.fps);
      }
    };
    img.onload = draw;
    img.src = pack.sheetDataUrl;
    const resize = new ResizeObserver(() => {
      const d = canvas.clientWidth;
      if (publish)
        void invoke("set_hit_regions", {
          hulls: [
            [
              { x: d * 0.12, y: d * 0.1 },
              { x: d * 0.88, y: d * 0.1 },
              { x: d * 0.88, y: d * 0.93 },
              { x: d * 0.12, y: d * 0.93 },
            ],
          ],
          footAnchor: { x: m.footAnchor[0] * d, y: m.footAnchor[1] * d },
        });
    });
    resize.observe(canvas);
    return () => {
      resize.disconnect();
      img.onload = null;
      clearTimeout(timer);
    };
  }, [clip, pack, visible, reduced, publish]);
  return (
    <canvas
      width={512}
      height={512}
      ref={ref}
      aria-label={pack.manifest.name}
      style={{
        width: "100%",
        height: "100%",
        imageRendering:
          pack?.manifest.rendering === "pixelated" ? "pixelated" : "auto",
      }}
    />
  );
}

function CommunityModel({
  pack,
  clip,
  visible,
  reduced,
  publish,
}: {
  pack: Pack;
  clip: string;
  visible: boolean;
  reduced: boolean;
  publish: boolean;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const engine = useRef<BuddyRenderer | undefined>(undefined);
  const [fallback, setFallback] = useState(true);
  useEffect(() => {
    const el = canvas.current!;
    const renderer = new BuddyRenderer((mask) => {
      if (publish) void invoke("set_hit_regions", mask).catch(console.error);
    }, setFallback);
    const resize = () => {
      const size = el.clientWidth;
      if (!size) return;
      engine.current?.resize(size);
      if (publish)
        void invoke("set_hit_regions", {
          hulls: [
            [
              { x: size * 0.12, y: size * 0.1 },
              { x: size * 0.88, y: size * 0.1 },
              { x: size * 0.88, y: size * 0.93 },
              { x: size * 0.12, y: size * 0.93 },
            ],
          ],
          footAnchor: {
            x: size * pack.manifest.footAnchor[0],
            y: size * pack.manifest.footAnchor[1],
          },
        }).catch(console.error);
    };
    const observer = new ResizeObserver(resize);
    observer.observe(el);
    if (!reduced) {
      try {
        renderer.mount(el);
        engine.current = renderer;
        resize();
        void renderer.loadPack(
          pack.manifest.id,
          pack.modelDataUrl,
          pack.manifest.clips,
        );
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
  }, [pack, reduced, publish]);
  useEffect(() => {
    engine.current?.play(
      pack.manifest.aliases?.[clip] ??
        (pack.manifest.clips[clip] ? clip : "idle"),
    );
  }, [clip, pack, reduced]);
  useEffect(() => {
    const sync = () => engine.current?.suspend(!visible || document.hidden);
    sync();
    document.addEventListener("visibilitychange", sync);
    return () => document.removeEventListener("visibilitychange", sync);
  }, [visible, pack, reduced]);
  return (
    <>
      <canvas
        ref={canvas}
        aria-label={pack.manifest.name}
        style={{
          width: "100%",
          height: "100%",
          opacity: fallback || reduced ? 0 : 1,
        }}
      />
      {(fallback || reduced) && (
        <img
          src={pack.posterDataUrl}
          alt={pack.manifest.name}
          draggable={false}
          style={{ position: "absolute", inset: 0, width: "100%" }}
        />
      )}
    </>
  );
}
