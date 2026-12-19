use tauri::WebviewWindow;

#[cfg(windows)]
use windows::Win32::Foundation::{BOOL, HWND, LPARAM, POINT};
#[cfg(windows)]
use windows::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_RBUTTON};
#[cfg(windows)]
use windows::Win32::UI::WindowsAndMessaging::{
    BringWindowToTop, EnumWindows, GetCursorPos, GetForegroundWindow, GetWindowLongPtrW,
    GetWindowTextLengthW, GetWindowTextW, IsIconic, IsWindowVisible, SetForegroundWindow,
    SetWindowLongPtrW, SetWindowPos, ShowWindow, GWL_EXSTYLE, SWP_FRAMECHANGED, SWP_NOACTIVATE,
    SWP_NOMOVE, SWP_NOSIZE, SWP_NOZORDER, SW_HIDE, SW_RESTORE, SW_SHOWNOACTIVATE, WS_EX_APPWINDOW,
    WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW,
};

pub fn position_top_center(window: &WebviewWindow) {
    if let Ok(Some(monitor)) = window.primary_monitor() {
        let mon_pos = monitor.position();
        let mon_size = monitor.size();
        let scale = monitor.scale_factor();

        // Ocupa 100% da largura e até 86% da altura do monitor principal (mantendo click-through nas áreas transparentes)
        // para que o tentáculo comece na borda esquerda e a pílula expandida possa crescer até 75% da tela sem cortes.
        let target_h = ((mon_size.height as f64) * 0.86)
            .max(640.0 * scale)
            .min(mon_size.height as f64) as u32;
        let _ = window.set_size(tauri::PhysicalSize::new(mon_size.width, target_h));
        let _ = window.set_position(tauri::PhysicalPosition::new(mon_pos.x, mon_pos.y));
    }
}

#[cfg(windows)]
pub fn apply_tool_window_style(window: &WebviewWindow) {
    if let Ok(hwnd_raw) = window.hwnd() {
        let hwnd = HWND(hwnd_raw.0);
        unsafe {
            let ex_style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
            let new_style = (ex_style & !(WS_EX_APPWINDOW.0 as isize))
                | (WS_EX_TOOLWINDOW.0 as isize)
                | (WS_EX_NOACTIVATE.0 as isize);
            SetWindowLongPtrW(hwnd, GWL_EXSTYLE, new_style);
            let _ = SetWindowPos(
                hwnd,
                HWND::default(),
                0,
                0,
                0,
                0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED,
            );
        }
    }
}

#[cfg(not(windows))]
pub fn apply_tool_window_style(window: &WebviewWindow) {
    // Mantém a ilha flutuando em todos os Spaces/telas cheias do macOS sem trocar de área de trabalho
    let _ = window.set_visible_on_all_workspaces(true);

    #[cfg(target_os = "macos")]
    {
        if let Ok(ns_win) = window.ns_window() {
            let ns_win_ptr = ns_win as *mut std::ffi::c_void;
            if !ns_win_ptr.is_null() {
                unsafe {
                    let _pool = AutoreleasePool::new();
                    let sel_accepts_mouse_moved = sel_registerName(
                        b"setAcceptsMouseMovedEvents:\0".as_ptr() as *const std::ffi::c_char,
                    );
                    let sel_hides_on_deactivate = sel_registerName(
                        b"setHidesOnDeactivate:\0".as_ptr() as *const std::ffi::c_char,
                    );
                    let msg_send_bool: unsafe extern "C" fn(
                        *mut std::ffi::c_void,
                        *const std::ffi::c_void,
                        i8,
                    ) = std::mem::transmute(objc_msgSend as *const ());

                    // Permite rastrear movimento do mouse sem precisar clicar antes na janela
                    msg_send_bool(ns_win_ptr, sel_accepts_mouse_moved, 1);
                    // Garante que a ilha não suma quando outro aplicativo estiver em foco
                    msg_send_bool(ns_win_ptr, sel_hides_on_deactivate, 0);
                }
            }
        }
    }
}

#[cfg(windows)]
pub fn set_no_activate(window: &WebviewWindow, no_activate: bool) {
    if let Ok(hwnd_raw) = window.hwnd() {
        let hwnd = HWND(hwnd_raw.0);
        unsafe {
            let ex_style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
            let new_style = if no_activate {
                ex_style | (WS_EX_NOACTIVATE.0 as isize)
            } else {
                ex_style & !(WS_EX_NOACTIVATE.0 as isize)
            };
            if new_style != ex_style {
                SetWindowLongPtrW(hwnd, GWL_EXSTYLE, new_style);
            }
        }
    }
}

