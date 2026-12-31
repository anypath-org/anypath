#[cfg(any(desktop, test))]
mod background;
#[cfg(any(desktop, test))]
#[cfg(target_os = "macos")]
mod menu_hotkeys;
mod network;
#[cfg(any(desktop, target_os = "android"))]
mod node;
#[cfg(any(desktop, target_os = "android"))]
mod pending;
#[cfg(any(desktop, target_os = "android"))]
mod play;
#[cfg(any(desktop, test))]
mod plugin_hotkeys;
#[cfg(any(desktop, test))]
mod plugin_notify;
#[cfg(desktop)]
mod proxy;
#[cfg(windows)]
mod shortcut_rules;
#[cfg(windows)]
mod shortcuts;
#[cfg(any(desktop, target_os = "android"))]
mod updates;
mod vault;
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
    let builder = builder
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            background::show(app);
        }))
        .plugin(
            tauri_plugin_autostart::Builder::new()
                .app_name("AnyPath")
                .arg(background::AUTOSTART_ARG)
                .build(),
        )
        .plugin(plugin_hotkeys::plugin())
        .plugin(tauri_plugin_notification::init())
        .manage(plugin_hotkeys::Hotkeys::default())
        .manage(plugin_notify::Notices::default())
        .on_window_event(background::window_event);
    let builder = builder
        .manage(workspace::Workspaces::default())
        .manage(workspace::Marks::default())
        .manage(vault::State::default())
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
        play::play_address,
        play::players,
        play::play_with,
            play::play_address,
            play::players,
            play::play_with,
            node::node_stop,
            workspace::workspace_request,
            workspace::workspace_plugin_data,
            workspace::workspace_events,
            workspace::open_workspace,
            workspace::probe_workspace,
            workspace::isolation_mark,
            workspace::isolation_seen,
            workspace::close_workspace,
            vault::vault_get,
            vault::vault_set,
            vault::vault_forget,
            vault::vault_has,
            vault::vault_seal,
            vault::vault_open,
            vault::vault_sync_key,
            vault::vault_fresh_key,
            vault::vault_use_key,
            vault::vault_follows,
            vault::vault_key_matches,
            vault::vault_backup,
            vault::vault_restore,
            updates::check_updates,
            updates::read_update_source,
            updates::save_update_source,
            updates::update_progress,
            updates::pending_update,
            updates::answer_update,
            set_appearance
        ]);
    #[cfg(all(desktop, not(windows)))]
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
        play::play_address,
        play::players,
        play::play_with,
        node::node_stop,
        workspace::workspace_request,
        workspace::workspace_plugin_data,
        workspace::workspace_events,
        workspace::open_workspace,
        workspace::probe_workspace,
        workspace::isolation_mark,
        workspace::isolation_seen,
        workspace::close_workspace,
        vault::vault_get,
        vault::vault_set,
        vault::vault_forget,
        vault::vault_has,
        vault::vault_seal,
        vault::vault_open,
        vault::vault_sync_key,
        vault::vault_fresh_key,
        vault::vault_use_key,
        vault::vault_follows,
        vault::vault_key_matches,
        vault::vault_backup,
        vault::vault_restore,
        updates::check_updates,
        updates::read_update_source,
        updates::save_update_source,
        updates::update_progress,
        proxy::read_proxy,
        proxy::save_proxy,
        background::read_desktop,
        background::save_desktop,
        background::tray_plugins,
        plugin_hotkeys::hotkeys_set,
        plugin_notify::notify_schedule,
        plugin_notify::notify_cancel,
        plugin_notify::notify_clear,
        updates::pending_update,
        updates::answer_update
    ]);
    #[cfg(desktop)]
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
        play::play_address,
        play::players,
        play::play_with,
            play::play_address,
            play::players,
            play::play_with,
            node::node_stop,
            workspace::workspace_request,
            workspace::workspace_plugin_data,
            workspace::workspace_events,
            workspace::open_workspace,
            workspace::probe_workspace,
            workspace::isolation_mark,
            workspace::isolation_seen,
            workspace::close_workspace,
            vault::vault_get,
            vault::vault_set,
            vault::vault_forget,
            vault::vault_has,
            vault::vault_seal,
            vault::vault_open,
            vault::vault_sync_key,
            vault::vault_fresh_key,
            vault::vault_use_key,
            vault::vault_follows,
            vault::vault_key_matches,
            vault::vault_backup,
            vault::vault_restore,
            updates::check_updates,
            updates::read_update_source,
            updates::save_update_source,
            updates::update_progress,
            proxy::read_proxy,
            proxy::save_proxy,
            background::read_desktop,
            background::save_desktop,
            background::tray_plugins,
            plugin_hotkeys::hotkeys_set,
            plugin_notify::notify_schedule,
            plugin_notify::notify_cancel,
            plugin_notify::notify_clear,
            updates::pending_update,
            updates::answer_update,
            shortcuts::activate_shortcuts,
            shortcuts::read_shortcuts,
            shortcuts::record_shortcuts,
            shortcuts::save_shortcuts
        ],
    );
    builder
        .setup(|app| {
            #[cfg(desktop)]
            {
                let hidden = background::setup(app.handle())?;
                window_state::setup(app.handle(), !hidden)?;
                plugin_notify::start(app.handle());
            }
            #[cfg(desktop)]
            app.handle()
                .plugin(tauri_plugin_updater::Builder::new().build())?;
            #[cfg(any(desktop, target_os = "android"))]
            updates::start(app.handle().clone());
            #[cfg(windows)]
            shortcuts::start(app.handle())?;
            #[cfg(target_os = "macos")]
            menu_hotkeys::watch();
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
            // The Dock icon reopens a window hidden to the menu bar.
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Reopen { .. } = _event {
                background::show(_app);
            }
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
