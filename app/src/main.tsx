import Chat from "./overlay/Chat";
import React from "react";
import ReactDOM from "react-dom/client";
import { getCurrentWindow } from "@tauri-apps/api/window";
import Settings from "./settings/Settings";
const Overlay = React.lazy(() => import("./overlay/Overlay"));
import Bubble from "./overlay/Bubble";
import Focus from "./overlay/Focus";
import "./style.css";
const label =
  "__TAURI_INTERNALS__" in window ? getCurrentWindow().label : "settings";
ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    {label === "chat" ? (
      <Chat />
    ) : label === "buddy" ? (
      <React.Suspense fallback={null}>
        <Overlay />
      </React.Suspense>
    ) : label === "focus" ? (
      <Focus />
    ) : label === "settings" ? (
      <Settings />
    ) : (
      <Bubble />
    )}
  </React.StrictMode>,
);