#[cfg(not(windows))]
pub fn set_no_activate(_window: &WebviewWindow, _no_activate: bool) {}

#[cfg(windows)]
pub fn get_cursor_pos() -> Option<(i32, i32)> {
    let mut pt = POINT::default();
    unsafe {
        if GetCursorPos(&mut pt).is_ok() {
            Some((pt.x, pt.y))
        } else {
            None
        }
    }
}

#[cfg(target_os = "macos")]
#[repr(C)]
#[derive(Clone, Copy)]
struct CGPoint {
    x: f64,
    y: f64,
}

#[cfg(target_os = "macos")]
#[link(name = "CoreGraphics", kind = "framework")]
extern "C" {
    fn CGEventCreate(source: *const std::ffi::c_void) -> *mut std::ffi::c_void;
    fn CGEventGetLocation(event: *const std::ffi::c_void) -> CGPoint;
    fn CGPreflightScreenCaptureAccess() -> bool;
    fn CGRequestScreenCaptureAccess() -> bool;
}

#[cfg(target_os = "macos")]
#[link(name = "CoreFoundation", kind = "framework")]
extern "C" {
    fn CFRelease(cf: *const std::ffi::c_void);
}

#[cfg(target_os = "macos")]
#[link(name = "AppKit", kind = "framework")]
extern "C" {}

#[cfg(target_os = "macos")]
#[link(name = "objc")]
extern "C" {
    fn objc_getClass(name: *const std::ffi::c_char) -> *mut std::ffi::c_void;
    fn sel_registerName(name: *const std::ffi::c_char) -> *const std::ffi::c_void;
    fn objc_msgSend();
    fn objc_autoreleasePoolPush() -> *mut std::ffi::c_void;
    fn objc_autoreleasePoolPop(pool: *mut std::ffi::c_void);
}

#[cfg(target_os = "macos")]
struct AutoreleasePool(*mut std::ffi::c_void);

#[cfg(target_os = "macos")]
impl AutoreleasePool {
    unsafe fn new() -> Self {
        Self(objc_autoreleasePoolPush())
    }
}

#[cfg(target_os = "macos")]
impl Drop for AutoreleasePool {
    fn drop(&mut self) {
        if !self.0.is_null() {
            unsafe {
                objc_autoreleasePoolPop(self.0);
            }
        }
    }
}

#[cfg(target_os = "macos")]
unsafe fn nsstring_to_string(
    ns_str: *mut std::ffi::c_void,
    sel_utf8: *const std::ffi::c_void,
    msg_send_cstr: unsafe extern "C" fn(
        *mut std::ffi::c_void,
        *const std::ffi::c_void,
    ) -> *const std::ffi::c_char,
) -> Option<String> {
    if ns_str.is_null() {
        return None;
    }
    let c_ptr = msg_send_cstr(ns_str, sel_utf8);
    if c_ptr.is_null() {
        return None;
    }
    Some(
        std::ffi::CStr::from_ptr(c_ptr)
            .to_string_lossy()
            .into_owned(),
    )
}

#[cfg(target_os = "macos")]
fn is_antigravity_app_identity(name: Option<&str>, bundle_id: Option<&str>) -> bool {
    let combined = format!("{} {}", name.unwrap_or(""), bundle_id.unwrap_or("")).to_lowercase();
    combined.contains("antigravity")
        && !combined.contains("tentacle")
        && !combined.contains("dynamic island")
        && !combined.contains("dynamic-island")
        && !combined.contains("antigravity-island")
}

#[cfg(target_os = "macos")]
pub fn get_cursor_pos_scaled(scale: f64) -> Option<(i32, i32)> {
    unsafe {
        let ev = CGEventCreate(std::ptr::null());
        if ev.is_null() {
            return None;
        }
        let pt = CGEventGetLocation(ev);
        CFRelease(ev);
        Some(((pt.x * scale) as i32, (pt.y * scale) as i32))
    }
}

#[cfg(windows)]
pub fn get_cursor_pos_scaled(_scale: f64) -> Option<(i32, i32)> {
    get_cursor_pos()
}

#[cfg(not(any(windows, target_os = "macos")))]
pub fn get_cursor_pos_scaled(_scale: f64) -> Option<(i32, i32)> {
    None
}

