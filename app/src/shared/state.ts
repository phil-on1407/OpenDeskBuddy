import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
export interface Anchor {
  monitor: string;
  x: number;
  y: number;
  followWindow: boolean;
}
export interface ModelSelection {
  provider: string;
  base: string;
  model: string;
}
export interface SettingsV1 {
  schemaVersion: 1;
  revision: number;
  buddyId: string;
  sizeDip: number;
  anchor: Anchor;
  motion: "full" | "reduced" | "silent";
  alwaysOnTop: boolean;
  interactionMode: "auto" | "passthrough" | "interactive";
  quietHours: { enabled: boolean; startMinute: number; endMinute: number };
  focus: {
    durationMinutes: number;
    endsAt: number | null;
    breakMinutes: number;
    sessionId: string | null;
    status: "idle" | "running" | "paused" | "finished";
    phase: "work" | "break";
    remainingMs: number;
    sessionDurationMs: number;
    notificationState: "none" | "suppressed" | "pending" | "attempted";
    clockAdjusted: boolean;
  };
  integrations: {
    ai: boolean;
    llm: ModelSelection;
    developer: boolean;
    focusNotifications: boolean;
  };
  personality: "quiet" | "friendly" | "playful";
  language: "en" | "vi";
  pixel: boolean;
  headphones: boolean;
  gaze: boolean;
  onboarded: boolean;
  autostart: boolean;
  solidBackground: boolean;
}
export interface Snapshot {
  revision: number;
  settings: SettingsV1;
  visible: boolean;
  storageError: string | null;
}
export type SettingsPatch = Partial<
  Omit<SettingsV1, "schemaVersion" | "revision">
>;
export const getSnapshot = () => invoke<Snapshot>("get_snapshot");
export const updateSettings = (
  expectedRevision: number,
  patch: SettingsPatch,
) => invoke<Snapshot>("update_settings", { expectedRevision, patch });
export const action = (
  action: "openSettings" | "toggleVisibility" | "resetPosition" | "quit",
) => invoke("dispatch_action", { action });
export async function subscribeState(onChange: (value: Snapshot) => void) {
  let revision = -1;
  let disposed = false;
  let refresh: Promise<void> | undefined;
  const accept = (s: Snapshot) => {
    if (!disposed && s.revision >= revision) {
      revision = s.revision;
      onChange(s);
    }
  };
  const reload = () =>
    (refresh ??= getSnapshot()
      .then(accept)
      .finally(() => {
        refresh = undefined;
      }));
  const unlisten = await listen<Snapshot>("state_changed", ({ payload }) => {
    if (payload.revision > revision + 1 && revision >= 0) {
      void reload();
    } else {
      accept(payload);
    }
  });
  try {
    await reload();
  } catch (error) {
    unlisten();
    throw error;
  }
  return () => {
    disposed = true;
    unlisten();
  };
}
