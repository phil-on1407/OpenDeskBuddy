use super::{DesktopAdapter, RectPx};
use tauri::WebviewWindow;
use windows::Win32::{
    Foundation::RECT,
    Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED, DWMWA_EXTENDED_FRAME_BOUNDS},
    UI::WindowsAndMessaging::*,
};
pub struct WindowsDesktop;
impl DesktopAdapter for WindowsDesktop {
    fn configure(window: &WebviewWindow) -> Result<(), String> {
        let hwnd = window.hwnd().map_err(|e| e.to_string())?;
        // HWND is obtained from a live Tauri window on the UI thread. Preserve existing
        // extended styles; this path is never used for settings or chat windows.
        unsafe {
            let style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
            SetWindowLongPtrW(
                hwnd,
                GWL_EXSTYLE,
                (style | WS_EX_NOACTIVATE.0 as isize | WS_EX_TOOLWINDOW.0 as isize)
                    & !(WS_EX_APPWINDOW.0 as isize),
            );
            let _ = ShowWindow(hwnd, SW_SHOWNOACTIVATE);
        }
        Ok(())
    }
    fn work_area(window: &WebviewWindow) -> Option<RectPx> {
        super::monitor_area(window)
    }
    fn active_window(window: &WebviewWindow) -> Option<RectPx> {
        unsafe {
            let hwnd = GetForegroundWindow();
            if hwnd.is_invalid()
                || !IsWindow(Some(hwnd)).as_bool()
                || IsIconic(hwnd).as_bool()
                || hwnd == GetDesktopWindow()
                || hwnd == GetShellWindow()
            {
                return None;
            }
            let mut pid = 0;
            GetWindowThreadProcessId(hwnd, Some(&mut pid));
            if pid == std::process::id() {
                return None;
            }
            let mut cloaked = 0u32;
            if DwmGetWindowAttribute(hwnd, DWMWA_CLOAKED, &mut cloaked as *mut _ as *mut _, 4)
                .is_err()
                || cloaked != 0
            {
                return None;
            }
            let mut rect = RECT::default();
            DwmGetWindowAttribute(
                hwnd,
                DWMWA_EXTENDED_FRAME_BOUNDS,
                &mut rect as *mut _ as *mut _,
                std::mem::size_of::<RECT>() as u32,
            )
            .ok()?;
            let r = RectPx {
                x: rect.left as f64,
                y: rect.top as f64,
                width: (rect.right - rect.left) as f64,
                height: (rect.bottom - rect.top) as f64,
            };
            let monitor = window
                .monitor_from_point(r.x + r.width / 2., r.y + r.height / 2.)
                .ok()
                .flatten()?;
            let origin = monitor.position();
            let size = monitor.size();
            if r.x <= origin.x as f64
                && r.y <= origin.y as f64
                && r.x + r.width >= origin.x as f64 + size.width as f64
                && r.y + r.height >= origin.y as f64 + size.height as f64
            {
                return None;
            }
            Some(r)
        }
    }
}