#[cfg(not(windows))]
#[allow(dead_code)]
pub fn get_cursor_pos() -> Option<(i32, i32)> {
    #[cfg(target_os = "macos")]
    {
        return get_cursor_pos_scaled(1.0);
    }
    #[cfg(not(target_os = "macos"))]
    {
        None
    }
}

#[cfg(windows)]
struct FindWindowState {
    target: Option<HWND>,
}

#[cfg(windows)]
unsafe extern "system" fn enum_window_proc(hwnd: HWND, lparam: LPARAM) -> BOOL {
    if !IsWindowVisible(hwnd).as_bool() {
        return BOOL(1);
    }
    let len = GetWindowTextLengthW(hwnd);
    if len <= 0 {
        return BOOL(1);
    }
    let mut buf = vec![0u16; (len + 1) as usize];
    let copied = GetWindowTextW(hwnd, &mut buf);
    if copied <= 0 {
        return BOOL(1);
    }
    let title = String::from_utf16_lossy(&buf[..copied as usize]);
    let lower = title.to_lowercase();
    if lower.contains("antigravity") && !lower.contains("dynamic island") {
        let state = &mut *(lparam.0 as *mut FindWindowState);
        state.target = Some(hwnd);
        return BOOL(0);
    }
    BOOL(1)
}

#[cfg(windows)]
pub fn focus_antigravity_window() -> bool {
    let mut state = FindWindowState { target: None };
    unsafe {
        let _ = EnumWindows(
            Some(enum_window_proc),
            LPARAM(&mut state as *mut FindWindowState as isize),
        );
        if let Some(hwnd) = state.target {
            if IsIconic(hwnd).as_bool() {
                let _ = ShowWindow(hwnd, SW_RESTORE);
            }
            let _ = BringWindowToTop(hwnd);
            let _ = SetForegroundWindow(hwnd);
            return true;
        }
    }
    false
}

#[cfg(target_os = "macos")]
pub fn focus_antigravity_window() -> bool {
    std::process::Command::new("open")
        .args(["-a", "Antigravity"])
        .status()
        .map(|s| s.success())
        .unwrap_or(false)
}

#[cfg(not(any(windows, target_os = "macos")))]
pub fn focus_antigravity_window() -> bool {
    false
}

#[cfg(windows)]
pub fn is_antigravity_foreground() -> bool {
    unsafe {
        let hwnd = GetForegroundWindow();
        if hwnd.0.is_null() {
            return false;
        }
        let len = GetWindowTextLengthW(hwnd);
        if len <= 0 {
            return false;
        }
        let mut buf = vec![0u16; (len + 1) as usize];
        let copied = GetWindowTextW(hwnd, &mut buf);
        if copied <= 0 {
            return false;
        }
        let title = String::from_utf16_lossy(&buf[..copied as usize]).to_lowercase();
        title.contains("antigravity") && !title.contains("dynamic island")
    }
}

#[cfg(target_os = "macos")]
pub fn is_antigravity_foreground() -> bool {
    unsafe {
        let _pool = AutoreleasePool::new();

        let cls = objc_getClass(b"NSWorkspace\0".as_ptr() as *const std::ffi::c_char);
        if cls.is_null() {
            return false;
        }

        let sel_shared = sel_registerName(b"sharedWorkspace\0".as_ptr() as *const std::ffi::c_char);
        let sel_frontmost =
            sel_registerName(b"frontmostApplication\0".as_ptr() as *const std::ffi::c_char);
        let sel_pid = sel_registerName(b"processIdentifier\0".as_ptr() as *const std::ffi::c_char);
        let sel_localized_name =
            sel_registerName(b"localizedName\0".as_ptr() as *const std::ffi::c_char);
        let sel_bundle_id =
            sel_registerName(b"bundleIdentifier\0".as_ptr() as *const std::ffi::c_char);
        let sel_utf8 = sel_registerName(b"UTF8String\0".as_ptr() as *const std::ffi::c_char);

        let msg_send_id: unsafe extern "C" fn(
            *mut std::ffi::c_void,
            *const std::ffi::c_void,
        ) -> *mut std::ffi::c_void = std::mem::transmute(objc_msgSend as *const ());

        let msg_send_i32: unsafe extern "C" fn(
            *mut std::ffi::c_void,
            *const std::ffi::c_void,
        ) -> i32 = std::mem::transmute(objc_msgSend as *const ());

        let msg_send_cstr: unsafe extern "C" fn(
            *mut std::ffi::c_void,
            *const std::ffi::c_void,
        ) -> *const std::ffi::c_char = std::mem::transmute(objc_msgSend as *const ());

        let workspace = msg_send_id(cls, sel_shared);
        if workspace.is_null() {
            return false;
        }

        let front_app = msg_send_id(workspace, sel_frontmost);
        if front_app.is_null() {
            return false;
        }

        let pid = msg_send_i32(front_app, sel_pid);
        if pid == std::process::id() as i32 {
            return false;
        }

        let name_ns = msg_send_id(front_app, sel_localized_name);
        let bundle_ns = msg_send_id(front_app, sel_bundle_id);

        let name = nsstring_to_string(name_ns, sel_utf8, msg_send_cstr);
        let bundle_id = nsstring_to_string(bundle_ns, sel_utf8, msg_send_cstr);

        is_antigravity_app_identity(name.as_deref(), bundle_id.as_deref())
    }
}

