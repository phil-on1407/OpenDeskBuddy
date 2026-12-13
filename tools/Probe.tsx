import { useEffect, useRef } from "react";
import {
  WebGLRenderer,
  Mesh,
  MeshBasicMaterial,
  TorusGeometry,
  OrthographicCamera,
  Scene,
} from "three";

export default function Probe() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!;
    const renderer = new WebGLRenderer({
      canvas,
      alpha: true,
      antialias: true,
    });
    renderer.setSize(384, 384, false);
    const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
    camera.position.z = 2;
    const scene = new Scene();
    const mesh = new Mesh(
      new TorusGeometry(0.6, 0.18, 16, 64),
      new MeshBasicMaterial({ color: 0xf49024 }),
    );
    scene.add(mesh);
    renderer.render(scene, camera);
    return () => {
      mesh.geometry.dispose();
      mesh.material.dispose();
      renderer.dispose();
    };
  }, []);
  return <canvas ref={ref} title="Transparency probe" />;
}
