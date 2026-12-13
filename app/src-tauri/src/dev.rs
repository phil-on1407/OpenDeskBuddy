use crate::core::{
    behavior::{Brain, Reaction},
    state::Store,
};
use deskbuddy_events::{decode, transport, Event, RateLimit};
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc, Mutex,
};
use tauri::{Emitter, Manager, State, WebviewWindow};
#[derive(Default)]
pub struct Events(pub Mutex<Option<Event>>);
pub struct Listener(pub Arc<AtomicBool>);
pub fn start(app: &tauri::AppHandle) {
    app.manage(Events::default());
    let running = Arc::new(AtomicBool::new(true));
    app.manage(Listener(running.clone()));
    let app = app.clone();
    std::thread::spawn(move || {
        let mut rate = RateLimit::default();
        if let Err(e) = transport::serve(&running, |bytes| {
            if !rate.allow() {
                return false;
            }
            let Ok(event) = decode(bytes) else {
                return false;
            };
            let (enabled, suppressed) = {
                let state = app.state::<Mutex<Store>>();
                let store = state.lock().unwrap();
                let quiet = &store.settings.quiet_hours;
                let minute = transport::local_minute();
                let in_quiet = quiet.enabled
                    && if quiet.start_minute <= quiet.end_minute {
                        (quiet.start_minute..quiet.end_minute).contains(&minute)
                    } else {
                        minute >= quiet.start_minute || minute < quiet.end_minute
                    };
                (
                    store.settings.integrations.developer,
                    !store.visible || store.settings.focus.ends_at.is_some() || in_quiet,
                )
            };
            if !enabled {
                return false;
            }
            *app.state::<Events>().0.lock().unwrap() = Some(event.clone());
            if suppressed {
                return true;
            }
            let accepted = app.state::<Mutex<Brain>>().lock().unwrap().push(
                if event.success {
                    Reaction::Success
                } else {
                    Reaction::Error
                },
                "cli",
            );
            if accepted {
                let a = app.clone();
                let _ = app.run_on_main_thread(move || {
                    // The existing bubble placement logic keeps notifications within the work area.
                    if let Some(buddy) = a.get_webview_window("buddy") {
                        let _ =
                            crate::commands::show_bubble(buddy, a.clone(), event.summary.clone());
                    }
                    if let Some(bubble) = a.get_webview_window("bubble") {
                        let _ = bubble.emit("dev_event", &event);
                    }
                });
            }
            true
        }) {
            eprintln!("Developer event listener unavailable: {e}");
        }
    });
}
#[tauri::command]
pub fn get_dev_event(
    window: WebviewWindow,
    state: State<'_, Events>,
) -> Result<Option<Event>, String> {
    if !matches!(window.label(), "bubble" | "settings") {
        return Err("Unauthorized event viewer".into());
    }
    Ok(state.0.lock().map_err(|_| "Event lock")?.clone())
}
#[tauri::command]
pub fn show_dev_failures(window: WebviewWindow) -> Result<(), String> {
    if window.label() != "bubble" {
        return Err("Bubble only".into());
    }
    window
        .set_size(tauri::LogicalSize::new(420., 360.))
        .map_err(|e| e.to_string())?;
    use crate::platform::DesktopAdapter;
    if let (Some(area), Ok(position), Ok(size)) = (
        crate::platform::NativeDesktop::work_area(&window),
        window.outer_position(),
        window.outer_size(),
    ) {
        let x =
            (position.x as f64).clamp(area.x, area.x + (area.width - size.width as f64).max(0.));
        let y =
            (position.y as f64).clamp(area.y, area.y + (area.height - size.height as f64).max(0.));
        let _ = window.set_position(tauri::PhysicalPosition::new(x as i32, y as i32));
    }
    window.set_focusable(true).map_err(|e| e.to_string())?;
    window.set_focus().map_err(|e| e.to_string())
}
#[tauri::command]
pub fn close_dev_failures(window: WebviewWindow) -> Result<(), String> {
    if window.label() != "bubble" {
        return Err("Bubble only".into());
    }
    window.hide().map_err(|e| e.to_string())?;
    window.set_focusable(false).map_err(|e| e.to_string())?;
    window
        .set_size(tauri::LogicalSize::new(280., 100.))
        .map_err(|e| e.to_string())
}
pub fn stop(app: &tauri::AppHandle) {
    if let Some(listener) = app.try_state::<Listener>() {
        listener.0.store(false, Ordering::Relaxed);
    }
}
