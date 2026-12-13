use super::*;
use std::sync::{Barrier, Mutex};
use std::thread;

#[test]
fn simultaneous_webviews_can_only_commit_once() {
    let dir = std::env::temp_dir().join(format!("deskbuddy-race-{}", std::process::id()));
    let path = dir.join("settings.json");
    let store = Mutex::new(Store::load(path.clone()));
    let barrier = Barrier::new(2);
    let edit = |label, size| {
        let patch = SettingsPatch {
            size_dip: Some(size),
            ..Default::default()
        };
        barrier.wait();
        store.lock().unwrap().update(label, 0, patch)
    };
    thread::scope(|scope| {
        let buddy = scope.spawn(|| edit("buddy", 128.));
        let settings = edit("settings", 240.);
        let buddy = buddy.join().unwrap();
        assert_ne!(settings.is_ok(), buddy.is_ok());
        let winner = settings.or(buddy).unwrap().settings;
        assert_eq!(winner.revision, 1);
        assert_eq!(Store::load(path).settings, winner);
    });
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn settings_match_frontend_fixture() {
    let fixture: serde_json::Value =
        serde_json::from_str(include_str!("../../../../fixtures/settings-v1.json")).unwrap();
    let stored: SettingsV1 = serde_json::from_value(fixture.clone()).unwrap();
    stored.validate().unwrap();
    assert_eq!(serde_json::to_value(stored).unwrap(), fixture);
}

#[test]
fn old_settings_gain_an_empty_model_and_reject_secrets_in_prefs() {
    let mut value = serde_json::to_value(SettingsV1::default()).unwrap();
    value["integrations"].as_object_mut().unwrap().remove("llm");
    let upgraded: SettingsV1 = serde_json::from_value(value.clone()).unwrap();
    assert!(!upgraded.integrations.ai);
    assert_eq!(upgraded.integrations.llm.provider, "openai");
    assert!(upgraded.integrations.llm.model.is_empty());
    value["integrations"]["llm"] = serde_json::json!({"provider":"anthropic","base":"","model":"claude-test","secret":"fixture"});
    assert!(serde_json::from_value::<SettingsV1>(value).is_err());
}
