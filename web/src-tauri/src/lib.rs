#[cfg(any(windows, target_os = "macos", test))]
mod network;
#[cfg(any(desktop, target_os = "android"))]
mod node;
#[cfg(any(desktop, target_os = "android"))]
mod pending;
#[cfg(any(windows, target_os = "macos"))]
mod proxy;
#[cfg(windows)]
mod shortcut_rules;
#[cfg(windows)]
mod shortcuts;
#[cfg(any(desktop, target_os = "android"))]
mod updates;
#[cfg(any(desktop, target_os = "android"))]
mod version;
#[cfg(desktop)]
mod window_state;
mod workspace;
/// The theme the page shows, for the strips behind the Android system bars.
/// Async so the call into Kotlin never waits on the UI thread.
#[cfg(target_os = "android")]
#[tauri::command]
async fn set_appearance(app: tauri::AppHandle, dark: bool) {
    use tauri::Manager;
    app.state::<tauri_plugin_anypath_installer::Installer<tauri::Wry>>()
        .appearance(dark);
}
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let context = tauri::generate_context!();
    #[cfg(desktop)]
    let context = {
        let mut ctx = context;
        if let Some(main) = ctx
            .config_mut()
            .app
            .windows
            .iter_mut()
            .find(|w| w.label == "main")
        {
            // Restore before the first paint, with the same frame as the running app.
            main.visible = false;
            #[cfg(windows)]
            {
                main.decorations = false;
            }
        }
        // The official updater settings live in tauri.windows.conf.json, the
        // only file the release tooling configures. Other desktops reuse them.
        #[cfg(not(windows))]
        ctx.config_mut().plugins.0.insert(
            "updater".into(),
            anypath_update_source::official().clone(),
        );
        ctx
    };
    let builder = tauri::Builder::default();
    let builder = builder.plugin(
        tauri::plugin::Builder::<tauri::Wry, ()>::new("plugin-target")
            .js_init_script(format!(
                "window.__ANYPATH_ARCH__ = '{}'; window.__ANYPATH_OS__ = '{}';",
                std::env::consts::ARCH,
                std::env::consts::OS
            ))
            .build(),
    );
    #[cfg(desktop)]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|app, _, _| {
        use tauri::Manager;
        if let Some(win) = app.get_webview_window("main") {
            let _ = win.unminimize();
            let _ = win.set_focus();
        }
    }));
    let builder = builder
        .manage(workspace::Workspaces::default())
        .manage(workspace::Marks::default())
        .manage(node::Node::default())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_deep_link::init());
    #[cfg(target_os = "android")]
    let builder = updates::with_notice(builder.plugin(tauri_plugin_anypath_installer::init()))
        .invoke_handler(tauri::generate_handler![
            node::node_start,
            node::node_join,
            node::node_status,
            node::plugins_space,
            node::plugins_state,
            node::plugin_local,
            node::plugin_uninstall,
            node::pick_directory,
            node::service_save,
            node::node_stop,
            workspace::workspace_request,
            workspace::workspace_events,
            workspace::open_workspace,
            workspace::probe_workspace,
            workspace::isolation_mark,
            workspace::isolation_seen,
            workspace::close_workspace,
            updates::check_updates,
            updates::read_update_source,
            updates::save_update_source,
            updates::update_progress,
            updates::pending_update,
            updates::answer_update,
            set_appearance
        ]);
    #[cfg(all(desktop, not(windows), not(target_os = "macos")))]
    let builder = updates::with_notice(builder).invoke_handler(tauri::generate_handler![
        node::node_start,
        node::node_join,
        node::node_status,
        node::plugins_space,
        node::plugins_state,
        node::plugin_local,
        node::plugin_uninstall,
        node::pick_directory,
        node::service_save,
        node::node_stop,
        workspace::workspace_request,
        workspace::workspace_events,
        workspace::open_workspace,
        workspace::probe_workspace,
        workspace::isolation_mark,
        workspace::isolation_seen,
        workspace::close_workspace,
        updates::check_updates,
        updates::read_update_source,
        updates::save_update_source,
        updates::update_progress,
        updates::pending_update,
        updates::answer_update
    ]);
    #[cfg(target_os = "macos")]
    let builder = updates::with_notice(builder).invoke_handler(tauri::generate_handler![
        node::node_start,
        node::node_join,
        node::node_status,
        node::plugins_space,
        node::plugins_state,
        node::plugin_local,
        node::plugin_uninstall,
        node::pick_directory,
        node::service_save,
        node::node_stop,
        workspace::workspace_request,
        workspace::workspace_events,
        workspace::open_workspace,
        workspace::probe_workspace,
        workspace::isolation_mark,
        workspace::isolation_seen,
        workspace::close_workspace,
        updates::check_updates,
        updates::read_update_source,
        updates::save_update_source,
        updates::update_progress,
        proxy::read_proxy,
        proxy::save_proxy,
        updates::pending_update,
        updates::answer_update
    ]);
    #[cfg(any(windows, target_os = "macos"))]
    let (context, builder) = {
        let mut ctx = context;
        let network = proxy::configure(&mut ctx);
        (ctx, builder.manage(network))
    };
    #[cfg(windows)]
    let builder = updates::with_notice(builder).invoke_handler(
        tauri::generate_handler![
            node::node_start,
            node::node_join,
            node::node_status,
            node::plugins_space,
            node::plugins_state,
            node::plugin_local,
            node::plugin_uninstall,
            node::pick_directory,
            node::service_save,
            node::node_stop,
            workspace::workspace_request,
            workspace::workspace_events,
            workspace::open_workspace,
            workspace::probe_workspace,
            workspace::isolation_mark,
            workspace::isolation_seen,
            workspace::close_workspace,
            updates::check_updates,
            updates::read_update_source,
            updates::save_update_source,
            updates::update_progress,
            proxy::read_proxy,
            proxy::save_proxy,
            updates::pending_update,
            updates::answer_update,
            shortcuts::activate_shortcuts,
            shortcuts::read_shortcuts,
            shortcuts::save_shortcuts
        ],
    );
    builder
        .setup(|app| {
            #[cfg(desktop)]
            window_state::setup(app.handle())?;
            #[cfg(desktop)]
            app.handle()
                .plugin(tauri_plugin_updater::Builder::new().build())?;
            #[cfg(any(desktop, target_os = "android"))]
            updates::start(app.handle().clone());
            #[cfg(windows)]
            shortcuts::start(app.handle())?;
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }
            Ok(())
        })
        .build(context)
        .expect("error while building tauri application")
        .run(|_app, _event| {
            #[cfg(desktop)]
            if matches!(
                &_event,
                tauri::RunEvent::ExitRequested { .. } | tauri::RunEvent::Exit
            ) {
                node::shutdown(_app);
            }
            #[cfg(desktop)]
            window_state::event(_app, &_event);
            #[cfg(desktop)]
            if let tauri::RunEvent::WindowEvent {
                label,
                event: tauri::WindowEvent::Destroyed,
                ..
            } = _event
            {
                if label == "main" {
                    _app.exit(0);
                }
            }
        });
}
