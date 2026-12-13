use super::{DesktopAdapter, RectPx};
use objc2::MainThreadMarker;
use objc2_app_kit::{NSScreen, NSWindow, NSWindowCollectionBehavior, NSWorkspace};
use std::ffi::c_void;
use tauri::WebviewWindow;
pub struct MacDesktop;
impl DesktopAdapter for MacDesktop {
    fn configure(window: &WebviewWindow) -> Result<(), String> {
        // All callers run on Tauri's event thread. The pointer is borrowed only while
        // the live WebviewWindow owns its NSWindow; it never escapes this function.
        let _mtm = MainThreadMarker::new().ok_or("AppKit requires main thread")?;
        let ptr = window.ns_window().map_err(|e| e.to_string())?;
        unsafe {
            let native = &*(ptr as *const NSWindow);
            native.setCollectionBehavior(
                NSWindowCollectionBehavior::CanJoinAllSpaces
                    | NSWindowCollectionBehavior::IgnoresCycle,
            );
            native.setHidesOnDeactivate(false);
        }
        Ok(())
    }
    fn work_area(window: &WebviewWindow) -> Option<RectPx> {
        let mtm = MainThreadMarker::new()?;
        let ptr = window.ns_window().ok()?;
        // NSScreen's origin is bottom-left; translate relative to the selected screen,
        // then apply its scale once to offsets and dimensions (desktop origin stays native).
        let native = unsafe { &*(ptr as *const NSWindow) };
        let screen = native.screen().or_else(|| NSScreen::mainScreen(mtm))?;
        let frame = screen.frame();
        let visible = screen.visibleFrame();
        let monitor = window.current_monitor().ok().flatten()?;
        let scale = monitor.scale_factor();
        let origin = monitor.position();
        Some(RectPx {
            x: origin.x as f64 + (visible.origin.x - frame.origin.x) * scale,
            y: origin.y as f64
                + (frame.origin.y + frame.size.height - visible.origin.y - visible.size.height)
                    * scale,
            width: visible.size.width * scale,
            height: visible.size.height * scale,
        })
    }
    fn active_window(window: &WebviewWindow) -> Option<RectPx> {
        let _mtm = MainThreadMarker::new()?;
        // Never request permission here. This function is called only after opt-in;
        // untrusted AX access produces a safe work-area anchor without prompting.
        if !unsafe { AXIsProcessTrusted() } {
            return None;
        }
        let app = NSWorkspace::sharedWorkspace().frontmostApplication()?;
        let pid = app.processIdentifier();
        if pid == std::process::id() as i32 {
            return None;
        }
        unsafe {
            let application = Owned(AXUIElementCreateApplication(pid));
            let focused = attribute(application.0, "AXFocusedWindow")?;
            let position = attribute(focused.0, "AXPosition")?;
            let size = attribute(focused.0, "AXSize")?;
            let mut p = Point { x: 0., y: 0. };
            let mut s = Point { x: 0., y: 0. };
            if !AXValueGetValue(position.0, 1, &mut p as *mut _ as *mut c_void)
                || !AXValueGetValue(size.0, 2, &mut s as *mut _ as *mut c_void)
            {
                return None;
            }
            let monitor = window.current_monitor().ok().flatten()?;
            let scale = monitor.scale_factor();
            // AX uses top-left global logical coordinates; convert per screen, including
            // nonzero and negative screen origins, rather than multiplying origin twice.
            let ptr = window.ns_window().ok()?;
            let screen = (&*(ptr as *const NSWindow)).screen()?;
            let screens = NSScreen::screens(_mtm);
            let primary = screens.firstObject()?;
            let f = screen.frame();
            let top = primary.frame().size.height - f.origin.y - f.size.height;
            // AX coordinates from another display cannot use this display's scale.
            // Fall back to the current work-area anchor until a matched target is available.
            let center_x = p.x + s.x / 2.;
            let center_y = p.y + s.y / 2.;
            if center_x < f.origin.x
                || center_x >= f.origin.x + f.size.width
                || center_y < top
                || center_y >= top + f.size.height
            {
                return None;
            }
            let origin = monitor.position();
            Some(RectPx {
                x: origin.x as f64 + (p.x - f.origin.x) * scale,
                y: origin.y as f64 + (p.y - top) * scale,
                width: s.x * scale,
                height: s.y * scale,
            })
        }
    }
}
#[repr(C)]
struct Point {
    x: f64,
    y: f64,
}
struct Owned(*const c_void);
impl Drop for Owned {
    fn drop(&mut self) {
        if !self.0.is_null() {
            unsafe { CFRelease(self.0) }
        }
    }
}
// AX Copy/Create functions return +1 objects. Every successful acquisition is
// owned by Owned; only position/size are read, never titles or document content.
unsafe fn attribute(element: *const c_void, name: &str) -> Option<Owned> {
    let key = Owned(CFStringCreateWithBytes(
        std::ptr::null(),
        name.as_ptr(),
        name.len() as isize,
        0x08000100,
        false,
    ));
    let mut value = std::ptr::null();
    if AXUIElementCopyAttributeValue(element, key.0, &mut value) == 0 && !value.is_null() {
        Some(Owned(value))
    } else {
        None
    }
}
#[link(name = "ApplicationServices", kind = "framework")]
extern "C" {
    fn AXIsProcessTrusted() -> bool;
    fn AXUIElementCreateApplication(pid: i32) -> *const c_void;
    fn AXUIElementCopyAttributeValue(
        element: *const c_void,
        attribute: *const c_void,
        value: *mut *const c_void,
    ) -> i32;
    fn AXValueGetValue(value: *const c_void, kind: u32, result: *mut c_void) -> bool;
}
#[link(name = "CoreFoundation", kind = "framework")]
extern "C" {
    fn CFRelease(value: *const c_void);
    fn CFStringCreateWithBytes(
        allocator: *const c_void,
        bytes: *const u8,
        length: isize,
        encoding: u32,
        external: bool,
    ) -> *const c_void;
}
