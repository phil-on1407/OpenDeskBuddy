use super::state::{
    Focus, FocusNotification, FocusPhase, FocusStatus, SettingsPatch, Snapshot, Store,
};
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc, Mutex,
};
use tauri::{Emitter, Manager, State, WebviewWindow};

#[derive(Clone, Copy, Debug, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum FocusAction {
    Start,
    Pause,
    Resume,
    Cancel,
    Finish,
    Break,
    Done,
    Configure,
    Show,
    Hide,
}
pub struct FocusWorker(pub Arc<AtomicBool>);
#[derive(Default)]
struct ClockSample {
    wall: u64,
    continuous: u64,
}
fn wall_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}
#[cfg(target_os = "macos")]
fn continuous_ms() -> u64 {
    #[repr(C)]
    struct Timebase {
        numer: u32,
        denom: u32,
    }
    extern "C" {
        fn mach_continuous_time() -> u64;
        fn mach_timebase_info(info: *mut Timebase) -> i32;
    }
    // SDK mach_time.h: continuous time includes time spent asleep. Both calls
    // are thread-safe and the output pointer is valid for this synchronous call.
    unsafe {
        let mut info = Timebase { numer: 0, denom: 0 };
        if mach_timebase_info(&mut info) != 0 || info.denom == 0 {
            return wall_ms();
        }
        ((mach_continuous_time() as u128 * info.numer as u128) / (info.denom as u128 * 1_000_000))
            as u64
    }
}
#[cfg(target_os = "windows")]
fn continuous_ms() -> u64 {
    #[link(name = "kernel32")]
    extern "system" {
        fn GetTickCount64() -> u64;
    }
    // GetTickCount64 is monotonic since boot and includes sleep/hibernation.
    unsafe { GetTickCount64() }
}
#[cfg(not(any(target_os = "macos", target_os = "windows")))]
fn continuous_ms() -> u64 {
    use std::sync::OnceLock;
    static EPOCH: OnceLock<std::time::Instant> = OnceLock::new();
    EPOCH
        .get_or_init(std::time::Instant::now)
        .elapsed()
        .as_millis() as u64
}

