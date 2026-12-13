use tauri::WebviewWindow;
#[cfg(target_os = "macos")]
mod macos;
#[cfg(target_os = "windows")]
mod windows;
#[derive(Clone, Copy, Debug, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RectPx {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}
pub trait DesktopAdapter {
    fn configure(window: &WebviewWindow) -> Result<(), String>;
    fn work_area(window: &WebviewWindow) -> Option<RectPx>;
    fn active_window(window: &WebviewWindow) -> Option<RectPx>;
}
#[cfg(target_os = "macos")]
pub use macos::MacDesktop as NativeDesktop;
#[cfg(target_os = "windows")]
pub use windows::WindowsDesktop as NativeDesktop;
pub fn monitor_area(window: &WebviewWindow) -> Option<RectPx> {
    let m = window
        .current_monitor()
        .ok()
        .flatten()
        .or_else(|| window.primary_monitor().ok().flatten())?;
    let r = m.work_area();
    Some(RectPx {
        x: r.position.x as f64,
        y: r.position.y as f64,
        width: r.size.width as f64,
        height: r.size.height as f64,
    })
}
#[cfg(target_os = "macos")]
pub fn left_button_down() -> bool {
    extern "C" {
        fn CGEventSourceButtonState(state: i32, button: u32) -> bool;
    }
    unsafe { CGEventSourceButtonState(1, 0) }
}
#[cfg(target_os = "windows")]
pub fn left_button_down() -> bool {
    unsafe { ::windows::Win32::UI::Input::KeyboardAndMouse::GetAsyncKeyState(1) < 0 }
}

// Aggregate elapsed time only: no event tap, key contents, hooks or input logs.
#[cfg(target_os = "macos")]
pub fn idle_seconds() -> Option<f64> {
    extern "C" {
        fn CGEventSourceSecondsSinceLastEventType(state: i32, kind: u32) -> f64;
    }
    let seconds = unsafe { CGEventSourceSecondsSinceLastEventType(1, u32::MAX) };
    (seconds.is_finite() && seconds >= 0.).then_some(seconds)
}
#[cfg(target_os = "windows")]
pub fn idle_seconds() -> Option<f64> {
    use ::windows::Win32::UI::Input::KeyboardAndMouse::{GetLastInputInfo, LASTINPUTINFO};
    #[link(name = "kernel32")]
    extern "system" {
        fn GetTickCount() -> u32;
    }
    let mut info = LASTINPUTINFO {
        cbSize: std::mem::size_of::<LASTINPUTINFO>() as u32,
        dwTime: 0,
    };
    unsafe {
        GetLastInputInfo(&mut info)
            .as_bool()
            .then(|| GetTickCount().wrapping_sub(info.dwTime) as f64 / 1000.)
    }
}
