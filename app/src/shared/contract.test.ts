import { expect, it, vi } from "vitest";
import fixture from "../../fixtures/settings-v1.json";
import { subscribeState, type Snapshot } from "./state";

const ipc = vi.hoisted(() => ({ listen: vi.fn(), invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: ipc.invoke }));
vi.mock("@tauri-apps/api/event", () => ({ listen: ipc.listen }));

it("receives the Rust settings fixture, ignores stale edits and recovers a missed revision", async () => {
  const off = vi.fn();
  const snapshot = (revision: number): Snapshot => ({
    revision,
    settings: {
      ...fixture,
      schemaVersion: 1,
      revision,
      motion: "silent",
      language: "en",
      personality: "friendly",
      focus: {
        ...fixture.focus,
        status: "idle",
        phase: "work",
        notificationState: "none",
      },
      interactionMode: "auto",
    },
    visible: true,
    storageError: null,
  });
  ipc.listen.mockResolvedValue(off);
  ipc.invoke
    .mockResolvedValueOnce(snapshot(2))
    .mockResolvedValueOnce(snapshot(5));
  const receive = vi.fn();
  const stop = await subscribeState(receive);
  expect(ipc.listen.mock.invocationCallOrder[0]).toBeLessThan(
    ipc.invoke.mock.invocationCallOrder[0],
  );
  expect(receive.mock.calls[0][0].settings).toEqual(fixture);
  const send = ipc.listen.mock.calls[0][1];
  send({ payload: snapshot(1) });
  send({ payload: snapshot(4) });
  await vi.waitFor(() => expect(receive).toHaveBeenLastCalledWith(snapshot(5)));
  stop();
  send({ payload: snapshot(6) });
  expect(receive).toHaveBeenCalledTimes(2);
  expect(off).toHaveBeenCalledOnce();
});
