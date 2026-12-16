//! Dunlin desktop backend: Tauri commands over the session manager.

pub mod commands;
pub mod connect;
pub mod error;
pub mod ipc;
pub mod keeper;
pub mod logging;
pub mod profile;
pub mod registry;
pub mod session;
pub mod ssh;
pub mod state;
pub mod updates;

#[cfg(test)]
mod bindings;

use tauri::Manager;

use crate::commands::handlers;
use crate::state::AppState;

const STORE_FILE: &str = "dunlin.db";

struct LogGuard {
    _guard: tracing_appender::non_blocking::WorkerGuard,
}

/// Starts the app. Returns an error instead of panicking if setup fails.
pub fn run() -> Result<(), tauri::Error> {
    logging::mark_start();
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(updates::pending())
        // Size, position and maximised or full screen state (task 8.12).
        .plugin(
            tauri_plugin_window_state::Builder::new()
                .with_state_flags(
                    tauri_plugin_window_state::StateFlags::SIZE
                        | tauri_plugin_window_state::StateFlags::POSITION
                        | tauri_plugin_window_state::StateFlags::MAXIMIZED
                        | tauri_plugin_window_state::StateFlags::FULLSCREEN,
                )
                .build(),
        )
        .setup(|app| {
            let dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&dir)?;
            let secrets = std::sync::Arc::new(dbc_store::KeychainSecretStore::open()?);
            let state = AppState::open(&dir.join(STORE_FILE), secrets)?;
            app.manage(state);
            let logs = app.path().app_log_dir()?;
            std::fs::create_dir_all(&logs)?;
            let guard = logging::init(&logs).map_err(|e| std::io::Error::other(e.to_string()))?;
            // Kept for the life of the app so buffered lines are written.
            app.manage(LogGuard { _guard: guard });
            keeper::spawn(app.handle().clone());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            handlers::driver_list,
            handlers::connection_list,
            handlers::connection_save,
            handlers::connection_delete,
            handlers::connection_duplicate,
            handlers::connection_reorder,
            handlers::connection_test,
            handlers::session_open,
            handlers::session_close,
            handlers::sql_split,
            handlers::query_execute,
            handlers::query_cancel,
            handlers::query_explain,
            handlers::query_explain_analyze,
            handlers::ssh_config_hosts,
            handlers::kv_scan,
            handlers::kv_read,
            handlers::kv_edit,
            handlers::connections_export,
            handlers::connections_import,
            handlers::transaction_status,
            handlers::transaction_mode_set,
            handlers::transaction_finish,
            handlers::tab_close,
            handlers::tab_namespace_set,
            handlers::tab_namespace,
            handlers::schema_namespaces,
            handlers::schema_objects,
            handlers::schema_completion,
            handlers::schema_table,
            handlers::schema_table_ddl,
            handlers::schema_refresh,
            handlers::schema_snippets,
            handlers::table_page,
            handlers::table_count,
            handlers::cell_full_value,
            handlers::changes_preview,
            handlers::changes_apply,
            handlers::schema_table_stats,
            handlers::session_query_stats,
            handlers::server_sessions,
            handlers::server_session_end,
            handlers::session_writes_set,
            handlers::schema_edit_preview,
            handlers::schema_edit_apply,
            handlers::export_text,
            handlers::export_result,
            handlers::export_table,
            handlers::import_preview,
            handlers::import_csv,
            handlers::saved_query_list,
            handlers::saved_query_save,
            handlers::saved_query_delete,
            handlers::saved_query_versions,
            handlers::filter_preset_list,
            handlers::filter_preset_save,
            handlers::filter_preset_delete,
            handlers::snippet_list,
            handlers::snippet_save,
            handlers::snippet_delete,
            handlers::settings_get,
            handlers::app_ready,
            handlers::settings_set,
            handlers::logs_dir,
            handlers::update_check,
            handlers::update_install,
            handlers::history_list,
            handlers::history_clear,
            handlers::history_export,
            handlers::ssh_trust_host,
            handlers::ssh_known_hosts_list,
            handlers::ssh_known_host_remove,
        ])
        .run(tauri::generate_context!())
}
