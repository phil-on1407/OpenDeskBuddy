import * as T from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { hull, type Regions } from "./hull";

type ClipMap = Record<string, { name: string; loop: boolean }>;
const loops = new Set(["idle", "sleep", "perch", "walk", "drag", "focus"]);
function release(root: T.Object3D) {
  root.traverse((o) => {
    if (!(o instanceof T.Mesh)) return;
    o.geometry.dispose();
    if (o instanceof T.SkinnedMesh) o.skeleton.dispose();
    for (const m of [o.material].flat()) {
      for (const t of Object.values(m))
        if (t instanceof T.Texture) {
          t.dispose();
          t.source.data?.close?.();
        }
      m.dispose();
    }
  });
}

// Keep a small set of support vertices for each rigidly weighted part.
// Reproject only these vertices as the skeleton moves.
function supports(root: T.Object3D) {
  const points = new Map<T.Object3D, T.Vector3[]>();
  root.updateMatrixWorld(true);
  root.traverse((mesh) => {
    if (!(mesh instanceof T.Mesh)) return;
    if (!(mesh instanceof T.SkinnedMesh)) {
      const position = mesh.geometry.attributes.position;
      points.set(
        mesh,
        Array.from({ length: position.count }, (_, i) =>
          new T.Vector3().fromBufferAttribute(position, i),
        ),
      );
      return;
    }
    const a = mesh.geometry.attributes;
    for (let i = 0; i < a.position.count; i++) {
      const index = a.skinIndex.getX(i);
      const bone = mesh.skeleton.bones[index];
      if (!points.has(bone)) points.set(bone, []);
      points
        .get(bone)!
        .push(
          new T.Vector3()
            .fromBufferAttribute(a.position, i)
            .applyMatrix4(mesh.bindMatrix)
            .applyMatrix4(mesh.skeleton.boneInverses[index]),
        );
    }
  });
  return [...points].map(([bone, vs]) => {
    const samples = new Set<T.Vector3>();
    for (const x of [-1, 0, 1])
      for (const y of [-1, 0, 1])
        for (const z of [-1, 0, 1]) {
          const dir = new T.Vector3(x, y, z);
          samples.add(vs.reduce((a, b) => (a.dot(dir) > b.dot(dir) ? a : b)));
        }
    return { bone, vertices: [...samples] };
  });
}