#[cfg(not(any(windows, target_os = "macos")))]
pub fn is_antigravity_foreground() -> bool {
    false
}

#[cfg(windows)]
pub fn set_window_visible_no_focus(window: &WebviewWindow, visible: bool) {
    if let Ok(hwnd_raw) = window.hwnd() {
        let hwnd = HWND(hwnd_raw.0);
        unsafe {
            let cmd = if visible { SW_SHOWNOACTIVATE } else { SW_HIDE };
            let _ = ShowWindow(hwnd, cmd);
        }
    }
}

#[cfg(not(windows))]
pub fn set_window_visible_no_focus(window: &WebviewWindow, visible: bool) {
    if visible {
        let _ = window.show();
    } else {
        let _ = window.hide();
    }
}

#[cfg(windows)]
pub fn is_right_button_down() -> bool {
    unsafe { (GetAsyncKeyState(VK_RBUTTON.0 as i32) as u16 & 0x8000) != 0 }
}

#[cfg(not(windows))]
#[allow(dead_code)]
pub fn is_right_button_down() -> bool {
    false
}

#[cfg(target_os = "macos")]
#[allow(dead_code)]
pub fn check_screen_recording_permission() -> bool {
    unsafe { CGPreflightScreenCaptureAccess() }
}

#[cfg(not(target_os = "macos"))]
#[allow(dead_code)]
pub fn check_screen_recording_permission() -> bool {
    true
}

#[cfg(target_os = "macos")]
#[allow(dead_code)]
pub fn request_screen_recording_permission() -> bool {
    unsafe { CGRequestScreenCaptureAccess() }
}

#[cfg(not(target_os = "macos"))]
#[allow(dead_code)]
pub fn request_screen_recording_permission() -> bool {
    true
}

#[cfg(target_os = "macos")]
#[allow(dead_code)]
pub fn open_screen_recording_settings() {
    let _ = std::process::Command::new("open")
        .arg("x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture")
        .spawn();
}

#[cfg(not(target_os = "macos"))]
#[allow(dead_code)]
pub fn open_screen_recording_settings() {}

#[allow(dead_code)]
pub fn start_native_drag(window: &WebviewWindow) {
    let _ = window.set_ignore_cursor_events(false);
    let _ = window.start_dragging();
}

#[cfg(all(test, target_os = "macos"))]
mod tests {
    use super::*;

    #[test]
    fn antigravity_identity_matching() {
        assert!(is_antigravity_app_identity(Some("Antigravity"), Some("com.google.antigravity")));
        assert!(is_antigravity_app_identity(Some("Antigravity"), None));
        assert!(is_antigravity_app_identity(None, Some("com.google.Antigravity")));

        assert!(!is_antigravity_app_identity(
            Some("Tentacle"),
            Some("com.tentacle.antigravity-island")
        ));
        assert!(!is_antigravity_app_identity(
            Some("Antigravity Dynamic Island"),
            None
        ));
        assert!(!is_antigravity_app_identity(
            Some("antigravity-dynamic-island"),
            None
        ));
        assert!(!is_antigravity_app_identity(Some("Safari"), Some("com.apple.Safari")));
        assert!(!is_antigravity_app_identity(None, None));
    }

    #[test]
    fn macos_ffi_smoke_tests() {
        // Verify ObjC FFI works on both main and background threads without crashing
        let _ = is_antigravity_foreground();
        let bg = std::thread::spawn(|| is_antigravity_foreground())
            .join()
            .expect("background thread should not panic");
        let _ = bg;

        // Verify CoreGraphics CGPreflightScreenCaptureAccess links and runs cleanly
        let _ = check_screen_recording_permission();
    }
}
