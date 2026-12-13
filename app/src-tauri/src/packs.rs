//! Local, bounded sprite and GLB community pack importer.
mod glb;
use base64::Engine;
use serde::{Deserialize, Serialize};
use std::{
    collections::{BTreeMap, HashSet},
    fs,
    io::{Cursor, Read},
    path::{Path, PathBuf},
    sync::{Mutex, OnceLock, RwLock},
};
use tauri::{Emitter, Manager, WebviewWindow};
use tauri_plugin_dialog::DialogExt;
const EXPANDED: u64 = 32 * 1024 * 1024;
const COMPRESSED: u64 = 8 * 1024 * 1024;
const FILES: usize = 64;
const PIXELS: u64 = 8_388_608;
static IDS: OnceLock<RwLock<HashSet<String>>> = OnceLock::new();
fn ids() -> &'static RwLock<HashSet<String>> {
    IDS.get_or_init(|| RwLock::new(HashSet::new()))
}
pub fn is_installed(id: &str) -> bool {
    ids().read().is_ok_and(|s| s.contains(id))
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SpriteClip {
    pub frames: Vec<[u32; 4]>,
    pub fps: f64,
    pub r#loop: bool,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ModelClip {
    pub name: String,
    pub duration: f64,
    pub r#loop: bool,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(untagged)]
pub enum Clip {
    Sprite(SpriteClip),
    Model(ModelClip),
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Manifest {
    pub schema_version: u32,
    pub id: String,
    pub name: String,
    pub kind: String,
    pub license: String,
    pub attribution: String,
    pub poster: String,
    #[serde(default)]
    pub sheet: String,
    #[serde(default)]
    pub rendering: String,
    #[serde(default)]
    pub model: String,
    pub foot_anchor: [f64; 2],
    pub clips: BTreeMap<String, Clip>,
    #[serde(default)]
    pub aliases: BTreeMap<String, String>,
}
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PackView {
    pub token: Option<String>,
    pub manifest: Manifest,
    pub sheet_data_url: String,
    pub model_data_url: String,
    pub poster_data_url: String,
    pub fallbacks: Vec<String>,
}
pub struct Packages {
    root: PathBuf,
    staged: BTreeMap<String, PathBuf>,
}
fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}
fn safe_id(id: &str) -> bool {
    let parts: Vec<_> = id.split('.').collect();
    parts.len() == 2
        && parts.iter().all(|p| {
            !p.is_empty()
                && p.len() <= 40
                && p.as_bytes()[0].is_ascii_lowercase()
                && p.bytes()
                    .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
        })
}
fn safe_file(name: &str) -> bool {
    if name == "manifest.json" {
        return true;
    }
    name.len() <= 80
        && (name.ends_with(".png") || name.ends_with(".glb"))
        && name.len() > 4
        && name[..name.len() - 4]
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-' || b == b'_')
}
fn regular(path: &Path) -> Result<(), String> {
    let meta = fs::symlink_metadata(path).map_err(err)?;
    if !meta.is_file() || meta.file_type().is_symlink() {
        return Err("Pack references must be regular files".into());
    }
    Ok(())
}
fn png_info(bytes: &[u8]) -> Result<(u32, u32), String> {
    let mut decoder = png::Decoder::new(Cursor::new(bytes));
    decoder.set_limits(png::Limits {
        bytes: 32 * 1024 * 1024,
    });
    let mut reader = decoder.read_info().map_err(err)?;
    let info = reader.info();
    let (w, h) = (info.width, info.height);
    if w == 0 || h == 0 || w > 2048 || h > 2048 {
        return Err("PNG dimensions exceed 2048".into());
    }
    let size = reader.output_buffer_size().ok_or("PNG output overflow")?;
    if size > 32 * 1024 * 1024 {
        return Err("PNG decode budget exceeded".into());
    }
    let mut decoded = vec![0; size];
    reader.next_frame(&mut decoded).map_err(err)?;
    Ok((w, h))
}
fn validate(dir: &Path, token: Option<String>) -> Result<PackView, String> {
    let meta = fs::symlink_metadata(dir).map_err(err)?;
    if !meta.is_dir() || meta.file_type().is_symlink() {
        return Err("Invalid pack directory".into());
    }
    let entries = fs::read_dir(dir)
        .map_err(err)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(err)?;
    if entries.len() > FILES {
        return Err("Too many pack files".into());
    }
    let mut total = 0;
    let mut pixels = 0;
    let mut pngs = BTreeMap::new();
    let mut models = BTreeMap::new();
    for entry in entries {
        let name = entry
            .file_name()
            .into_string()
            .map_err(|_| "Invalid file name")?;
        if !safe_file(&name) {
            return Err("Only flat lowercase PNG, GLB and manifest.json files are allowed".into());
        }
        regular(&entry.path())?;
        let size = entry.metadata().map_err(err)?.len();
        total += size;
        if total > EXPANDED || size > COMPRESSED {
            return Err("Pack byte budget exceeded".into());
        }
        if name.ends_with(".png") {
            let bytes = fs::read(entry.path()).map_err(err)?;
            let dimensions = png_info(&bytes)?;
            pixels += dimensions.0 as u64 * dimensions.1 as u64;
            if pixels > PIXELS {
                return Err("Total pixel budget exceeded".into());
            }
            pngs.insert(name, (dimensions, bytes));
        } else if name.ends_with(".glb") {
            models.insert(name, fs::read(entry.path()).map_err(err)?);
        }
    }
    let bytes = fs::read(dir.join("manifest.json")).map_err(err)?;
    if bytes.len() > 65536 {
        return Err("Manifest exceeds 64 KiB".into());
    }
    let raw: serde_json::Value = serde_json::from_slice(&bytes).map_err(err)?;
    let m: Manifest = serde_json::from_value(raw).map_err(err)?;
    if m.schema_version != 1
        || !safe_id(&m.id)
        || m.name.trim().is_empty()
        || m.name.len() > 100
        || m.license.trim().is_empty()
        || m.license.len() > 200
        || m.attribution.trim().is_empty()
        || m.attribution.len() > 1000
        || !["sprite", "glb"].contains(&m.kind.as_str())
        || !m
            .foot_anchor
            .iter()
            .all(|v| v.is_finite() && (0. ..=1.).contains(v))
    {
        return Err("Invalid sprite manifest or missing license/attribution".into());
    }
    let sheet = pngs.get(&m.sheet);
    if m.kind == "sprite"
        && (sheet.is_none()
            || !m.model.is_empty()
            || !models.is_empty()
            || !["pixelated", "smooth"].contains(&m.rendering.as_str()))
    {
        return Err("Invalid sprite fields".into());
    }
    if m.kind == "glb" && (!m.sheet.is_empty() || !m.rendering.is_empty() || models.len() != 1) {
        return Err("Invalid GLB fields".into());
    }
    let animations = if m.kind == "glb" {
        glb::validate(models.get(&m.model).ok_or("Missing model")?, &mut pixels)?
    } else {
        Vec::new()
    };
    let poster = pngs.get(&m.poster).ok_or("Missing poster")?;
    if !m.clips.contains_key("idle")
        || m.clips.is_empty()
        || m.clips.len() > 64
        || m.aliases.len() > 64
    {
        return Err("Sprite requires idle and at most 64 clips".into());
    }
    let mut frames = 0;
    for (name, clip) in &m.clips {
        if name.is_empty()
            || name.len() > 40
            || !name.bytes().all(|b| b.is_ascii_lowercase() || b == b'-')
        {
            return Err("Invalid clip key".into());
        }
        if let Clip::Model(c) = clip {
            if m.kind != "glb"
                || !animations.contains(&c.name)
                || !c.duration.is_finite()
                || c.duration <= 0.
                || c.duration > 600.
            {
                return Err("Invalid model clip".into());
            }
            continue;
        }
        let Clip::Sprite(clip) = clip else {
            unreachable!()
        };
        if m.kind != "sprite" {
            return Err("GLB cannot use sprite clips".into());
        }
        let sheet = sheet.ok_or("Missing sprite sheet")?;
        if name.is_empty()
            || name.len() > 40
            || !name.bytes().all(|b| b.is_ascii_lowercase() || b == b'-')
            || !clip.fps.is_finite()
            || !(1. ..=60.).contains(&clip.fps)
            || clip.frames.is_empty()
        {
            return Err("Invalid sprite clip".into());
        }
        frames += clip.frames.len();
        if frames > 1024 {
            return Err("Too many sprite frames".into());
        }
        for [x, y, w, h] in &clip.frames {
            if *w == 0
                || *h == 0
                || x.checked_add(*w).is_none_or(|right| right > sheet.0 .0)
                || y.checked_add(*h).is_none_or(|bottom| bottom > sheet.0 .1)
            {
                return Err("Sprite frame outside sheet".into());
            }
        }
    }
    for (name, target) in &m.aliases {
        if name.is_empty()
            || name.len() > 40
            || !name.bytes().all(|b| b.is_ascii_lowercase() || b == b'-')
            || !m.clips.contains_key(target)
        {
            return Err("Alias must target a real clip".into());
        }
    }
    let fallbacks = [
        "blink", "look", "walk", "jump", "perch", "drag", "sleep", "wake", "success", "error",
        "focus", "wave",
    ]
    .iter()
    .filter(|name| !m.clips.contains_key(**name) && !m.aliases.contains_key(**name))
    .map(|s| format!("{s} -> idle"))
    .collect();
    let url = |bytes: &[u8]| {
        format!(
            "data:image/png;base64,{}",
            base64::engine::general_purpose::STANDARD.encode(bytes)
        )
    };
    Ok(PackView {
        token,
        manifest: m.clone(),
        sheet_data_url: sheet.map(|s| url(&s.1)).unwrap_or_default(),
        model_data_url: models
            .get(&m.model)
            .map(|b| {
                format!(
                    "data:model/gltf-binary;base64,{}",
                    base64::engine::general_purpose::STANDARD.encode(b)
                )
            })
            .unwrap_or_default(),
        poster_data_url: url(&poster.1),
        fallbacks,
    })
}
fn extract(bytes: &[u8], destination: &Path) -> Result<(), String> {
    if bytes.len() as u64 > COMPRESSED {
        return Err("ZIP exceeds 8 MiB compressed budget".into());
    }
    let mut archive = zip::ZipArchive::new(Cursor::new(bytes)).map_err(err)?;
    if archive.len() > FILES {
        return Err("ZIP exceeds 64 files".into());
    }
    let mut names = HashSet::new();
    let mut declared = 0u64;
    for index in 0..archive.len() {
        let file = archive.by_index(index).map_err(err)?;
        let name = file.name();
        if !names.insert(name.to_lowercase()) {
            return Err("Duplicate ZIP file, including case collisions".into());
        }
        if !safe_file(name)
            || file.encrypted()
            || file.is_dir()
            || file.unix_mode().is_some_and(|m| m & 0o170000 == 0o120000)
        {
            return Err("Unsafe ZIP path, file type or extension".into());
        }
        if ![
            zip::CompressionMethod::Stored,
            zip::CompressionMethod::Deflated,
        ]
        .contains(&file.compression())
        {
            return Err("Unsupported ZIP decoder".into());
        }
        declared = declared
            .checked_add(file.size())
            .ok_or("ZIP size overflow")?;
        if declared > EXPANDED || file.size() > COMPRESSED {
            return Err("ZIP expanded budget exceeded".into());
        }
    }
    fs::create_dir(destination).map_err(err)?;
    let mut total = 0u64;
    for index in 0..archive.len() {
        let file = archive.by_index(index).map_err(err)?;
        let name = file.name().to_owned();
        let expected = file.size();
        let mut data = Vec::new();
        file.take(COMPRESSED + 1)
            .read_to_end(&mut data)
            .map_err(err)?;
        total += data.len() as u64;
        if data.len() as u64 != expected || data.len() as u64 > COMPRESSED || total > EXPANDED {
            return Err("ZIP expanded byte limit exceeded".into());
        }
        use std::io::Write;
        let mut out = fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(destination.join(name))
            .map_err(err)?;
        out.write_all(&data).map_err(err)?;
        out.sync_all().map_err(err)?;
    }
    Ok(())
}
fn only_settings(window: &WebviewWindow) -> Result<(), String> {
    if window.label() == "settings" {
        Ok(())
    } else {
        Err("Pack management requires settings".into())
    }
}
pub fn setup(app: &tauri::AppHandle, root: PathBuf) -> Result<(), String> {
    fs::create_dir_all(&root).map_err(err)?;
    if fs::symlink_metadata(&root)
        .map_err(err)?
        .file_type()
        .is_symlink()
    {
        return Err("Pack root must not be a symlink".into());
    }
    for entry in fs::read_dir(&root).map_err(err)? {
        let entry = entry.map_err(err)?;
        let name = entry.file_name().to_string_lossy().to_string();
        if name.starts_with(".stage-") && entry.file_type().map_err(err)?.is_dir() {
            let _ = fs::remove_dir_all(entry.path());
            continue;
        }
        if safe_id(&name) {
            if let Ok(view) = validate(&entry.path(), None) {
                if view.manifest.id == name {
                    ids().write().map_err(err)?.insert(name);
                }
            }
        }
    }
    app.manage(Mutex::new(Packages {
        root,
        staged: BTreeMap::new(),
    }));
    Ok(())
}
#[tauri::command]
pub async fn pack_import(
    window: WebviewWindow,
    app: tauri::AppHandle,
) -> Result<Option<PackView>, String> {
    only_settings(&window)?;
    let (tx, rx) = tokio::sync::oneshot::channel();
    app.dialog()
        .file()
        .add_filter("DeskBuddy pack", &["zip"])
        .pick_file(move |file| {
            let _ = tx.send(file);
        });
    let Some(file) = rx.await.map_err(err)? else {
        return Ok(None);
    };
    let path = file.into_path().map_err(err)?;
    let a = app.clone();
    tauri::async_runtime::spawn_blocking(move || stage_archive(&a, path))
        .await
        .map_err(err)?
}
pub(crate) fn stage_archive(
    a: &tauri::AppHandle,
    path: PathBuf,
) -> Result<Option<PackView>, String> {
    let size = fs::metadata(&path).map_err(err)?.len();
    if size > COMPRESSED {
        return Err("ZIP exceeds compressed budget".into());
    }
    let bytes = fs::read(path).map_err(err)?;
    let state = a.state::<Mutex<Packages>>();
    let mut p = state.lock().map_err(err)?;
    if p.staged.len() >= 3 {
        return Err("Discard a preview before importing another pack".into());
    }
    let token = format!(
        "stage-{}-{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos()
    );
    let dir = p.root.join(format!(".{token}"));
    let result = extract(&bytes, &dir).and_then(|_| validate(&dir, Some(token.clone())));
    match result {
        Ok(view) => {
            if p.root.join(&view.manifest.id).symlink_metadata().is_ok() {
                let _ = fs::remove_dir_all(&dir);
                return Err("Pack ID is already installed".into());
            }
            p.staged.insert(token, dir);
            Ok(Some(view))
        }
        Err(e) => {
            let _ = fs::remove_dir_all(dir);
            Err(e)
        }
    }
}
#[tauri::command]
pub fn pack_preview(
    window: WebviewWindow,
    app: tauri::AppHandle,
    token: String,
) -> Result<PackView, String> {
    only_settings(&window)?;
    let state = app.state::<Mutex<Packages>>();
    let p = state.lock().map_err(err)?;
    validate(
        p.staged.get(&token).ok_or("Unknown preview token")?,
        Some(token),
    )
}
fn install_directory(source: &Path, target: &Path) -> Result<(), String> {
    if target.symlink_metadata().is_ok() {
        return Err("Pack ID is already installed".into());
    }
    fs::rename(source, target).map_err(err)
}
#[tauri::command]
pub fn pack_install(
    window: WebviewWindow,
    app: tauri::AppHandle,
    token: String,
) -> Result<PackView, String> {
    only_settings(&window)?;
    let state = app.state::<Mutex<Packages>>();
    let mut p = state.lock().map_err(err)?;
    let dir = p.staged.get(&token).ok_or("Unknown preview token")?.clone();
    let view = validate(&dir, None)?;
    let target = p.root.join(&view.manifest.id);
    if target.symlink_metadata().is_ok() {
        return Err("Pack ID is already installed".into());
    }
    install_directory(&dir, &target)?;
    ids().write().map_err(err)?.insert(view.manifest.id.clone());
    p.staged.remove(&token);
    Ok(view)
}
#[tauri::command]
pub fn pack_discard(
    window: WebviewWindow,
    app: tauri::AppHandle,
    token: String,
) -> Result<(), String> {
    only_settings(&window)?;
    let state = app.state::<Mutex<Packages>>();
    let mut p = state.lock().map_err(err)?;
    if let Some(path) = p.staged.remove(&token) {
        fs::remove_dir_all(path).map_err(err)?;
    }
    Ok(())
}
#[tauri::command]
pub fn pack_list(window: WebviewWindow, app: tauri::AppHandle) -> Result<Vec<PackView>, String> {
    crate::core::state::authorize(window.label())?;
    let state = app.state::<Mutex<Packages>>();
    let p = state.lock().map_err(err)?;
    let registered = ids().read().map_err(err)?.clone();
    Ok(registered
        .iter()
        .filter_map(|id| validate(&p.root.join(id), None).ok())
        .collect())
}
#[tauri::command]
pub fn pack_get(
    window: WebviewWindow,
    app: tauri::AppHandle,
    id: String,
) -> Result<PackView, String> {
    crate::core::state::authorize(window.label())?;
    if !safe_id(&id) || !is_installed(&id) {
        return Err("Unknown installed pack".into());
    }
    let state = app.state::<Mutex<Packages>>();
    let p = state.lock().map_err(err)?;
    validate(&p.root.join(id), None)
}
#[tauri::command]
pub fn pack_uninstall(
    window: WebviewWindow,
    app: tauri::AppHandle,
    id: String,
) -> Result<(), String> {
    only_settings(&window)?;
    if !safe_id(&id) || !is_installed(&id) {
        return Err("Unknown installed pack".into());
    }
    let state = app.state::<Mutex<Packages>>();
    let p = state.lock().map_err(err)?;
    let settings = app.state::<Mutex<crate::core::state::Store>>();
    let snapshot = uninstall_directory(&p.root, &id, &mut *settings.lock().map_err(err)?)?;
    if let Some(snapshot) = snapshot {
        app.emit("state_changed", snapshot).map_err(err)?;
    }
    Ok(())
}

fn uninstall_directory(
    root: &Path,
    id: &str,
    store: &mut crate::core::state::Store,
) -> Result<Option<crate::core::state::Snapshot>, String> {
    let path = root.join(id);
    if fs::symlink_metadata(&path)
        .map_err(err)?
        .file_type()
        .is_symlink()
    {
        return Err("Refusing symlink pack directory".into());
    }
    let trash = root.join(format!(
        ".stage-remove-{}-{}",
        id,
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos()
    ));
    fs::rename(&path, &trash).map_err(err)?;
    let result = if store.settings.buddy_id == id {
        store
            .update(
                "settings",
                store.settings.revision,
                crate::core::state::SettingsPatch {
                    buddy_id: Some("owl".into()),
                    ..Default::default()
                },
            )
            .map(Some)
    } else {
        Ok(None)
    };
    let snapshot = match result {
        Ok(snapshot) => snapshot,
        Err(e) => {
            fs::rename(&trash, &path).map_err(err)?;
            return Err(e);
        }
    };
    ids().write().map_err(err)?.remove(id);
    // A failed final cleanup is retried by setup; the pack is already atomically removed.
    let _ = fs::remove_dir_all(trash);
    Ok(snapshot)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    fn temp() -> PathBuf {
        std::env::temp_dir().join(format!(
            "deskbuddy-pack-test-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ))
    }
    fn archive(files: Vec<(&str, Vec<u8>)>) -> Vec<u8> {
        let mut zip = zip::ZipWriter::new(Cursor::new(Vec::new()));
        for (name, data) in files {
            zip.start_file(
                name,
                zip::write::SimpleFileOptions::default()
                    .compression_method(zip::CompressionMethod::Stored),
            )
            .unwrap();
            zip.write_all(&data).unwrap();
        }
        zip.finish().unwrap().into_inner()
    }
    fn template() -> Vec<(&'static str, Vec<u8>)> {
        vec![
            (
                "manifest.json",
                include_bytes!("../../../packages/buddy-sdk/template/manifest.json").to_vec(),
            ),
            (
                "sheet.png",
                include_bytes!("../../../packages/buddy-sdk/template/sheet.png").to_vec(),
            ),
            (
                "poster.png",
                include_bytes!("../../../packages/buddy-sdk/template/poster.png").to_vec(),
            ),
        ]
    }
    #[test]
    fn import_validate_and_idle_fallback() {
        let path = temp();
        extract(&archive(template()), &path).unwrap();
        let view = validate(&path, Some("preview".into())).unwrap();
        assert_eq!(view.manifest.id, "community.example-pebble");
        assert!(view.fallbacks.contains(&"walk -> idle".into()));
        assert!(view.sheet_data_url.starts_with("data:image/png;base64,"));
        fs::remove_dir_all(path).unwrap();
    }
    #[test]
    fn offline_glb_install_select_uninstall_reverts_active_buddy() {
        let root = temp();
        fs::create_dir(&root).unwrap();
        let stage = root.join("preview");
        let files = vec![
            (
                "manifest.json",
                include_bytes!("../../../packages/buddy-sdk/template-glb/manifest.json").to_vec(),
            ),
            (
                "buddy.glb",
                include_bytes!("../../../packages/buddy-sdk/template-glb/buddy.glb").to_vec(),
            ),
            (
                "poster.png",
                include_bytes!("../../../packages/buddy-sdk/template-glb/poster.png").to_vec(),
            ),
        ];
        extract(&archive(files), &stage).unwrap();
        let view = validate(&stage, Some("preview".into())).unwrap();
        let id = view.manifest.id;
        assert!(view
            .model_data_url
            .starts_with("data:model/gltf-binary;base64,"));
        assert!(view.fallbacks.contains(&"walk -> idle".into()));
        install_directory(&stage, &root.join(&id)).unwrap();
        ids().write().unwrap().insert(id.clone());
        assert!(install_directory(&stage, &root.join(&id)).is_err());
        let mut store = crate::core::state::Store::load(root.join("settings.json"));
        store
            .update(
                "settings",
                store.settings.revision,
                crate::core::state::SettingsPatch {
                    buddy_id: Some(id.clone()),
                    ..Default::default()
                },
            )
            .unwrap();
        assert_eq!(store.settings.buddy_id, id);
        let snapshot = uninstall_directory(&root, &id, &mut store).unwrap();
        assert!(snapshot.is_some());
        assert_eq!(store.settings.buddy_id, "owl");
        assert_eq!(
            crate::core::state::Store::load(root.join("settings.json"))
                .settings
                .buddy_id,
            "owl"
        );
        assert!(!root.join(&id).exists());
        assert!(!is_installed(&id));
        fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn corrupt_zip_and_traversal_rejected() {
        for bytes in [
            b"bad zip".to_vec(),
            archive(vec![("../escape.png", vec![])]),
            archive(vec![("/absolute.png", vec![])]),
            archive(vec![("C:drive.png", vec![])]),
            archive(vec![("evil.js", vec![])]),
        ] {
            let path = temp();
            assert!(extract(&bytes, &path).is_err());
            assert!(!path.exists());
        }
    }
    #[test]
    fn case_duplicate_rejected() {
        let path = temp();
        assert!(extract(
            &archive(vec![("sheet.png", vec![]), ("Sheet.png", vec![])]),
            &path
        )
        .is_err());
        assert!(!path.exists());
    }
    #[test]
    fn missing_license_and_builtin_id_rejected() {
        for field in ["license", "id"] {
            let mut files = template();
            let mut json: serde_json::Value = serde_json::from_slice(&files[0].1).unwrap();
            json[field] = serde_json::json!(if field == "id" { "owl" } else { "" });
            files[0].1 = serde_json::to_vec(&json).unwrap();
            let path = temp();
            extract(&archive(files), &path).unwrap();
            assert!(validate(&path, None).is_err());
            fs::remove_dir_all(path).unwrap();
        }
    }
    #[test]
    fn invalid_frame_and_corrupt_texture_rejected() {
        let mut files = template();
        let mut json: serde_json::Value = serde_json::from_slice(&files[0].1).unwrap();
        json["clips"]["idle"]["frames"] = serde_json::json!([[0, 0, 2048, 2048]]);
        files[0].1 = serde_json::to_vec(&json).unwrap();
        let path = temp();
        extract(&archive(files), &path).unwrap();
        assert!(validate(&path, None).is_err());
        fs::remove_dir_all(&path).unwrap();
        let mut files = template();
        files[1].1 = vec![1, 2, 3];
        extract(&archive(files), &path).unwrap();
        assert!(validate(&path, None).is_err());
        fs::remove_dir_all(path).unwrap();
    }
    #[cfg(unix)]
    #[test]
    fn local_symlinks_rejected() {
        let path = temp();
        extract(&archive(template()), &path).unwrap();
        fs::remove_file(path.join("poster.png")).unwrap();
        std::os::unix::fs::symlink(path.join("sheet.png"), path.join("poster.png")).unwrap();
        assert!(validate(&path, None).is_err());
        fs::remove_dir_all(path).unwrap();
    }
}

#[cfg(test)]
mod install_tests {
    use super::*;
    #[test]
    fn atomic_install_refuses_duplicate_and_allowlist_is_explicit() {
        let root =
            std::env::temp_dir().join(format!("deskbuddy-install-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        fs::create_dir_all(root.join("stage-a")).unwrap();
        fs::create_dir_all(root.join("stage-b")).unwrap();
        let id = "test.install-allowlist";
        let target = root.join(id);
        install_directory(&root.join("stage-a"), &target).unwrap();
        assert!(install_directory(&root.join("stage-b"), &target).is_err());
        let settings = crate::core::state::SettingsV1 {
            buddy_id: id.into(),
            ..Default::default()
        };
        assert!(settings.validate().is_err());
        ids().write().unwrap().insert(id.into());
        assert!(settings.validate().is_ok());
        ids().write().unwrap().remove(id);
        assert!(settings.validate().is_err());
        fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn zip_symlink_is_rejected_before_extraction() {
        let mut writer = zip::ZipWriter::new(Cursor::new(Vec::new()));
        writer
            .add_symlink(
                "poster.png",
                "/tmp/secret",
                zip::write::SimpleFileOptions::default(),
            )
            .unwrap();
        let bytes = writer.finish().unwrap().into_inner();
        let target =
            std::env::temp_dir().join(format!("deskbuddy-link-test-{}", std::process::id()));
        assert!(extract(&bytes, &target).is_err());
        assert!(!target.exists());
    }
}
