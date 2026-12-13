mod chat;
mod dev;
mod packs;
mod platform;
#[cfg(debug_assertions)]
mod smoke;
mod workspaces;
use platform::DesktopAdapter;
mod commands;
mod core;
use std::sync::Mutex;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::TrayIconBuilder;
use tauri::{Emitter, Manager, WebviewUrl, WebviewWindowBuilder};
fn local_page(url: &tauri::Url) -> bool {
    match (url.scheme(), url.host_str()) {
        ("tauri", Some("localhost")) | ("http" | "https", Some("tauri.localhost")) => true,
        ("http", Some("127.0.0.1")) => cfg!(debug_assertions) && url.port() == Some(1420),
        _ => false,
    }
}
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            None,
        ))
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            let state = app.state::<Mutex<core::state::Store>>();
            let _ = commands::visibility(app, &state, true);
        }))
        .invoke_handler(tauri::generate_handler![
            workspaces::workspace_list,
            workspaces::workspace_save,
            workspaces::workspace_remove,
            workspaces::workspace_pick,
            workspaces::workspace_access,
            workspaces::workspace_launch,
            workspaces::open_workspaces,
            packs::pack_import,
            packs::pack_preview,
            packs::pack_install,
            packs::pack_discard,
            packs::pack_list,
            packs::pack_get,
            packs::pack_uninstall,
            commands::get_snapshot,
            chat::open_chat,
            chat::chat_models,
            chat::open_ai_settings,
            chat::send_chat,
            chat::cancel_chat,
            chat::chat_key,
            chat::chat_key_saved,
            chat::chat_summary,
            core::behavior::behavior,
            core::focus::focus_action,
            commands::update_settings,
            commands::set_visibility,
            commands::reset_position,
            commands::dispatch_action,
            commands::set_hit_regions,
            commands::begin_drag,
            commands::end_drag,
            commands::open_context_menu,
            commands::show_bubble,
            commands::hide_bubble,
            dev::get_dev_event,
            dev::show_dev_failures,
            dev::close_dev_failures
        ])
        .setup(|app| {
            app.manage(Mutex::new(core::behavior::Brain::default()));
            let config = app.path().app_config_dir()?.join("settings.json");
            #[cfg(debug_assertions)]
            let config = if std::env::var("DESKBUDDY_SMOKE").as_deref() == Ok("1") {
                std::env::temp_dir()
                    .join(format!("db-smoke-{}", std::process::id()))
                    .join("settings.json")
            } else {
                config
            };
            app.manage(Mutex::new(workspaces::Catalog::load(
                config.with_file_name("workspaces.json"),
            )));
            packs::setup(app.handle(), config.with_file_name("packs"))?;
            app.manage(Mutex::new(core::state::Store::load(config)));
            let extent = app
                .state::<Mutex<core::state::Store>>()
                .lock()
                .unwrap()
                .settings
                .size_dip
                * 1.2;
            let buddy =
                WebviewWindowBuilder::new(app, "buddy", WebviewUrl::App("index.html".into()))
                    .on_navigation(local_page)
                    .title("DeskBuddy")
                    .inner_size(extent, extent)
                    .transparent(true)
                    .decorations(false)
                    .shadow(false)
                    .always_on_top(true)
                    .skip_taskbar(true)
                    .focused(false)
                    .focusable(false)
                    .resizable(false)
                    .build()?;
            platform::NativeDesktop::configure(&buddy)?;
            buddy.set_always_on_top(
                app.state::<Mutex<core::state::Store>>()
                    .lock()
                    .unwrap()
                    .settings
                    .always_on_top,
            )?;
            core::state::startup_log(&app.path().app_log_dir()?);
            app.manage(Mutex::new(core::interaction::Interaction::default()));
            core::interaction::restore(app.handle());
            core::interaction::start(app.handle());
            WebviewWindowBuilder::new(app, "settings", WebviewUrl::App("index.html".into()))
                .on_navigation(local_page)
                .title("DeskBuddy Settings")
                .inner_size(900., 650.)
                .visible(false)
                .build()?;
            WebviewWindowBuilder::new(app, "bubble", WebviewUrl::App("index.html".into()))
                .on_navigation(local_page)
                .title("DeskBuddy bubble")
                .inner_size(280., 100.)
                .transparent(true)
                .decorations(false)
                .shadow(false)
                .always_on_top(true)
                .focused(false)
                .focusable(false)
                .skip_taskbar(true)
                .visible(false)
                .build()?;
            WebviewWindowBuilder::new(app, "focus", WebviewUrl::App("index.html".into()))
                .on_navigation(local_page)
                .title("Focus session")
                .inner_size(300., 396.)
                .transparent(true)
                .decorations(false)
                .shadow(false)
                .always_on_top(true)
                .focused(false)
                .focusable(false)
                .skip_taskbar(true)
                .visible(false)
                .resizable(false)
                .build()?;
            core::focus::start(app.handle());
            dev::start(app.handle());
            app.manage(chat::Active::default());
            WebviewWindowBuilder::new(app, "chat", WebviewUrl::App("index.html".into()))
                .on_navigation(local_page)
                .title("DeskBuddy Chat")
                .inner_size(380., 530.)
                .min_inner_size(320., 420.)
                .visible(false)
                .build()?;
            let items = [
                MenuItem::with_id(app, "toggle", "Show / Hide", true, None::<&str>)?,
                MenuItem::with_id(app, "settings", "Settings", true, None::<&str>)?,
                MenuItem::with_id(app, "reset", "Reset position", true, None::<&str>)?,
                MenuItem::with_id(app, "restore", "Restore interaction", true, None::<&str>)?,
                MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?,
            ];
            let menu = Menu::with_items(
                app,
                &[&items[0], &items[1], &items[2], &items[3], &items[4]],
            )?;
            let spaces = MenuItem::with_id(app, "workspaces", "Workspaces…", true, None::<&str>)?;
            let chat = MenuItem::with_id(app, "chat", "Chat with buddy…", true, None::<&str>)?;
            menu.prepend(&chat)?;
            menu.prepend(&spaces)?;
            let focus_menu = tauri::menu::Submenu::new(app, "Focus", true)?;
            for (id, title) in [
                ("focus-show", "Show timer"),
                ("focus-start", "Start focus"),
                ("focus-pause", "Pause"),
                ("focus-resume", "Resume"),
                ("focus-cancel", "Stop"),
                ("focus-finish", "Finish"),
                ("focus-break", "Take a break"),
                ("focus-done", "Done"),
            ] {
                focus_menu.append(&MenuItem::with_id(app, id, title, true, None::<&str>)?)?;
            }
            menu.append(&focus_menu)?;
            TrayIconBuilder::new()
                .icon(tauri::image::Image::from_bytes(include_bytes!(
                    "../icons/tray.png"
                ))?)
                .menu(&menu)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "quit" => app.exit(0),
                    "settings" => {
                        if let Some(w) = app.get_webview_window("settings") {
                            let _ = w.show();
                            let _ = w.set_focus();
                        }
                    }
                    "reset" => core::interaction::reset(app),
                    "restore" => {
                        let state = app.state::<Mutex<core::state::Store>>();
                        let result = {
                            let mut store = state.lock().unwrap();
                            let rev = store.settings.revision;
                            store.update(
                                "settings",
                                rev,
                                core::state::SettingsPatch {
                                    interaction_mode: Some(
                                        core::state::InteractionMode::Interactive,
                                    ),
                                    ..Default::default()
                                },
                            )
                        };
                        if let Ok(snapshot) = result {
                            let _ = app.emit("state_changed", snapshot);
                        }
                        let _ = commands::visibility(app, &state, true);
                    }
                    "toggle" => {
                        let state = app.state::<Mutex<core::state::Store>>();
                        let visible = !state.lock().unwrap().visible;
                        let _ = commands::visibility(app, &state, visible);
                    }
                    _ => {}
                })
                .build(app)?;
            #[cfg(debug_assertions)]
            smoke::start(app.handle());
            Ok(())
        })
        .on_menu_event(|app, event| match event.id.as_ref() {
            "workspaces" => {
                let _ = workspaces::show(app);
            }
            "chat" => {
                if let Some(w) = app.get_webview_window("chat") {
                    let _ = w.show();
                    let _ = w.set_focus();
                }
            }
            id if core::focus::handle_menu(app, id) => {}
            "settings" => {
                if let Some(w) = app.get_webview_window("settings") {
                    let _ = w.show();
                    let _ = w.set_focus();
                }
            }
            "reset" => core::interaction::reset(app),
            _ => {}
        })
        .on_window_event(|window, event| {
            if window.label() == "chat" {
                if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    window.state::<chat::Active>().stop();
                    let _ = window.hide();
                }
            }
            if window.label() == "focus" {
                if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
            if window.label() == "settings" {
                if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    let _ = window.emit("settings_closed", ());
                    let _ = window.emit("buddy_preview", ());
                    let _ = window.hide();
                }
            }
        })
        .build(tauri::generate_context!())
        .expect("DeskBuddy runtime error")
        .run(|app, event| {
            if let tauri::RunEvent::Exit = event {
                dev::stop(app);
                if let Some(timer) = app.try_state::<core::focus::FocusWorker>() {
                    timer.0.store(false, std::sync::atomic::Ordering::Relaxed);
                }
                if let Some(p) = app.try_state::<core::interaction::Poller>() {
                    p.0.store(false, std::sync::atomic::Ordering::Relaxed);
                }
            }
        });
}
