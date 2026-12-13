use crate::core::state::{authorize, SettingsPatch, Snapshot, Store};
use std::sync::Mutex;
use tauri::{Emitter, Manager, State, WebviewWindow};
#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Action {
    OpenSettings,
    ToggleVisibility,
    ResetPosition,
    Quit,
}
#[tauri::command]
pub fn get_snapshot(
    window: WebviewWindow,
    state: State<'_, Mutex<Store>>,
) -> Result<Snapshot, String> {
    authorize(window.label())?;
    Ok(state.lock().map_err(|_| "State lock")?.snapshot())
}
#[tauri::command]
pub fn update_settings(
    window: WebviewWindow,
    app: tauri::AppHandle,
    state: State<'_, Mutex<Store>>,
    expected_revision: u64,
    patch: SettingsPatch,
) -> Result<Snapshot, String> {
    use tauri_plugin_autostart::ManagerExt;
    let (snapshot, changed_model) = {
        let mut store = state.lock().map_err(|_| "State lock")?;
        if let Some(next) = &patch.integrations {
            if next.ai
                && (next.llm != store.settings.integrations.llm || !store.settings.integrations.ai)
            {
                crate::chat::check_pair(&next.llm)?;
            }
        }
        let previous = store.settings.autostart;
        let change = patch.autostart.is_some_and(|v| v != previous);
        let set_startup = |value| {
            if value {
                app.autolaunch().enable()
            } else {
                app.autolaunch().disable()
            }
        };
        if change {
            if window.label() != "settings" || expected_revision != store.settings.revision {
                return Err("Unauthorized or stale change".into());
            }
            set_startup(!previous).map_err(|e| e.to_string())?;
        }
        let previous_model = store.settings.integrations.llm.clone();
        let result = store.update(window.label(), expected_revision, patch);
        if result.is_err() && change {
            let _ = set_startup(previous);
        }
        (result?, previous_model != store.settings.integrations.llm)
    };
    if !snapshot.settings.integrations.ai || changed_model {
        if let Some(chat) = app.try_state::<crate::chat::Active>() {
            chat.stop();
        }
    }
    if let Some(w) = app.get_webview_window("buddy") {
        let _ = w.set_always_on_top(snapshot.settings.always_on_top);
        let size = snapshot.settings.size_dip * 1.2;
        let _ = w.set_size(tauri::LogicalSize::new(size, size));
    }
    app.emit("state_changed", &snapshot)
        .map_err(|e| e.to_string())?;
    Ok(snapshot)
}
#[tauri::command]
pub fn set_visibility(
    window: WebviewWindow,
    app: tauri::AppHandle,
    state: State<'_, Mutex<Store>>,
    visible: bool,
) -> Result<(), String> {
    authorize(window.label())?;
    visibility(&app, &state, visible)
}
pub fn visibility(
    app: &tauri::AppHandle,
    state: &Mutex<Store>,
    visible: bool,
) -> Result<(), String> {
    if let Some(w) = app.get_webview_window("buddy") {
        if visible {
            w.show()
        } else {
            if let Some(bubble) = app.get_webview_window("bubble") {
                let _ = bubble.hide();
            }
            if let Some(focus) = app.get_webview_window("focus") {
                let _ = focus.hide();
            }
            w.hide()
        }
        .map_err(|e| e.to_string())?;
    }
    let snapshot = {
        let mut s = state.lock().map_err(|_| "State lock")?;
        s.visible = visible;
        s.snapshot()
    };
    app.emit("state_changed", snapshot)
        .map_err(|e| e.to_string())
}
#[tauri::command]
pub fn reset_position(window: WebviewWindow, app: tauri::AppHandle) -> Result<(), String> {
    authorize(window.label())?;
    let a = app.clone();
    app.run_on_main_thread(move || crate::core::interaction::reset(&a))
        .map_err(|e| e.to_string())
}
#[tauri::command]
pub fn dispatch_action(
    window: WebviewWindow,
    app: tauri::AppHandle,
    state: State<'_, Mutex<Store>>,
    action: Action,
) -> Result<(), String> {
    authorize(window.label())?;
    match action {
        Action::Quit => app.exit(0),
        Action::OpenSettings => {
            if let Some(w) = app.get_webview_window("settings") {
                w.show().map_err(|e| e.to_string())?;
                w.set_focus().map_err(|e| e.to_string())?;
            }
        }
        Action::ResetPosition => return reset_position(window, app),
        Action::ToggleVisibility => {
            let visible = !state.lock().map_err(|_| "State lock")?.visible;
            return visibility(&app, &state, visible);
        }
    }
    Ok(())
}
#[tauri::command]
pub fn set_hit_regions(
    window: WebviewWindow,
    state: State<'_, Mutex<crate::core::interaction::Interaction>>,
    hulls: Vec<Vec<crate::core::interaction::Point>>,
    foot_anchor: crate::core::interaction::Point,
) -> Result<(), String> {
    if window.label() != "buddy" {
        return Err("Buddy only".into());
    }
    if hulls.len() > 24
        || hulls.iter().any(|h| {
            h.len() < 3
                || h.len() > 64
                || h.iter().any(|p| {
                    !p.x.is_finite() || !p.y.is_finite() || p.x.abs() > 2048. || p.y.abs() > 2048.
                })
        })
        || !foot_anchor.x.is_finite()
        || !foot_anchor.y.is_finite()
        || foot_anchor.x.abs() > 2048.
        || foot_anchor.y.abs() > 2048.
    {
        return Err("Invalid hit regions".into());
    }
    let mut i = state.lock().map_err(|_| "Interaction lock")?;
    i.hulls = hulls;
    i.foot = foot_anchor;
    Ok(())
}
#[tauri::command]
pub fn begin_drag(
    window: WebviewWindow,
    state: State<'_, Mutex<crate::core::interaction::Interaction>>,
    offset: crate::core::interaction::Point,
) -> Result<(), String> {
    if window.label() != "buddy"
        || !offset.x.is_finite()
        || !offset.y.is_finite()
        || offset.x.abs() > 1024.
        || offset.y.abs() > 1024.
    {
        return Err("Invalid drag".into());
    }
    // Never hold the poller mutex while a window operation can wait on its UI thread.
    window
        .set_ignore_cursor_events(false)
        .map_err(|e| e.to_string())?;
    let mut i = state.lock().map_err(|_| "Interaction lock")?;
    i.drag_offset = Some(offset); // Client DIP; rescale each tick when crossing displays.
    i.target = None;
    i.walking = false;
    if i.ignore {
        i.flag_changes += 1;
    }
    i.ignore = false;
    Ok(())
}
#[tauri::command]
pub fn end_drag(
    window: WebviewWindow,
    app: tauri::AppHandle,
    state: State<'_, Mutex<crate::core::interaction::Interaction>>,
) -> Result<(), String> {
    if window.label() != "buddy" {
        return Err("Buddy only".into());
    }
    state.lock().map_err(|_| "Interaction lock")?.drag_offset = None;
    let a = app.clone();
    app.run_on_main_thread(move || crate::core::interaction::persist_position(&a, &window))
        .map_err(|e| e.to_string())
}
#[tauri::command]
pub fn open_context_menu(window: WebviewWindow) -> Result<(), String> {
    authorize(window.label())?;
    use tauri::menu::{Menu, MenuItem};
    let app = window.app_handle();
    let settings = MenuItem::with_id(app, "settings", "Settings", true, None::<&str>)
        .map_err(|e| e.to_string())?;
    let reset = MenuItem::with_id(app, "reset", "Reset position", true, None::<&str>)
        .map_err(|e| e.to_string())?;
    let workspaces = MenuItem::with_id(app, "workspaces", "Workspaces…", true, None::<&str>)
        .map_err(|e| e.to_string())?;
    let menu =
        Menu::with_items(app, &[&workspaces, &settings, &reset]).map_err(|e| e.to_string())?;
    window.popup_menu(&menu).map_err(|e| e.to_string())
}
#[tauri::command]
pub fn show_bubble(
    window: WebviewWindow,
    app: tauri::AppHandle,
    text: String,
) -> Result<(), String> {
    if window.label() != "buddy" || text.len() > 512 {
        return Err("Invalid bubble".into());
    }
    let a = app.clone();
    app.run_on_main_thread(move || {
        use crate::platform::DesktopAdapter;
        let Some(bubble) = a.get_webview_window("bubble") else {
            return;
        };
        let Some(area) = crate::platform::NativeDesktop::work_area(&window) else {
            return;
        };
        let (Ok(p), Ok(s)) = (window.outer_position(), window.outer_size()) else {
            return;
        };
        let scale = window.scale_factor().unwrap_or(1.);
        let width = 280. * scale;
        let right = p.x as f64 + s.width as f64;
        let x = if right + width <= area.x + area.width {
            right
        } else {
            p.x as f64 - width
        };
        let y = (p.y as f64).clamp(area.y, area.y + (area.height - 100. * scale).max(0.));
        let _ = bubble.set_position(tauri::PhysicalPosition::new(x.max(area.x) as i32, y as i32));
        let _ = bubble.emit("bubble_text", &text);
        let _ = bubble.show();
    })
    .map_err(|e| e.to_string())
}
#[tauri::command]
pub fn hide_bubble(window: WebviewWindow) -> Result<(), String> {
    if window.label() != "bubble" {
        return Err("Bubble only".into());
    }
    window.hide().map_err(|e| e.to_string())
}
