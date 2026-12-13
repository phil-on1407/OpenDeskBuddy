use crate::{
    core::state::{Anchor, InteractionMode, Store},
    platform::{DesktopAdapter, NativeDesktop, RectPx},
};
use serde::{Deserialize, Serialize};
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc, Mutex,
};
use std::time::Instant;
use tauri::{Manager, PhysicalPosition, WebviewWindow};
#[derive(Clone, Copy, Debug, Deserialize, Serialize)]
pub struct Point {
    pub x: f64,
    pub y: f64,
}
pub struct Interaction {
    pub hulls: Vec<Vec<Point>>,
    pub foot: Point,
    pub drag_offset: Option<Point>,
    pub ignore: bool,
    pub flag_changes: u64,
    pub target: Option<Point>,
    pub tick: u64,
    pub walking: bool,
    pub walk_blocked: bool,
    last_tick: Instant,
}
impl Default for Interaction {
    fn default() -> Self {
        Self {
            hulls: vec![],
            foot: Point { x: 96., y: 174. },
            drag_offset: None,
            ignore: false,
            flag_changes: 0,
            target: None,
            tick: 0,
            walking: false,
            walk_blocked: false,
            last_tick: Instant::now(),
        }
    }
}
pub struct Poller(pub Arc<AtomicBool>);
pub fn inside(point: Point, hull: &[Point]) -> bool {
    if hull.len() < 3 {
        return false;
    }
    let mut result = false;
    let mut j = hull.len() - 1;
    for i in 0..hull.len() {
        let a = hull[i];
        let b = hull[j];
        if ((a.y > point.y) != (b.y > point.y))
            && (point.x < (b.x - a.x) * (point.y - a.y) / (b.y - a.y) + a.x)
        {
            result = !result;
        }
        j = i;
    }
    result
}
pub fn anchor_position(area: RectPx, size: Point, anchor: &Anchor) -> Point {
    Point {
        x: area.x + anchor.x * (area.width - size.x).max(0.),
        y: area.y + anchor.y * (area.height - size.y).max(0.),
    }
}
pub fn ratio(position: Point, area: RectPx, size: Point) -> Point {
    Point {
        x: if area.width > size.x {
            ((position.x - area.x) / (area.width - size.x)).clamp(0., 1.)
        } else {
            0.
        },
        y: if area.height > size.y {
            ((position.y - area.y) / (area.height - size.y)).clamp(0., 1.)
        } else {
            0.
        },
    }
}
pub fn drag_position(cursor: Point, offset: Point, scale: f64) -> Point {
    Point {
        x: cursor.x - offset.x * scale,
        y: cursor.y - offset.y * scale,
    }
}
pub fn walk_x(current: f64, right: f64, scale: f64, dt: f64) -> f64 {
    (current + 36. * scale * dt).min(right)
}
pub fn damp(current: f64, target: f64, dt: f64) -> f64 {
    current + (target - current) * (1. - (-12. * dt).exp())
}
pub fn reset(app: &tauri::AppHandle) {
    use tauri::Emitter;
    let snapshot = {
        let state = app.state::<Mutex<Store>>();
        let mut store = state.lock().unwrap();
        let revision = store.settings.revision;
        store.update(
            "buddy",
            revision,
            crate::core::state::SettingsPatch {
                anchor: Some(crate::core::state::SettingsV1::default().anchor),
                ..Default::default()
            },
        )
    };
    if let Ok(snapshot) = snapshot {
        let _ = app.emit("state_changed", snapshot);
    }
    {
        let interaction = app.state::<Mutex<Interaction>>();
        let mut i = interaction.lock().unwrap();
        i.drag_offset = None;
        i.target = None;
        i.walking = false;
    }
    restore(app);
    let _ = crate::commands::visibility(app, &app.state::<Mutex<Store>>(), true);
}
pub fn restore(app: &tauri::AppHandle) {
    if let Some(w) = app.get_webview_window("buddy") {
        let anchor = app
            .state::<Mutex<Store>>()
            .lock()
            .unwrap()
            .settings
            .anchor
            .clone();
        let monitor = w
            .available_monitors()
            .ok()
            .and_then(|list| {
                list.into_iter()
                    .find(|m| m.name().is_some_and(|n| n == &anchor.monitor))
            })
            .or_else(|| w.primary_monitor().ok().flatten());
        if let Some(m) = monitor {
            let r = m.work_area();
            let area = RectPx {
                x: r.position.x as f64,
                y: r.position.y as f64,
                width: r.size.width as f64,
                height: r.size.height as f64,
            };
            if let Ok(size) = w.outer_size() {
                let p = anchor_position(
                    area,
                    Point {
                        x: size.width as f64 / w.scale_factor().unwrap_or(1.) * m.scale_factor(),
                        y: size.height as f64 / w.scale_factor().unwrap_or(1.) * m.scale_factor(),
                    },
                    &anchor,
                );
                let _ = w.set_position(PhysicalPosition::new(
                    p.x.round() as i32,
                    p.y.round() as i32,
                ));
            }
        }
        let _ = w.show();
    }
}
pub fn start(app: &tauri::AppHandle) {
    let alive = Arc::new(AtomicBool::new(true));
    app.manage(Poller(alive.clone()));
    let pending = Arc::new(AtomicBool::new(false));
    let handle = app.clone();
    std::thread::spawn(move || {
        while alive.load(Ordering::Relaxed) {
            if !handle.state::<Mutex<Store>>().lock().unwrap().visible {
                std::thread::sleep(std::time::Duration::from_millis(200));
                continue;
            }
            std::thread::sleep(std::time::Duration::from_millis(33));
            if pending.swap(true, Ordering::Relaxed) {
                continue;
            }
            let h = handle.clone();
            let p = pending.clone();
            if handle
                .run_on_main_thread(move || {
                    tick(&h);
                    p.store(false, Ordering::Relaxed);
                })
                .is_err()
            {
                break;
            }
        }
    });
}
fn tick(app: &tauri::AppHandle) {
    let Some(w) = app.get_webview_window("buddy") else {
        return;
    };
    let state = app.state::<Mutex<Store>>();
    let (settings, visible) = {
        let s = state.lock().unwrap();
        (s.settings.clone(), s.visible)
    };
    if !visible {
        return;
    }
    let interaction = app.state::<Mutex<Interaction>>();
    let mut i = interaction.lock().unwrap();
    i.tick += 1;
    let dt = i.last_tick.elapsed().as_secs_f64().min(0.1);
    i.last_tick = Instant::now();
    let Ok(cursor) = w.cursor_position() else {
        return;
    };
    let Ok(position) = w.outer_position() else {
        return;
    };
    let scale = w.scale_factor().unwrap_or(1.);
    let client = Point {
        x: (cursor.x - position.x as f64) / scale,
        y: (cursor.y - position.y as f64) / scale,
    };
    let dragging = i.drag_offset.is_some();
    if let Some(offset) = i.drag_offset {
        if crate::platform::left_button_down() {
            let next = drag_position(
                Point {
                    x: cursor.x,
                    y: cursor.y,
                },
                offset,
                scale,
            );
            let _ = w.set_position(PhysicalPosition::new(
                next.x.round() as i32,
                next.y.round() as i32,
            ));
        } else {
            i.drag_offset = None;
            drop(i);
            persist_position(app, &w);
            use tauri::Emitter;
            let _ = w.emit("drag_ended", ());
            return;
        }
    }
    let hit = i.hulls.iter().any(|h| inside(client, h));
    let ignore = !dragging
        && match settings.interaction_mode {
            InteractionMode::Auto => !hit,
            InteractionMode::Passthrough => true,
            InteractionMode::Interactive => false,
        };
    if ignore != i.ignore && w.set_ignore_cursor_events(ignore).is_ok() {
        i.ignore = ignore;
        i.flag_changes += 1;
    }
    if dragging {
        return;
    }
    if i.walking && !i.walk_blocked && !settings.anchor.follow_window {
        if let (Some(area), Ok(size)) = (NativeDesktop::work_area(&w), w.outer_size()) {
            let right = area.x + (area.width - size.width as f64).max(0.);
            let x = walk_x(position.x as f64, right, scale, dt);
            i.walk_blocked = x >= right;
            let _ = w.set_position(PhysicalPosition::new(x.round() as i32, position.y));
        }
        return;
    }
    if i.tick % 8 == 0 {
        let Some(area) = NativeDesktop::work_area(&w).or_else(|| crate::platform::monitor_area(&w))
        else {
            return;
        };
        let Ok(size) = w.outer_size() else {
            return;
        };
        let size = Point {
            x: size.width as f64,
            y: size.height as f64,
        };
        if settings.anchor.follow_window {
            i.target = Some(if let Some(target) = NativeDesktop::active_window(&w) {
                let x = target.x + target.width * 0.8 - i.foot.x * scale;
                let y = target.y - i.foot.y * scale;
                if y >= area.y && x >= area.x && x + size.x <= area.x + area.width {
                    Point { x, y }
                } else {
                    anchor_position(area, size, &settings.anchor)
                }
            } else {
                anchor_position(area, size, &settings.anchor)
            });
        } else {
            i.target = None;
            let x = (position.x as f64).clamp(area.x, area.x + (area.width - size.x).max(0.));
            let y = (position.y as f64).clamp(area.y, area.y + (area.height - size.y).max(0.));
            if x != position.x as f64 || y != position.y as f64 {
                let _ = w.set_position(PhysicalPosition::new(x as i32, y as i32));
            }
        }
    }
    if let Some(target) = i.target {
        let next = Point {
            x: damp(position.x as f64, target.x, dt),
            y: damp(position.y as f64, target.y, dt),
        };
        if (next.x - position.x as f64).abs() >= 1. || (next.y - position.y as f64).abs() >= 1. {
            let _ = w.set_position(PhysicalPosition::new(
                next.x.round() as i32,
                next.y.round() as i32,
            ));
        }
    }
}
pub fn persist_position(app: &tauri::AppHandle, w: &WebviewWindow) {
    use tauri::Emitter;
    let Some(area) = NativeDesktop::work_area(w).or_else(|| crate::platform::monitor_area(w))
    else {
        return;
    };
    let (Ok(p), Ok(size)) = (w.outer_position(), w.outer_size()) else {
        return;
    };
    let pos = ratio(
        Point {
            x: p.x as f64,
            y: p.y as f64,
        },
        area,
        Point {
            x: size.width as f64,
            y: size.height as f64,
        },
    );
    let monitor = w
        .current_monitor()
        .ok()
        .flatten()
        .and_then(|m| m.name().cloned())
        .unwrap_or_else(|| "primary".into());
    let state = app.state::<Mutex<Store>>();
    let snapshot = {
        let mut s = state.lock().unwrap();
        let mut anchor = s.settings.anchor.clone();
        anchor.x = pos.x;
        anchor.y = pos.y;
        anchor.follow_window = false;
        anchor.monitor = monitor;
        let revision = s.settings.revision;
        s.update(
            "buddy",
            revision,
            crate::core::state::SettingsPatch {
                anchor: Some(anchor),
                ..Default::default()
            },
        )
    };
    if let Ok(snapshot) = snapshot {
        let _ = app.emit("state_changed", snapshot);
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn negative_monitor_and_zero_travel() {
        let a = Anchor {
            monitor: "left".into(),
            x: 0.5,
            y: 0.5,
            follow_window: false,
        };
        let area = RectPx {
            x: -1920.,
            y: -100.,
            width: 1920.,
            height: 1080.,
        };
        let p = anchor_position(area, Point { x: 192., y: 192. }, &a);
        assert_eq!(p.x, -1056.);
        let r = ratio(p, area, Point { x: 192., y: 192. });
        assert_eq!(r.x, 0.5);
        assert_eq!(ratio(p, area, Point { x: 3000., y: 2000. }).x, 0.);
    }
    #[test]
    fn hull_hit() {
        let h = vec![
            Point { x: 20., y: 20. },
            Point { x: 80., y: 20. },
            Point { x: 80., y: 80. },
            Point { x: 20., y: 80. },
        ];
        assert!(inside(Point { x: 50., y: 50. }, &h));
        for p in [
            Point { x: 0., y: 0. },
            Point { x: 100., y: 0. },
            Point { x: 0., y: 100. },
            Point { x: 100., y: 100. },
        ] {
            assert!(!inside(p, &h));
        }
    }
    #[test]
    fn drag_rescales_client_offset_when_monitor_changes() {
        let cursor = Point { x: -300., y: 200. };
        let offset = Point { x: 30., y: 40. };
        let before = drag_position(cursor, offset, 1.);
        let after = drag_position(cursor, offset, 2.);
        assert_eq!((before.x, before.y), (-330., 160.));
        assert_eq!((after.x, after.y), (-360., 120.));
    }
    #[test]
    fn walk_moves_and_stops_at_right_edge() {
        assert_eq!(walk_x(-500., -200., 2., 0.5), -464.);
        assert_eq!(walk_x(-205., -200., 2., 0.5), -200.);
        assert_eq!(walk_x(-200., -200., 2., 0.5), -200.);
    }
    #[test]
    fn damping_independent_of_frame_rate() {
        assert!((damp(damp(0., 100., 0.016), 100., 0.016) - damp(0., 100., 0.032)).abs() < 1e-9);
    }
}