pub fn remaining(focus: &Focus, now: u64) -> u64 {
    if focus.status == FocusStatus::Running {
        focus.ends_at.unwrap_or(now).saturating_sub(now)
    } else {
        focus.remaining_ms
    }
}
fn finish(focus: &mut Focus) {
    focus.status = FocusStatus::Finished;
    focus.ends_at = None;
    focus.remaining_ms = 0;
    focus.notification_state = FocusNotification::Pending;
}
fn advance(focus: &mut Focus, previous: &ClockSample, wall: u64, continuous: u64) -> bool {
    let before = focus.clone();
    // Upgrade pre-timer V1 settings with an existing deadline without losing it.
    if let (FocusStatus::Idle, Some(end)) = (focus.status, focus.ends_at) {
        focus.status = FocusStatus::Running;
        focus.session_duration_ms = focus.duration_minutes as u64 * 60_000;
        focus.session_id = Some(format!("restored-{end}"));
    }
    if focus.status == FocusStatus::Running {
        if previous.wall != 0 {
            let wall_delta = wall as i128 - previous.wall as i128;
            let elapsed = continuous.saturating_sub(previous.continuous) as i128;
            let skew = wall_delta - elapsed;
            if skew.abs() > 5_000 {
                if let Some(end) = focus.ends_at {
                    focus.ends_at =
                        Some((end as i128 + skew).clamp(946684800000, 4102444800000) as u64);
                    focus.clock_adjusted = true;
                }
            }
        }
        if focus.ends_at.is_none_or(|end| end <= wall) {
            finish(focus);
        }
    }
    *focus != before
}
fn transition(
    focus: &mut Focus,
    action: FocusAction,
    now: u64,
    revision: u64,
    duration: Option<u16>,
    break_minutes: Option<u16>,
) -> Result<(), String> {
    match action {
        FocusAction::Configure => {
            if matches!(focus.status, FocusStatus::Running | FocusStatus::Paused) {
                return Err("Stop the current session before changing duration".into());
            }
            if let Some(value) = duration {
                focus.duration_minutes = value;
            }
            if let Some(value) = break_minutes {
                focus.break_minutes = value;
            }
        }
        FocusAction::Start | FocusAction::Break => {
            if matches!(focus.status, FocusStatus::Running | FocusStatus::Paused) {
                return Ok(());
            }
            if matches!(action, FocusAction::Break) && focus.status != FocusStatus::Finished {
                return Err("Finish a session before taking a break".into());
            }
            focus.phase = if matches!(action, FocusAction::Break) {
                FocusPhase::Break
            } else {
                FocusPhase::Work
            };
            let minutes = if focus.phase == FocusPhase::Break {
                focus.break_minutes
            } else {
                focus.duration_minutes
            };
            focus.session_duration_ms = minutes as u64 * 60_000;
            focus.remaining_ms = focus.session_duration_ms;
            focus.ends_at = Some(now + focus.session_duration_ms);
            focus.session_id = Some(format!("{now}-{revision}"));
            focus.status = FocusStatus::Running;
            focus.notification_state = FocusNotification::None;
            focus.clock_adjusted = false;
        }
        FocusAction::Pause => {
            if focus.status == FocusStatus::Running {
                focus.remaining_ms = remaining(focus, now);
                focus.ends_at = None;
                if focus.remaining_ms == 0 {
                    finish(focus);
                } else {
                    focus.status = FocusStatus::Paused;
                }
            }
        }
        FocusAction::Resume => {
            if focus.status == FocusStatus::Paused {
                focus.ends_at = Some(now + focus.remaining_ms);
                focus.status = FocusStatus::Running;
            }
        }
        FocusAction::Cancel | FocusAction::Done => {
            focus.status = FocusStatus::Idle;
            focus.ends_at = None;
            focus.remaining_ms = 0;
            focus.session_id = None;
            focus.notification_state = FocusNotification::Suppressed;
            focus.clock_adjusted = false;
        }
        FocusAction::Finish => {
            if matches!(focus.status, FocusStatus::Running | FocusStatus::Paused) {
                finish(focus);
            }
        }
        FocusAction::Show | FocusAction::Hide => {}
    }
    focus.validate()
}
fn commit(store: &mut Store, focus: Focus) -> Result<Snapshot, String> {
    let revision = store.settings.revision;
    store.update(
        "settings",
        revision,
        SettingsPatch {
            focus: Some(focus),
            ..Default::default()
        },
    )
}
fn execute(
    app: &tauri::AppHandle,
    action: FocusAction,
    duration: Option<u16>,
    break_minutes: Option<u16>,
) -> Result<Snapshot, String> {
    let state = app.state::<Mutex<Store>>();
    let result = {
        let mut store = state.lock().map_err(|_| "Focus state lock")?;
        let mut focus = store.settings.focus.clone();
        transition(
            &mut focus,
            action,
            wall_ms(),
            store.settings.revision,
            duration,
            break_minutes,
        )?;
        if focus == store.settings.focus {
            store.snapshot()
        } else {
            commit(&mut store, focus)?
        }
    };
    app.emit("state_changed", &result)
        .map_err(|e| e.to_string())?;
    if matches!(
        action,
        FocusAction::Show | FocusAction::Start | FocusAction::Break
    ) {
        show(app);
    }
    if matches!(action, FocusAction::Hide | FocusAction::Done) {
        if let Some(w) = app.get_webview_window("focus") {
            let _ = w.hide();
        }
    }
    Ok(result)
}
#[tauri::command]
pub fn focus_action(
    window: WebviewWindow,
    app: tauri::AppHandle,
    _state: State<'_, Mutex<Store>>,
    action: FocusAction,
    duration_minutes: Option<u16>,
    break_minutes: Option<u16>,
) -> Result<Snapshot, String> {
    if !["buddy", "settings", "focus"].contains(&window.label()) {
        return Err("Unauthorized focus action".into());
    }
    execute(&app, action, duration_minutes, break_minutes)
}
pub fn show(app: &tauri::AppHandle) {
    let a = app.clone();
    let _ = app.run_on_main_thread(move || {
        use crate::platform::DesktopAdapter;
        let (Some(buddy), Some(popover)) =
            (a.get_webview_window("buddy"), a.get_webview_window("focus"))
        else {
            return;
        };
        let Some(area) = crate::platform::NativeDesktop::work_area(&buddy) else {
            return;
        };
        let (Ok(position), Ok(size)) = (buddy.outer_position(), buddy.outer_size()) else {
            return;
        };
        let scale = buddy.scale_factor().unwrap_or(1.);
        let width = 300. * scale;
        let height = 396. * scale;
        let x = (position.x as f64 + size.width as f64 / 2. - width / 2.)
            .clamp(area.x, area.x + (area.width - width).max(0.));
        let above = position.y as f64 - height;
        let flipped = above < area.y;
        let y = if flipped {
            (position.y as f64 + size.height as f64).min(area.y + (area.height - height).max(0.))
        } else {
            above
        };
        let arrow = ((position.x as f64 + size.width as f64 / 2. - x) / scale).clamp(22., 278.);
        let _ = popover.set_position(tauri::PhysicalPosition::new(x as i32, y as i32));
        let _ = popover.emit(
            "focus_anchor",
            serde_json::json!({"flipped":flipped,"arrow":arrow}),
        );
        let _ = popover.show();
    });
}
pub fn handle_menu(app: &tauri::AppHandle, id: &str) -> bool {
    let action = match id {
        "focus-show" => FocusAction::Show,
        "focus-start" => FocusAction::Start,
        "focus-pause" => FocusAction::Pause,
        "focus-resume" => FocusAction::Resume,
        "focus-cancel" => FocusAction::Cancel,
        "focus-finish" => FocusAction::Finish,
        "focus-break" => FocusAction::Break,
        "focus-done" => FocusAction::Done,
        _ => return false,
    };
    if let Err(error) = execute(app, action, None, None) {
        let _ = app.emit("focus_error", error);
    }
    true
}
fn claim_notification(focus: &mut Focus, enabled: bool, quiet: bool) -> bool {
    if focus.status != FocusStatus::Finished
        || focus.notification_state != FocusNotification::Pending
    {
        return false;
    }
    let send = enabled && !quiet;
    focus.notification_state = if send {
        FocusNotification::Attempted
    } else {
        FocusNotification::Suppressed
    };
    send
}
fn notify_completion(app: &tauri::AppHandle, phase: FocusPhase, vi: bool) {
    use tauri_plugin_notification::NotificationExt;
    // Never request OS permissions, including during tests and smoke runs.
    if cfg!(test) || std::env::var_os("DESKBUDDY_SMOKE").is_some() {
        return;
    }
    if app.notification().permission_state().ok() != Some(tauri::plugin::PermissionState::Granted) {
        return;
    }
    let body = match (phase, vi) {
        (FocusPhase::Work, false) => "Focus session complete. Time for a break.",
        (FocusPhase::Work, true) => "Đã hoàn tất phiên tập trung. Nghỉ một chút nhé.",
        (FocusPhase::Break, false) => "Break complete. Ready when you are.",
        (FocusPhase::Break, true) => "Đã hết giờ nghỉ. Sẵn sàng khi bạn muốn.",
    };
    let _ = app
        .notification()
        .builder()
        .title("DeskBuddy")
        .body(body)
        .show();
}
pub fn start(app: &tauri::AppHandle) {
    let alive = Arc::new(AtomicBool::new(true));
    app.manage(FocusWorker(alive.clone()));
    let app = app.clone();
    std::thread::spawn(move || {
        let mut previous = ClockSample::default();
        let mut observed_deadline = None;
        while alive.load(Ordering::Relaxed) {
            let wall = wall_ms();
            let continuous = continuous_ms();
            let mut notification = None;
            let changed = {
                let state = app.state::<Mutex<Store>>();
                let mut store = state.lock().unwrap();
                let mut focus = store.settings.focus.clone();
                // An explicit start/resume has a fresh wall deadline. Do not
                // apply a clock correction measured before that user action.
                if focus.ends_at != observed_deadline {
                    previous = ClockSample::default();
                }
                let mut changed = advance(&mut focus, &previous, wall, continuous);
                let quiet = &store.settings.quiet_hours;
                let minute = deskbuddy_events::transport::local_minute();
                let in_quiet = quiet.enabled
                    && if quiet.start_minute <= quiet.end_minute {
                        (quiet.start_minute..quiet.end_minute).contains(&minute)
                    } else {
                        minute >= quiet.start_minute || minute < quiet.end_minute
                    };
                let pending = focus.notification_state == FocusNotification::Pending;
                let send = claim_notification(
                    &mut focus,
                    store.settings.integrations.focus_notifications,
                    in_quiet || store.settings.motion == super::state::Motion::Silent,
                );
                changed |= pending;
                if send {
                    notification = Some((
                        focus.phase,
                        store.settings.language == super::state::Language::Vi,
                    ));
                }
                observed_deadline = focus.ends_at;
                if changed {
                    match commit(&mut store, focus) {
                        Ok(snapshot) => Some(snapshot),
                        Err(_) => {
                            notification = None;
                            None
                        }
                    }
                } else {
                    None
                }
            };
            previous = ClockSample { wall, continuous };
            if let Some(snapshot) = changed {
                let _ = app.emit("state_changed", &snapshot);
            }
            if let Some((phase, vi)) = notification {
                notify_completion(&app, phase, vi);
            }
            std::thread::sleep(std::time::Duration::from_millis(500));
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    const NOW: u64 = 1_800_000_000_000;
    fn running() -> Focus {
        let mut f = Focus::default();
        transition(&mut f, FocusAction::Start, NOW, 0, None, None).unwrap();
        f
    }
    #[test]
    fn notifications_require_opt_in_and_claim_once() {
        for (enabled, quiet, expected) in [
            (false, false, false),
            (true, true, false),
            (true, false, true),
        ] {
            let mut f = running();
            finish(&mut f);
            assert_eq!(claim_notification(&mut f, enabled, quiet), expected);
            assert!(!claim_notification(&mut f, true, false));
            let restored: Focus = serde_json::from_slice(&serde_json::to_vec(&f).unwrap()).unwrap();
            assert_ne!(restored.notification_state, FocusNotification::Pending);
        }
    }
    #[test]
    fn countdown_24_38_and_double_start() {
        let mut f = running();
        assert_eq!(remaining(&f, NOW + 22_000), 1_478_000);
        let id = f.session_id.clone();
        transition(&mut f, FocusAction::Start, NOW + 22_000, 1, None, None).unwrap();
        assert_eq!(f.session_id, id);
        assert_eq!(f.ends_at, Some(NOW + 1_500_000));
    }
    #[test]
    fn pause_restart_and_resume() {
        let mut f = running();
        transition(&mut f, FocusAction::Pause, NOW + 22_000, 1, None, None).unwrap();
        let bytes = serde_json::to_vec(&f).unwrap();
        let mut f: Focus = serde_json::from_slice(&bytes).unwrap();
        assert_eq!(remaining(&f, NOW + 999_000), 1_478_000);
        transition(&mut f, FocusAction::Resume, NOW + 999_000, 2, None, None).unwrap();
        assert_eq!(f.ends_at, Some(NOW + 2_477_000));
    }
    #[test]
    fn sleep_past_deadline_finishes_once() {
        let mut f = running();
        let previous = ClockSample {
            wall: NOW,
            continuous: 100,
        };
        assert!(advance(&mut f, &previous, NOW + 1_600_000, 1_600_100));
        assert_eq!(f.status, FocusStatus::Finished);
        assert_eq!(f.notification_state, FocusNotification::Pending);
        assert!(!advance(&mut f, &previous, NOW + 1_600_000, 1_600_100));
    }
    #[test]
    fn cancel_at_finish_wins() {
        let mut f = running();
        finish(&mut f);
        transition(&mut f, FocusAction::Cancel, NOW + 1_500_000, 2, None, None).unwrap();
        assert_eq!(f.status, FocusStatus::Idle);
        assert!(!advance(
            &mut f,
            &ClockSample::default(),
            NOW + 1_500_001,
            0
        ));
    }
    #[test]
    fn clock_jumps_preserve_elapsed() {
        let mut f = running();
        advance(
            &mut f,
            &ClockSample {
                wall: NOW,
                continuous: 0,
            },
            NOW + 3_610_000,
            10_000,
        );
        assert_eq!(remaining(&f, NOW + 3_610_000), 1_490_000);
        assert!(f.clock_adjusted);
        advance(
            &mut f,
            &ClockSample {
                wall: NOW + 3_610_000,
                continuous: 10_000,
            },
            NOW + 20_000,
            20_000,
        );
        assert_eq!(remaining(&f, NOW + 20_000), 1_480_000);
    }
    #[test]
    fn restart_overdue_and_break() {
        let mut f = running();
        assert!(advance(&mut f, &ClockSample::default(), NOW + 2_000_000, 0));
        transition(&mut f, FocusAction::Break, NOW + 2_000_000, 3, None, None).unwrap();
        assert_eq!(f.phase, FocusPhase::Break);
        assert_eq!(remaining(&f, NOW + 2_000_000), 300_000);
    }
    #[test]
    fn durations_validated() {
        let mut f = Focus::default();
        assert!(transition(&mut f, FocusAction::Configure, NOW, 0, Some(0), None).is_err());
        let mut f = running();
        assert!(transition(&mut f, FocusAction::Configure, NOW, 0, Some(15), None).is_err());
    }
}

#[cfg(test)]
mod persistence_tests {
    use super::*;
    #[test]
    fn paused_session_round_trips_through_atomic_store_and_popovers_are_read_only() {
        let dir = std::env::temp_dir().join(format!(
            "deskbuddy-focus-{}-{}",
            std::process::id(),
            wall_ms()
        ));
        let path = dir.join("settings.json");
        let mut store = Store::load(path.clone());
        let now = wall_ms();
        let mut focus = Focus::default();
        transition(&mut focus, FocusAction::Start, now, 0, None, None).unwrap();
        transition(&mut focus, FocusAction::Pause, now + 22_000, 1, None, None).unwrap();
        commit(&mut store, focus.clone()).unwrap();
        assert_eq!(Store::load(path).settings.focus, focus);
        assert!(store
            .update("focus", store.settings.revision, SettingsPatch::default())
            .is_err());
        assert!(store
            .update("chat", store.settings.revision, SettingsPatch::default())
            .is_err());
        std::fs::remove_dir_all(dir).unwrap();
    }
}
