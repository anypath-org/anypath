//! Global hotkeys while a menu of AnyPath itself is open, such as the one of
//! its menu bar icon. macOS puts the press into the event queue, but the loop
//! that tracks an open menu leaves it there and the hotkey does nothing
//! (scripts/macos-hotkeys.test.sh runs this file on real macOS).
use std::ffi::{c_char, c_void};

#[repr(C)]
struct EventTypeSpec {
    class: u32,
    kind: u32,
}
type Timer = extern "C" fn(*const c_void, *mut c_void);

#[link(name = "Carbon", kind = "framework")]
unsafe extern "C" {
    fn GetApplicationEventTarget() -> *mut c_void;
    fn ReceiveNextEvent(
        count: usize,
        kinds: *const EventTypeSpec,
        timeout: f64,
        pull: u8,
        event: *mut *mut c_void,
    ) -> i32;
    fn SendEventToEventTarget(event: *mut c_void, target: *mut c_void) -> i32;
    fn ReleaseEvent(event: *mut c_void);
}
#[link(name = "CoreFoundation", kind = "framework")]
unsafe extern "C" {
    fn CFStringCreateWithCString(
        allocator: *const c_void,
        text: *const c_char,
        encoding: u32,
    ) -> *const c_void;
    fn CFAbsoluteTimeGetCurrent() -> f64;
    fn CFRunLoopGetMain() -> *const c_void;
    fn CFRunLoopTimerCreate(
        allocator: *const c_void,
        first: f64,
        interval: f64,
        flags: usize,
        order: isize,
        callback: Timer,
        context: *mut c_void,
    ) -> *const c_void;
    fn CFRunLoopAddTimer(run_loop: *const c_void, timer: *const c_void, mode: *const c_void);
}

const UTF8: u32 = 0x0800_0100;
const INTERVAL: f64 = 0.05;
// kEventClassKeyboard with kEventHotKeyPressed and kEventHotKeyReleased.
const KINDS: [EventTypeSpec; 2] = [
    EventTypeSpec {
        class: u32::from_be_bytes(*b"keyb"),
        kind: 5,
    },
    EventTypeSpec {
        class: u32::from_be_bytes(*b"keyb"),
        kind: 6,
    },
];

extern "C" fn deliver(_: *const c_void, _: *mut c_void) {
    unsafe {
        let mut event = std::ptr::null_mut();
        while ReceiveNextEvent(KINDS.len(), KINDS.as_ptr(), 0.0, 1, &mut event) == 0
            && !event.is_null()
        {
            SendEventToEventTarget(event, GetApplicationEventTarget());
            ReleaseEvent(event);
            event = std::ptr::null_mut();
        }
    }
}

/// Call once at start. The timer belongs to the mode the main loop is in while
/// it tracks a menu, so it costs nothing the rest of the time.
pub fn watch() {
    unsafe {
        let none = std::ptr::null();
        let mode = CFStringCreateWithCString(none, c"NSEventTrackingRunLoopMode".as_ptr(), UTF8);
        let first = CFAbsoluteTimeGetCurrent() + INTERVAL;
        let timer =
            CFRunLoopTimerCreate(none, first, INTERVAL, 0, 0, deliver, std::ptr::null_mut());
        CFRunLoopAddTimer(CFRunLoopGetMain(), timer, mode);
    }
}