export class BuddyRenderer {
  private scene = new T.Scene();
  private camera = new T.OrthographicCamera(-0.63, 0.63, 1.16, -0.1, 0.01, 10);
  private gpu!: T.WebGLRenderer;
  private actor?: T.Object3D;
  private mixer?: T.AnimationMixer;
  private actions = new Map<string, T.AnimationAction>();
  private current = "idle";
  private parts: ReturnType<typeof supports> = [];
  private generation = 0;
  private paused = true;
  private timer = 0;
  private raf = 0;
  private last = 0;
  private projected = 0;
  private slowFrames = 0;
  private signature = "";
  private gaze = new T.Vector2();
  private size = 160;
  private id = "";
  private url?: string;
  private mapping?: ClipMap;
  private headphones = true;
  private lost = false;
  private retry = 0;
  constructor(
    private publish: (mask: Regions) => void,
    private fallback: (value: boolean) => void,
  ) {}
  mount(canvas: HTMLCanvasElement) {
    this.gpu = new T.WebGLRenderer({
      canvas,
      alpha: true,
      antialias: true,
      powerPreference: "low-power",
    });
    this.gpu.setClearColor(0, 0);
    this.gpu.outputColorSpace = T.SRGBColorSpace;
    this.camera.position.set(0, 0, 4);
    this.camera.updateMatrixWorld();
    const key = new T.DirectionalLight(0xffebda, 2.05);
    key.position.set(-3, 5, 4);
    const rim = new T.DirectionalLight(0xffdfaf, 2.6);
    rim.position.set(2, 3, -3);
    this.scene.add(key, rim, new T.HemisphereLight(0xfff8f4, 0xffdccf, 1.77));
    canvas.addEventListener("webglcontextlost", this.onLost);
    canvas.addEventListener("webglcontextrestored", this.onRestored);
  }
  private onLost = (e: Event) => {
    e.preventDefault();
    this.lost = true;
    this.stop();
    this.fallback(true);
  };
  private onRestored = () => {
    if (this.retry++ < 2) {
      this.lost = false;
      void this.loadPack(this.id, this.url, this.mapping, this.headphones);
    }
  };
  async loadPack(
    id: string,
    url?: string,
    mapping?: ClipMap,
    headphones = true,
  ) {
    this.headphones = headphones;
    this.url = url;
    this.mapping = mapping;
    const token = ++this.generation;
    this.id = id;
    this.fallback(true);
    this.clear();
    try {
      const loader = new GLTFLoader();
      const model = url?.startsWith("data:")
        ? await loader.parseAsync(
            Uint8Array.from(atob(url.slice(url.indexOf(",") + 1)), (c) =>
              c.charCodeAt(0),
            ).buffer,
            "",
          )
        : await loader.loadAsync(url ?? "/buddies/" + id + "/buddy.glb");

      if (token !== this.generation) {
        release(model.scene);
        return;
      }
      this.actor = model.scene;
      // Reserve the widest sweep at the foot pivot. Clip changes never zoom.
      if (!mapping) {
        const span =
          id === "luna"
            ? 0.84
            : id === "dragon"
              ? 0.89
              : id === "mochi" || id === "codex-fox"
                ? 0.96
                : 1;
        this.actor.scale.setScalar(span);
      }
      this.actor.rotation.y = mapping ? 0 : 0.16;
      this.scene.add(this.actor);
      this.parts = supports(this.actor);

      if (mapping) {
        const bounds = new T.Box3().setFromObject(this.actor, true);
        const size = bounds.getSize(new T.Vector3());
        const center = bounds.getCenter(new T.Vector3());
        const scale = 1 / Math.max(size.x, size.y, size.z);
        if (!Number.isFinite(scale)) throw Error("Invalid bounds");
        const group = new T.Group();
        group.scale.setScalar(scale);
        group.position.set(
          -center.x * scale,
          -bounds.min.y * scale,
          -center.z * scale,
        );
        group.add(this.actor);
        this.scene.add(group);
        this.actor = group;
      }
      this.mixer = new T.AnimationMixer(model.scene);
      const entries = mapping
        ? Object.entries(mapping)
        : model.animations.map(
            (clip) =>
              [
                clip.name,
                { name: clip.name, loop: loops.has(clip.name) },
              ] as const,
          );
      for (const [key, spec] of entries) {
        const clip = model.animations.find((a) => a.name === spec.name);
        if (!clip) continue;
        if (!mapping && id === "mochi" && !headphones && key === "focus")
          clip.tracks = clip.tracks.filter(
            (t) => !t.name.startsWith("Headset."),
          );
        const action = this.mixer.clipAction(mapping ? clip.clone() : clip);
        if (!spec.loop) action.setLoop(T.LoopOnce, 1);
        action.clampWhenFinished = key !== "blink";
        this.actions.set(key, action);
      }
      if (!this.actions.has("idle")) throw Error("Missing idle");
      this.signature = "";
      this.play(this.current);
      // WebKit can mark a newly created nonactivating overlay as hidden.
      // Draw its initial pose once. Only visible windows schedule animation.
      this.mixer.update(0);
      this.draw(performance.now());
      this.resume();
    } catch {
      if (token === this.generation) {
        this.clear();
        this.fallback(true);
      }
    }
  }
  play(key: string) {
    if (key === "blink") {
      if (this.current !== "sleep" && this.current !== "wake")
        this.actions.get(key)?.reset().play();
      return;
    }
    if (key === "sleep") this.actions.get("blink")?.stop();
    const prev = this.actions.get(this.current) ?? this.actions.get("idle");
    this.current = key;
    const next = this.actions.get(key) ?? this.actions.get("idle");
    if (!next) return;
    next.reset().setEffectiveWeight(1).play();
    if (prev && prev !== next && prev.isScheduled())
      next.crossFadeFrom(prev, 0.18, false);
    // WebKit may pause the frame loop while the app changes the selected pose.
    if (
      this.paused &&
      this.actor &&
      this.mixer &&
      this.gpu.domElement.dataset.pack
    ) {
      this.mixer.update(0.2);
      this.draw(performance.now());
    }
  }
  setGaze(x: number, y: number) {
    this.gaze.set(x, y).clampLength(0, 1);
  }
  resize(size: number) {
    this.size = size;
    this.gpu.setPixelRatio(Math.min(2, window.devicePixelRatio, 512 / size));
    this.gpu.setSize(size, size, false);
    this.signature = "";
  }
  private mask() {
    const v = new T.Vector3();
    const hulls = this.parts
      .filter((p) => !p.bone.name.startsWith("Lid"))
      .map(({ bone, vertices }) =>
        hull(
          vertices.map((p) => {
            v.copy(p).applyMatrix4(bone.matrixWorld).project(this.camera);
            return {
              x: Math.round(((v.x + 1) * this.size) / 4) * 2,
              y: Math.round(((1 - v.y) * this.size) / 4) * 2,
            };
          }),
        ),
      )
      .filter((h) => h.length > 2)
      .slice(0, 24);
    const signature = JSON.stringify(hulls);
    if (signature !== this.signature && hulls.length) {
      this.signature = signature;
      this.publish({
        hulls,
        footAnchor: { x: this.size * 0.5, y: this.size * 0.92 },
      });
    }
  }
  private draw(now: number) {
    if (!this.actor || this.lost) return;
    this.actor.rotation.y = (this.mapping ? 0 : 0.14) + 0.135 * this.gaze.x;
    this.actor.rotation.x = 0.075 * this.gaze.y;
    this.gpu.render(this.scene, this.camera);
    const canvas = this.gpu.domElement;
    if (canvas.dataset.clip !== this.current)
      canvas.dataset.clip = this.current;
    if (!this.signature || now - this.projected > 90) {
      this.mask();
      this.projected = now;
    }
    if (this.gpu.domElement.dataset.pack !== this.id) {
      this.gpu.domElement.dataset.pack = this.id;
      this.fallback(false);
    }
  }
  private frame = (now: number) => {
    if (this.paused || this.lost || !this.actor) return;
    const dt = Math.min(
      this.current === "sleep" ? 0.3 : 0.15,
      (now - this.last) / 1000,
    );
    this.last = now;
    this.mixer?.update(dt);
    this.draw(now);
    const fps =
      this.current === "sleep"
        ? 4
        : ["idle", "focus", "perch"].includes(this.current)
          ? 16
          : 30;
    if (fps === 30 && dt > 0.045) {
      if (++this.slowFrames >= 6 && this.gpu.getPixelRatio() > 1) {
        this.gpu.setPixelRatio(Math.max(1, this.gpu.getPixelRatio() * 0.75));
        this.slowFrames = 0;
      }
    } else this.slowFrames = 0;
    this.timer = window.setTimeout(
      () => (this.raf = requestAnimationFrame(this.frame)),
      Math.max(0, 1000 / fps - 10 - (performance.now() - now)),
    );
  };
  private stop() {
    clearTimeout(this.timer);
    cancelAnimationFrame(this.raf);
  }
  private resume() {
    this.stop();
    this.last = performance.now();
    if (!this.paused && !this.lost && this.actor)
      this.raf = requestAnimationFrame(this.frame);
  }
  suspend(flag: boolean) {
    this.paused = flag;
    this.resume();
  }
  private clear() {
    this.stop();
    delete this.gpu.domElement.dataset.pack;
    this.mixer?.stopAllAction();
    if (this.actor) {
      if (this.mixer) this.mixer.uncacheRoot(this.mixer.getRoot());
      this.scene.remove(this.actor);
      release(this.actor);
    }
    this.actor = undefined;
    this.mixer = undefined;
    this.parts = [];
    this.actions.clear();
  }
  dispose() {
    this.generation++;
    if (!this.gpu) return;
    this.clear();
    this.gpu.domElement.removeEventListener("webglcontextlost", this.onLost);
    this.gpu.domElement.removeEventListener(
      "webglcontextrestored",
      this.onRestored,
    );
    this.gpu.dispose();
  }
}
