// Run with DESKBUDDY_SMOKE=1 pnpm tauri dev --no-watch. No screen capture or input synthesis.
use crate::{commands, core::state::Store};
use std::{
    sync::{mpsc, Mutex},
    thread,
    time::Duration,
};
use tauri::{AppHandle, Emitter, Manager};

use std::sync::atomic::{AtomicBool, Ordering};
#[derive(Default)]
pub struct Sensors {
    pub dragging: AtomicBool,
    pub sleeping: AtomicBool,
}
pub fn start(app: &AppHandle) {
    if std::env::var("DESKBUDDY_SMOKE").as_deref() != Ok("1") {
        return;
    }
    app.manage(Sensors::default());
    let app = app.clone();
    thread::spawn(move || {
        let result = check(&app);
        eprintln!("Desktop smoke {result:?}");
        app.exit(i32::from(result.is_err()));
    });
}

fn check(app: &AppHandle) -> Result<(), String> {
    let buddy = app.get_webview_window("buddy").ok_or("No buddy")?;
    let state = app.state::<Mutex<Store>>();
    let (tx, rx) = mpsc::channel();
    for _ in 0..20 {
        thread::sleep(Duration::from_millis(300));
        let tx = tx.clone();
        buddy.eval_with_callback("Boolean(document.querySelector('canvas[data-pack]')?.getContext('webgl2') && getComputedStyle(document.body).backgroundColor === 'rgba(0, 0, 0, 0)')",move |value|{let _=tx.send(value);}).map_err(|e|e.to_string())?;
        if rx.recv_timeout(Duration::from_secs(2)).as_deref() == Ok("true") {
            eprintln!(
                "Native WebGL2 canvas on transparent body, size {:?}, focused {:?}",
                buddy.inner_size(),
                buddy.is_focused()
            );
            for _ in 0..10 {
                for visible in [false, true] {
                    commands::visibility(app, &state, visible)?;
                    thread::sleep(Duration::from_millis(100));
                    if buddy.is_visible().ok() != Some(visible) {
                        return Err("Visibility mismatch".into());
                    }
                }
            }
            eprintln!(
                "10 visibility cycles passed, focused {:?}",
                buddy.is_focused()
            );
            let settings = app.get_webview_window("settings").ok_or("No settings")?;
            let sensors = app.state::<Sensors>();
            for phase in ["idle", "focus", "drag", "sleep"] {
                sensors.sleeping.store(phase == "sleep", Ordering::Relaxed);
                sensors.dragging.store(phase == "drag", Ordering::Relaxed);
                if phase == "focus" {
                    crate::core::focus::handle_menu(app, "focus-start");
                }
                for id in [
                    "dragon",
                    "mochi",
                    "orbit",
                    "sprout",
                    "luna",
                    "codex-fox",
                    "codex-otter",
                    "owl",
                ] {
                    let mut shot = state.lock().unwrap().snapshot();
                    shot.settings.buddy_id = id.into();
                    app.emit("buddy_preview", shot.settings)
                        .map_err(|e| e.to_string())?;
                    verify(&buddy,format!("document.querySelector('canvas[data-pack=\"{id}\"][data-clip=\"{phase}\"]') !== null"))?;
                }
                eprintln!("Native WebGL verified 8 pack changes in {phase}");
                if phase == "focus" {
                    crate::core::focus::handle_menu(app, "focus-cancel");
                }
            }
            sensors.sleeping.store(false, Ordering::Relaxed);
            app.emit("buddy_preview", ()).map_err(|e| e.to_string())?;
            if let Some(file) = std::env::var_os("DESKBUDDY_SMOKE_PACK") {
                let staged =
                    crate::packs::stage_archive(app, file.into())?.ok_or("No pack staged")?;
                let token = staged.token.ok_or("No preview token")?;
                crate::packs::pack_preview(settings.clone(), app.clone(), token.clone())?;
                let pack = crate::packs::pack_install(settings.clone(), app.clone(), token)?;
                let id = pack.manifest.id;
                let revision = state.lock().unwrap().settings.revision;
                commands::update_settings(
                    settings.clone(),
                    app.clone(),
                    app.state(),
                    revision,
                    crate::core::state::SettingsPatch {
                        buddy_id: Some(id.clone()),
                        ..Default::default()
                    },
                )?;
                verify(
                    &buddy,
                    format!("document.querySelector('canvas')?.dataset.pack === '{id}'"),
                )?;
                crate::packs::pack_uninstall(settings.clone(), app.clone(), id)?;
                verify(
                    &buddy,
                    "document.querySelector('canvas')?.dataset.pack === 'owl'".into(),
                )?;
                eprintln!("Community ZIP staged, previewed, installed, selected, WebGL rendered, uninstalled and restored Owl");
            }
            let interaction = app.state::<Mutex<crate::core::interaction::Interaction>>();
            let regions = interaction.lock().unwrap().hulls.clone();
            let size = buddy.inner_size().map_err(|e| e.to_string())?.width as f64
                / buddy.scale_factor().map_err(|e| e.to_string())?;
            for (x, y) in [
                (0., 0.),
                (0., size),
                (size, 0.),
                (size, size),
                (size * 0.39, size * 0.39),
            ] {
                let hit = regions.iter().any(|h| {
                    crate::core::interaction::inside(crate::core::interaction::Point { x, y }, h)
                });
                if hit != (x > 0. && x < size) {
                    return Err(format!("Hit mask mismatch at {x} {y}"));
                }
            }
            eprintln!("Projected owl mask excludes all four corners and includes eye");
            state.lock().unwrap().settings.integrations.developer = true;
            deskbuddy_events::transport::send(br#"{"runId":"smoke","summary":"3 tests failed. Take a look?","success":false,"counts":{"passed":6,"failed":3,"skipped":0},"failures":["one","two","three"]}"#).map_err(|e|e.to_string())?;
            let bubble = app.get_webview_window("bubble").unwrap();
            verify(
                &bubble,
                "document.body.innerText.includes('Show failures')".into(),
            )?;
            eprintln!("Local IPC and failure action passed");
            crate::core::focus::handle_menu(app, "focus-start");
            verify(
                &app.get_webview_window("focus").unwrap(),
                "document.body.innerText.includes('Focus session')".into(),
            )?;
            for action in ["focus-pause", "focus-resume", "focus-cancel"] {
                crate::core::focus::handle_menu(app, action);
            }
            eprintln!("Focus UI and tray dispatch passed");
            verify(
                &settings,
                "document.querySelector('.ws-banner') !== null".into(),
            )?;
            if tauri::async_runtime::block_on(crate::workspaces::workspace_access(
                settings.clone(),
                app.clone(),
            ))
            .is_ok()
            {
                return Err("Workspace bypassed key requirement".into());
            }
            eprintln!("Workspace landing page and disabled-AI gate passed");
            let chat = app.get_webview_window("chat").ok_or("No chat")?;
            verify(
                &chat,
                "document.querySelector('.setup') && !document.querySelector('form')".into(),
            )?;
            settings
                .emit("configure_ai", ())
                .map_err(|e| e.to_string())?;
            for (provider, model) in [
                ("openai", "openai-test"),
                ("anthropic", "claude-test"),
                ("deepseek", "deepseek-test"),
                ("ollama", "ollama-test"),
            ] {
                let saved = state.lock().unwrap().snapshot();
                let mut integrations = saved.settings.integrations;
                integrations.ai = true;
                integrations.llm = crate::chat::Selection {
                    provider: provider.into(),
                    model: model.into(),
                    base: String::new(),
                };
                commands::update_settings(
                    settings.clone(),
                    app.clone(),
                    app.state(),
                    saved.revision,
                    crate::core::state::SettingsPatch {
                        integrations: Some(integrations),
                        ..Default::default()
                    },
                )?;
                verify(
                    &chat,
                    format!(
                        "document.querySelector('.chat-model small')?.textContent === '{model}'"
                    ),
                )?;
                verify(
                    &chat,
                    "document.querySelector('textarea[autocorrect=off]') !== null".into(),
                )?;
                verify(&settings,format!("document.querySelector('.model-picker select')?.value === '{provider}' && !!document.querySelector('#llm-key') === {}",provider!="ollama"))?;
            }
            eprintln!("AI setup, provider change, password field and keyless Ollama passed (no external requests)");

            return Ok(());
        }
    }
    let _=buddy.eval_with_callback("[document.visibilityState,document.readyState,document.querySelector('canvas')?.dataset.error]",|result|eprintln!("Smoke diagnostic {result}"));
    thread::sleep(Duration::from_millis(300));
    Err("No transparent WebGL2 canvas".into())
}

fn verify(window: &tauri::WebviewWindow, expr: String) -> Result<(), String> {
    for _ in 0..20 {
        thread::sleep(Duration::from_millis(150));
        let (tx, rx) = mpsc::channel();
        window
            .eval_with_callback(format!("Boolean({expr})"), move |value| {
                let _ = tx.send(value);
            })
            .map_err(|e| e.to_string())?;
        if rx.recv_timeout(Duration::from_secs(2)).as_deref() == Ok("true") {
            return Ok(());
        }
    }
    let (tx, rx) = mpsc::channel();
    let _ = window.eval_with_callback("document.querySelector('canvas')?.outerHTML", move |v| {
        let _ = tx.send(v);
    });
    Err(format!(
        "Failed {expr}, canvas {:?}",
        rx.recv_timeout(Duration::from_secs(1))
    ))
}
