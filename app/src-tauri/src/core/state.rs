use atomicwrites::{AtomicFile, OverwriteBehavior};
use serde::{Deserialize, Serialize};
use std::{fs, io::Write, path::PathBuf};
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Anchor {
    pub monitor: String,
    pub x: f64,
    pub y: f64,
    pub follow_window: bool,
}
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct QuietHours {
    pub enabled: bool,
    pub start_minute: u16,
    pub end_minute: u16,
}
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Focus {
    pub duration_minutes: u16,
    pub ends_at: Option<u64>,
    #[serde(default = "default_break_minutes")]
    pub break_minutes: u16,
    #[serde(default)]
    pub session_id: Option<String>,
    #[serde(default)]
    pub status: FocusStatus,
    #[serde(default)]
    pub phase: FocusPhase,
    #[serde(default)]
    pub remaining_ms: u64,
    #[serde(default)]
    pub session_duration_ms: u64,
    #[serde(default)]
    pub notification_state: FocusNotification,
    #[serde(default)]
    pub clock_adjusted: bool,
}
fn default_break_minutes() -> u16 {
    5
}
#[derive(Clone, Copy, Debug, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum FocusStatus {
    #[default]
    Idle,
    Running,
    Paused,
    Finished,
}
#[derive(Clone, Copy, Debug, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum FocusPhase {
    #[default]
    Work,
    Break,
}
#[derive(Clone, Copy, Debug, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum FocusNotification {
    #[default]
    None,
    Suppressed,
    Pending,
    Attempted,
}
impl Default for Focus {
    fn default() -> Self {
        Self {
            duration_minutes: 25,
            ends_at: None,
            break_minutes: 5,
            session_id: None,
            status: FocusStatus::Idle,
            phase: FocusPhase::Work,
            remaining_ms: 0,
            session_duration_ms: 0,
            notification_state: FocusNotification::None,
            clock_adjusted: false,
        }
    }
}
impl Focus {
    pub fn validate(&self) -> Result<(), String> {
        if !(1..=180).contains(&self.duration_minutes)
            || !(1..=60).contains(&self.break_minutes)
            || self.remaining_ms > 10_800_000
            || self.session_duration_ms > 10_800_000
            || self.session_id.as_ref().is_some_and(|id| id.len() > 100)
            || self
                .ends_at
                .is_some_and(|t| !(946684800000..=4102444800000).contains(&t))
        {
            return Err("Invalid focus time".into());
        }
        Ok(())
    }
}
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Integrations {
    pub ai: bool,
    #[serde(default)]
    pub llm: crate::chat::Selection,
    pub developer: bool,
    #[serde(default)]
    pub focus_notifications: bool,
}
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum InteractionMode {
    Auto,
    Passthrough,
    Interactive,
}
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum Motion {
    Full,
    Reduced,
    Silent,
}
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SettingsV1 {
    pub schema_version: u32,
    pub revision: u64,
    pub buddy_id: String,
    pub size_dip: f64,
    pub anchor: Anchor,
    pub motion: Motion,
    pub always_on_top: bool,
    pub interaction_mode: InteractionMode,
    pub quiet_hours: QuietHours,
    pub focus: Focus,
    pub integrations: Integrations,
    #[serde(default)]
    pub personality: Personality,
    #[serde(default)]
    pub gaze: bool,
    #[serde(default)]
    pub pixel: bool,
    #[serde(default)]
    pub headphones: bool,
    #[serde(default)]
    pub language: Language,
    #[serde(default)]
    pub onboarded: bool,
    #[serde(default)]
    pub autostart: bool,
    #[serde(default)]
    pub solid_background: bool,
}
impl Default for SettingsV1 {
    fn default() -> Self {
        Self {
            schema_version: 1,
            revision: 0,
            buddy_id: "owl".into(),
            size_dip: 160.,
            anchor: Anchor {
                monitor: "primary".into(),
                x: 0.9,
                y: 0.9,
                follow_window: false,
            },
            motion: Motion::Silent,
            always_on_top: true,
            interaction_mode: InteractionMode::Auto,
            quiet_hours: QuietHours {
                enabled: false,
                start_minute: 1320,
                end_minute: 480,
            },
            focus: Focus::default(),
            integrations: Integrations {
                ai: false,
                llm: Default::default(),
                developer: false,
                focus_notifications: false,
            },
            personality: Personality::Friendly,
            gaze: false,
            pixel: false,
            headphones: false,
            language: Language::En,
            onboarded: false,
            autostart: false,
            solid_background: false,
        }
    }
}
#[derive(Clone, Debug, Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SettingsPatch {
    pub buddy_id: Option<String>,
    pub size_dip: Option<f64>,
    pub anchor: Option<Anchor>,
    pub motion: Option<Motion>,
    pub always_on_top: Option<bool>,
    pub interaction_mode: Option<InteractionMode>,
    pub quiet_hours: Option<QuietHours>,
    pub focus: Option<Focus>,
    pub integrations: Option<Integrations>,
    pub personality: Option<Personality>,
    pub gaze: Option<bool>,
    pub pixel: Option<bool>,
    pub headphones: Option<bool>,
    pub language: Option<Language>,
    pub onboarded: Option<bool>,
    pub autostart: Option<bool>,
    pub solid_background: Option<bool>,
}
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    pub revision: u64,
    pub settings: SettingsV1,
    pub visible: bool,
    pub storage_error: Option<String>,
}
pub struct Store {
    pub settings: SettingsV1,
    pub visible: bool,
    pub path: PathBuf,
    pub storage_error: Option<String>,
    pub future_schema: bool,
}
impl SettingsV1 {
    pub fn validate(&self) -> Result<(), String> {
        if self.schema_version != 1 {
            return Err("Unsupported schema".into());
        }
        if ![
            "owl",
            "dragon",
            "mochi",
            "orbit",
            "sprout",
            "luna",
            "codex-fox",
            "codex-otter",
        ]
        .contains(&self.buddy_id.as_str())
            && !crate::packs::is_installed(&self.buddy_id)
        {
            return Err("Unknown buddy ID".into());
        }
        if !self.size_dip.is_finite() || !(80. ..=320.).contains(&self.size_dip) {
            return Err("Size must be 80–320 DIP".into());
        }
        if self.anchor.monitor.is_empty()
            || self.anchor.monitor.len() > 128
            || !self.anchor.x.is_finite()
            || !self.anchor.y.is_finite()
            || !(0. ..=1.).contains(&self.anchor.x)
            || !(0. ..=1.).contains(&self.anchor.y)
        {
            return Err("Invalid anchor".into());
        }
        if self.quiet_hours.start_minute >= 1440 || self.quiet_hours.end_minute >= 1440 {
            return Err("Invalid quiet hours".into());
        }
        self.integrations.llm.validate()?;
        self.focus.validate()?;
        Ok(())
    }
}
impl Store {
    pub fn load(path: PathBuf) -> Self {
        let mut store = Self {
            settings: SettingsV1::default(),
            visible: true,
            path,
            storage_error: None,
            future_schema: false,
        };
        if !store.path.exists() {
            return store;
        }
        let result = fs::read(&store.path)
            .map_err(|e| e.to_string())
            .and_then(|bytes| decode(&bytes));
        match result {
            Ok(s) => store.settings = s,
            Err(e) => {
                store.future_schema = e == "Future schema";
                store.storage_error = Some(e);
                if !store.future_schema {
                    let stamp = std::time::SystemTime::now()
                        .duration_since(std::time::UNIX_EPOCH)
                        .unwrap_or_default()
                        .as_millis();
                    let _ = fs::copy(
                        &store.path,
                        store.path.with_extension(format!("corrupt-{stamp}.json")),
                    );
                    if let Ok(bytes) = fs::read(store.path.with_extension("backup.json")) {
                        if let Ok(s) = decode(&bytes) {
                            store.settings = s;
                        }
                    }
                }
            }
        }
        store
    }
    pub fn snapshot(&self) -> Snapshot {
        Snapshot {
            revision: self.settings.revision,
            settings: self.settings.clone(),
            visible: self.visible,
            storage_error: self.storage_error.clone(),
        }
    }
    pub fn update(
        &mut self,
        label: &str,
        expected: u64,
        p: SettingsPatch,
    ) -> Result<Snapshot, String> {
        authorize(label)?;
        if ["focus", "chat"].contains(&label) {
            return Err("Read-only window".into());
        }
        if self.future_schema {
            return Err("Future schema is read-only; use a newer DeskBuddy".into());
        }
        if (p.integrations.is_some()
            || p.autostart.is_some()
            || p.anchor.as_ref().is_some_and(|a| a.follow_window))
            && label != "settings"
        {
            return Err("Only settings may change integrations".into());
        }
        if expected != self.settings.revision {
            return Err("Stale revision".into());
        }
        let mut next = self.settings.clone();
        macro_rules! patch { ($($f:ident),*) => {$(if let Some(value)=p.$f {next.$f=value;})*}; }
        patch!(
            buddy_id,
            size_dip,
            anchor,
            motion,
            always_on_top,
            interaction_mode,
            quiet_hours,
            focus,
            integrations,
            personality,
            gaze,
            pixel,
            headphones,
            language,
            onboarded,
            autostart,
            solid_background
        );
        next.revision = next.revision.checked_add(1).ok_or("Revision overflow")?;
        next.validate()?;
        if let Some(parent) = self.path.parent() {
            fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        write_atomic(&self.path.with_extension("backup.json"), &self.settings)?;
        write_atomic(&self.path, &next)?;
        self.settings = next;
        self.storage_error = None;
        Ok(self.snapshot())
    }
}
pub fn authorize(label: &str) -> Result<(), String> {
    if ["buddy", "settings", "bubble", "focus", "chat"].contains(&label) {
        Ok(())
    } else {
        Err("Unauthorized window".into())
    }
}
fn decode(bytes: &[u8]) -> Result<SettingsV1, String> {
    let mut value: serde_json::Value = serde_json::from_slice(bytes).map_err(|e| e.to_string())?;
    let version = value
        .get("schemaVersion")
        .and_then(|v| v.as_u64())
        .ok_or("Missing schema")?;
    if version > 1 {
        return Err("Future schema".into());
    }
    if version == 0 {
        let mut base = serde_json::to_value(SettingsV1::default()).unwrap();
        if let Some(id) = value.get("buddyId") {
            base["buddyId"] = id.clone();
        }
        value = base;
    }
    let s: SettingsV1 = serde_json::from_value(value).map_err(|e| e.to_string())?;
    s.validate()?;
    Ok(s)
}
fn write_atomic(path: &std::path::Path, value: &SettingsV1) -> Result<(), String> {
    let bytes = serde_json::to_vec_pretty(value).map_err(|e| e.to_string())?;
    AtomicFile::new(path, OverwriteBehavior::AllowOverwrite)
        .write(|f| {
            f.write_all(&bytes)?;
            f.sync_all()
        })
        .map_err(|e| e.to_string())
}
#[cfg(test)]
mod tests {
    use super::*;
    fn store() -> Store {
        let p = std::env::temp_dir()
            .join(format!(
                "deskbuddy-test-{}-{}",
                std::process::id(),
                std::time::SystemTime::now()
                    .duration_since(std::time::UNIX_EPOCH)
                    .unwrap()
                    .as_nanos()
            ))
            .join("settings.json");
        Store::load(p)
    }
    #[test]
    fn round_trip() {
        let s = SettingsV1::default();
        assert_eq!(s, decode(&serde_json::to_vec(&s).unwrap()).unwrap());
    }
    #[test]
    fn migration() {
        assert_eq!(
            decode(include_bytes!("../../fixtures/settings-v0.json"))
                .unwrap()
                .buddy_id,
            "mochi"
        );
    }
    #[test]
    fn stale_invalid_and_authority() {
        let mut s = store();
        let p = SettingsPatch {
            size_dip: Some(170.),
            ..Default::default()
        };
        assert!(s.update("settings", 0, p.clone()).is_ok());
        assert!(s.update("buddy", 0, p).is_err());
        assert!(s
            .update(
                "settings",
                1,
                SettingsPatch {
                    size_dip: Some(0.),
                    ..Default::default()
                }
            )
            .is_err());
        assert!(s
            .update(
                "buddy",
                1,
                SettingsPatch {
                    integrations: Some(Integrations {
                        ai: true,
                        llm: Default::default(),
                        developer: false,
                        focus_notifications: false
                    }),
                    ..Default::default()
                }
            )
            .is_err());
        assert!(s.update("remote", 1, SettingsPatch::default()).is_err());
        assert_eq!(s.settings.revision, 1);
        let _ = fs::remove_dir_all(s.path.parent().unwrap());
    }
    #[test]
    fn corrupt_recovers_and_future_read_only() {
        let mut s = store();
        s.update("settings", 0, SettingsPatch::default()).unwrap();
        fs::write(&s.path, b"broken").unwrap();
        let loaded = Store::load(s.path.clone());
        assert_eq!(loaded.settings.revision, 0);
        assert!(loaded.storage_error.is_some());
        fs::write(&s.path, b"{\"schemaVersion\":99}").unwrap();
        let mut loaded = Store::load(s.path.clone());
        assert!(loaded
            .update("settings", 0, SettingsPatch::default())
            .is_err());
        assert_eq!(fs::read(&s.path).unwrap(), b"{\"schemaVersion\":99}");
        let _ = fs::remove_dir_all(s.path.parent().unwrap());
    }
    #[test]
    fn interrupted_atomic_write_preserves_original() {
        let mut s = store();
        s.update("settings", 0, SettingsPatch::default()).unwrap();
        let before = fs::read(&s.path).unwrap();
        let result = AtomicFile::new(&s.path, OverwriteBehavior::AllowOverwrite).write(|f| {
            f.write_all(b"half")?;
            Err::<(), _>(std::io::Error::other("simulated interruption"))
        });
        assert!(result.is_err());
        assert_eq!(before, fs::read(&s.path).unwrap());
        let _ = fs::remove_dir_all(s.path.parent().unwrap());
    }
}
#[cfg(test)]
mod contract;

// Bounded operational log. It deliberately accepts no arbitrary content: no
// prompts, keys, window titles or document metadata can reach this file.
pub fn startup_log(dir: &std::path::Path) {
    let _ = fs::create_dir_all(dir);
    let path = dir.join("runtime.log");
    if fs::metadata(&path).is_ok_and(|m| m.len() > 64 * 1024) {
        let _ = fs::rename(&path, dir.join("runtime.previous.log"));
    }
    if let Ok(mut f) = fs::OpenOptions::new().create(true).append(true).open(path) {
        let timestamp = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default()
            .as_secs();
        let _ = writeln!(f, "{timestamp} startup");
    }
}

#[derive(Clone, Copy, Debug, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Personality {
    Quiet,
    #[default]
    Friendly,
    Playful,
}
#[derive(Clone, Copy, Debug, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Language {
    #[default]
    En,
    Vi,
}
