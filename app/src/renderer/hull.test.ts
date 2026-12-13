import { it, expect } from "vitest";
import { hull } from "./hull";
it("keeps the four outer vertices and ignores invalid projections", () => {
  const vertices = [
    { x: 0, y: 0 },
    { x: 2, y: 0 },
    { x: 2, y: 2 },
    { x: 0, y: 2 },
  ];
  expect(
    hull([
      ...vertices,
      vertices[0],
      { x: 1, y: 1 },
      { x: 1, y: 0 },
      { x: NaN, y: 1 },
    ]),
  ).toEqual(vertices);
  expect(hull(vertices.slice(0, 2))).toEqual([]);
});
