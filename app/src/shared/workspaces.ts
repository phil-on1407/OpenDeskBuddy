import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
export type Target =
  | { kind: "app"; path: string; folder: string | null }
  | { kind: "codex"; folder: string | null }
  | { kind: "folder"; path: string }
  | { kind: "link"; url: string };
export type Workspace = {
  id: number;
  name: string;
  phrase: string;
  autoOpen: boolean;
  targets: Target[];
};
export type LaunchReport = {
  id: number;
  name: string;
  confirm: boolean;
  opened: string[];
  failed: string[];
};
export function useWorkspaces() {
  const [items, set] = useState<Workspace[]>([]);
  const [error, fail] = useState("");
  useEffect(() => {
    let live = true,
      seq = 0;
    const load = async () => {
      const request = ++seq;
      try {
        const list = await invoke<Workspace[]>("workspace_list");
        if (live && seq === request) {
          set(list ?? []);
          fail("");
        }
      } catch (e) {
        if (live) fail(String(e));
      }
    };
    const off = listen("workspaces_changed", load);
    void off.then(load);
    return () => {
      live = false;
      void off.then((f) => f());
    };
  }, []);
  return { items, error };
}
export function targetName(target: Target) {
  if (target.kind === "codex") return "Codex";
  if (target.kind === "link") {
    try {
      return new URL(target.url).hostname.replace(/^www\./, "");
    } catch {
      return "HTTPS";
    }
  }
  return (
    target.path
      .split(/[\\/]/)
      .pop()
      ?.replace(/\.(exe|app)$/i, "") ?? target.path
  );
}
export function workspaceError(code: string, vi: boolean) {
  const messages: Record<string, [string, string]> = {
    key_required: [
      "Enable AI, save an API key and apply a model first.",
      "Hãy bật AI, lưu API key và áp dụng model trước.",
    ],
    invalid_target: [
      "Choose an installed app or folder, or enter an HTTPS link without credentials.",
      "Chọn ứng dụng hoặc thư mục có sẵn, hoặc nhập link HTTPS không chứa thông tin đăng nhập.",
    ],
    duplicate_target: [
      "That item is already included.",
      "Mục này đã có trong danh sách.",
    ],
    workspace_duplicate: [
      "Use a different name and phrase for each workspace.",
      "Mỗi workspace cần tên và câu gọi riêng.",
    ],
    workspace_changed: [
      "The workspace changed. Open it again.",
      "Workspace đã thay đổi. Hãy mở lại.",
    ],
    workspace_limit: [
      "You can save up to 16 workspaces.",
      "Bạn có thể lưu tối đa 16 workspace.",
    ],
    workspace_file: [
      "Cannot read or save workspaces. Check the app configuration folder.",
      "Không thể đọc hoặc lưu workspace. Kiểm tra thư mục cấu hình.",
    ],
    invalid_workspace: [
      "Add a name, a phrase and at least one item.",
      "Nhập tên, câu gọi và ít nhất một mục.",
    ],
  };
  return (
    messages[code]?.[vi ? 1 : 0] ??
    (vi
      ? "Không thể mở workspace. Hãy thử lại."
      : "Could not open workspace. Try again.")
  );
}
export function reportText(r: LaunchReport, vi: boolean) {
  const opened = r.opened.length
    ? (vi ? "Đã yêu cầu mở " : "Sent to open ") + r.opened.join(", ") + ". "
    : "";
  const failed = r.failed.length
    ? (vi ? "Không mở được " : "Could not open ") +
      r.failed.join(", ") +
      (vi
        ? ". Kiểm tra lại ứng dụng hoặc đường dẫn."
        : ". Check the app or path.")
    : "";
  return opened + failed;
}
