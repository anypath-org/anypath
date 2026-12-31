// The client's own code, linked into the test program (macos-hotkeys.test.sh).
#[path = "../web/src-tauri/src/menu_hotkeys.rs"]
mod menu_hotkeys;

#[unsafe(no_mangle)]
pub extern "C" fn watch_menu_hotkeys() {
    menu_hotkeys::watch()
}
