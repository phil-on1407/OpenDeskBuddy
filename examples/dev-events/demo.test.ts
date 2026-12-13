import { expect, test } from "vitest";
// DELIBERATE DEMO: six passes and three failures. This is not an application test.
for (let i = 1; i <= 6; i++) test(`DEMO passing test ${i}`, () => expect(i).toBe(i));
for (let i = 1; i <= 3; i++) test(`DEMO failing test ${i}`, () => expect(i).toBe(-i));
