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

        // Ocupa 100% da largura do monitor principal no topo (mantendo click-through nas áreas transparentes)
        // para que o tentáculo de abertura sempre comece exatamente na borda esquerda real da tela
        // independentemente da resolução do monitor.
        let target_h = (390.0 * scale) as u32;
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
pub fn apply_tool_window_style(_window: &WebviewWindow) {}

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
}

#[cfg(target_os = "macos")]
#[link(name = "CoreFoundation", kind = "framework")]
extern "C" {
    fn CFRelease(cf: *const std::ffi::c_void);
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

#[cfg(not(windows))]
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
pub fn is_right_button_down() -> bool {
    false
}
