// No commands are exposed to the webview. The app crate calls the Kotlin
// methods directly after its own checks.
fn main() {
    tauri_plugin::Builder::new(&[]).android_path("android").build();
}
