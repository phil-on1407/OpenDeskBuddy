use super::state::{Motion, Personality, SettingsV1, Store};
use std::{collections::VecDeque, sync::Mutex, time::Instant};
use tauri::{State, WebviewWindow};

#[derive(Clone, Copy, Debug, PartialEq, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Reaction {
    Wave,
    Jump,
    Error,
    Success,
    Wake,
    Look,
    Walk,
}
impl Reaction {
    fn properties(self) -> (&'static str, u64, u8) {
        match self {
            Self::Error => ("error", 1750, 4),
            Self::Success => ("success", 1500, 3),
            Self::Wave => ("wave", 1250, 2),
            Self::Jump => ("jump", 750, 2),
            Self::Wake => ("wake", 1000, 2),
            Self::Look => ("look", 1250, 1),
            Self::Walk => ("walk", 1660, 1),
        }
    }
}
struct Event {
    id: u64,
    at: u64,
    source: &'static str,
    reaction: Reaction,
}
pub struct Brain {
    epoch: Instant,
    queue: VecDeque<Event>,
    active: Option<(Reaction, u64, u64)>,
    next_blink: u64,
    seed: u64,
    seq: u64,
    last_error: Option<u64>,
    last_pack: String,
    sleeping: bool,
    machine_idle: bool,
}
impl Default for Brain {
    fn default() -> Self {
        Self {
            epoch: Instant::now(),
            queue: VecDeque::new(),
            active: None,
            next_blink: 4500,
            seed: 193,
            seq: 0,
            last_error: None,
            last_pack: String::new(),
            sleeping: false,
            machine_idle: false,
        }
    }
}
#[derive(serde::Serialize)]
pub struct Pose {
    clip: &'static str,
    generation: u64,
    blink: bool,
}
impl Brain {
    pub fn push(&mut self, reaction: Reaction, source: &'static str) -> bool {
        self.enqueue(self.epoch.elapsed().as_millis() as u64, reaction, source)
    }
    fn enqueue(&mut self, now: u64, reaction: Reaction, source: &'static str) -> bool {
        if reaction == Reaction::Error {
            if self
                .last_error
                .is_some_and(|at| now.saturating_sub(at) < 60000)
            {
                return false;
            }
            self.last_error = Some(now)
        }
        self.seq += 1;
        if self.queue.len() == 5 {
            self.queue.pop_front();
        }
        self.queue.push_back(Event {
            id: self.seq,
            at: now,
            source,
            reaction,
        });
        true
    }
    fn step(
        &mut self,
        now: u64,
        s: &SettingsV1,
        visible: bool,
        drag: bool,
        minute: u16,
        focus: bool,
    ) -> Pose {
        let q = &s.quiet_hours;
        let quiet = q.enabled
            && if q.start_minute <= q.end_minute {
                (q.start_minute..q.end_minute).contains(&minute)
            } else {
                minute >= q.start_minute || minute < q.end_minute
            };
        if self.last_pack != s.buddy_id {
            self.last_pack = s.buddy_id.clone();
            self.active = None;
        }
        let sleeping = quiet || self.machine_idle;
        let base = if !visible || s.motion == Motion::Reduced {
            "idle"
        } else if drag {
            "drag"
        } else if sleeping {
            "sleep"
        } else if focus {
            "focus"
        } else if s.anchor.follow_window {
            "perch"
        } else {
            "idle"
        };
        let blocked = !visible || s.motion == Motion::Reduced || drag || sleeping || focus;
        if self.sleeping && !sleeping && !blocked {
            self.enqueue(now, Reaction::Wake, "clock");
        }
        self.sleeping = sleeping;
        if blocked {
            self.active = None;
            self.queue.clear();
            return Pose {
                clip: base,
                generation: 0,
                blink: false,
            };
        }
        self.queue.retain(|e| now.saturating_sub(e.at) < 4000);
        if self.active.is_some_and(|(_, end, _)| end <= now) {
            self.active = None
        }
        if let Some((i, event)) = self
            .queue
            .iter()
            .enumerate()
            .max_by_key(|(_, e)| (e.reaction.properties().2, e.source == "tap", e.id))
        {
            if self
                .active
                .is_none_or(|(a, _, _)| a.properties().2 < event.reaction.properties().2)
            {
                let e = self.queue.remove(i).unwrap();
                self.active = Some((e.reaction, now + e.reaction.properties().1, e.id));
            }
        }
        if let Some((reaction, _, id)) = self.active {
            return Pose {
                clip: reaction.properties().0,
                generation: id,
                blink: false,
            };
        }
        let blink = now >= self.next_blink;
        if blink {
            self.seed = self.seed.wrapping_mul(1664525).wrapping_add(1013904223);
            self.next_blink = now + 3000 + self.seed % 5001;
            if s.personality != Personality::Quiet && self.seed % 4 == 1 {
                self.enqueue(
                    now,
                    if !s.anchor.follow_window && self.seed.is_multiple_of(3) {
                        Reaction::Walk
                    } else if s.personality == Personality::Playful {
                        Reaction::Jump
                    } else {
                        Reaction::Look
                    },
                    "ambient",
                );
            }
        }
        Pose {
            clip: base,
            generation: 0,
            blink,
        }
    }
}
#[tauri::command]
pub fn behavior(
    window: WebviewWindow,
    state: State<'_, Mutex<Store>>,
    brain: State<'_, Mutex<Brain>>,
    drag: bool,
    minute: u16,
    reaction: Option<Reaction>,
) -> Result<Pose, String> {
    if window.label() != "buddy" || minute >= 1440 {
        return Err("Invalid behavior request".into());
    }
    use tauri::Manager;
    let (settings, visible) = {
        let s = state.lock().unwrap();
        (s.settings.clone(), s.visible)
    };
    let native_drag = window
        .app_handle()
        .state::<Mutex<super::interaction::Interaction>>()
        .lock()
        .unwrap()
        .drag_offset
        .is_some();
    let mut b = brain.lock().unwrap();
    b.machine_idle = crate::platform::idle_seconds().is_some_and(|seconds| seconds >= 300.);
    #[cfg(debug_assertions)]
    if let Some(sensors) = window.app_handle().try_state::<crate::smoke::Sensors>() {
        b.machine_idle = sensors.sleeping.load(std::sync::atomic::Ordering::Relaxed);
    }
    let dragging = drag && native_drag;
    #[cfg(debug_assertions)]
    let dragging = dragging
        || window
            .app_handle()
            .try_state::<crate::smoke::Sensors>()
            .is_some_and(|s| s.dragging.load(std::sync::atomic::Ordering::Relaxed));
    if let Some(r) = reaction {
        b.push(r, "tap");
    }
    let now = b.epoch.elapsed().as_millis() as u64;
    let mut pose = b.step(
        now,
        &settings,
        visible,
        dragging,
        minute,
        settings.focus.ends_at.is_some(),
    );
    drop(b);
    let interaction = window
        .app_handle()
        .state::<Mutex<super::interaction::Interaction>>();
    let mut i = interaction.lock().unwrap();
    if pose.clip != "walk" {
        i.walk_blocked = false;
    }
    i.walking = pose.clip == "walk";
    if i.walking && i.walk_blocked {
        pose.clip = "idle";
    }
    Ok(pose)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn priority_and_resume() {
        let mut b = Brain::default();
        let mut s = SettingsV1::default();
        b.enqueue(0, Reaction::Jump, "tap");
        assert_eq!(b.step(0, &s, true, false, 5, false).clip, "jump");
        assert_eq!(b.step(100, &s, true, true, 5, false).clip, "drag");
        s.quiet_hours.enabled = true;
        b.enqueue(200, Reaction::Error, "cli");
        assert_eq!(b.step(200, &s, true, false, 5, false).clip, "sleep");
        assert!(!b.enqueue(210, Reaction::Error, "cli"));
        assert_eq!(b.step(28800200, &s, true, false, 550, false).clip, "wake");
        assert_eq!(b.step(28801300, &s, false, false, 550, true).clip, "idle");
    }
    #[test]
    fn machine_idle_sleeps_and_wakes_without_buddy_interaction() {
        let mut b = Brain::default();
        let s = SettingsV1::default();
        b.machine_idle = true;
        assert_eq!(b.step(300000, &s, true, false, 600, false).clip, "sleep");
        b.machine_idle = false;
        assert_eq!(b.step(300200, &s, true, false, 600, false).clip, "wake");
        assert_eq!(b.step(301201, &s, true, false, 600, false).clip, "idle");
    }
    #[test]
    fn pack_change_invalidates_wave() {
        let mut b = Brain::default();
        let mut s = SettingsV1::default();
        b.enqueue(1, Reaction::Wave, "tap");
        assert_eq!(b.step(1, &s, true, false, 1, false).clip, "wave");
        s.buddy_id = "luna".into();
        assert_eq!(b.step(2, &s, true, false, 1, false).clip, "idle");
    }
}
