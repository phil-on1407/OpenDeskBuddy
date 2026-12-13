export type Point = { x: number; y: number };
export type Regions = { hulls: Point[][]; footAnchor: Point };

// Monotone chain. Projected points can coincide when a part turns edge-on.
export function hull(points: Point[]): Point[] {
  const ordered = points
    .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y))
    .sort((a, b) => a.x - b.x || a.y - b.y);
  function chain(list: Point[]) {
    const out: Point[] = [];
    for (const p of list) {
      while (out.length > 1) {
        const a = out[out.length - 2],
          b = out[out.length - 1];
        if ((b.x - a.x) * (p.y - a.y) > (b.y - a.y) * (p.x - a.x)) break;
        out.pop();
      }
      out.push(p);
    }
    return out.slice(0, -1);
  }
  const result = chain(ordered).concat(chain(ordered.reverse()));
  return result.length >= 3 ? result : [];
}
