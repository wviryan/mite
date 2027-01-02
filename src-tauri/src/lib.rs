#[cfg(test)]
mod bench;
mod config;
mod dialog;
mod error;
mod fs;
mod git;
mod pty;
mod quit;
mod root;
mod search;
mod session;
mod shell;
mod title;
mod walk;
mod watch;

use git::{branches, changes, worktrees};
/// Public for `tests/menu.rs`, which must build it on the main thread.
pub use quit::menu;
use tauri::{Manager, WindowEvent};

/// Passes every command to `callback`, so the app's handler and the thread test share one list.
macro_rules! with_commands {
    ($($callback:tt)+) => {
        $($callback)+![
        root::read_initial_root,
        root::pick_folder,
        dialog::ask_unsaved,
        dialog::ask_reload,
        dialog::ask_overwrite,
        dialog::ask_replace,
        dialog::ask_large,
        config::load_keymap,
        config::load_settings,
        config::set_override,
        config::reset_override,
        config::read_config_dir,
        config::list_config_targets,
        session::load_session,
        session::save_session,
        walk::list_files,
        fs::list_dir,
        fs::filter_folders,
        fs::copy_into,
        fs::read_file,
        fs::read_file_size,
        fs::read_file_stamp,
        fs::allow_asset,
        fs::check_path_exists,
        fs::check_is_file,
        fs::check_is_binary,
        fs::check_is_pdf,
        fs::write_file,
        fs::create_file,
        fs::create_dir,
        fs::rename_path,
        fs::trash_paths,
        shell::reveal_path,
        shell::open_url,
        shell::open_path,
        shell::copy_text,
        search::search_files,
        search::cancel_search,
        search::replace_in_text,
        search::replace_in_files,
        worktrees::list_worktrees,
        branches::read_branch,
        changes::list_changes,
        changes::list_commit_changes,
        changes::list_commit_lines,
        changes::read_base_text,
        changes::check_base_is_binary,
        changes::list_base_commits,
        branches::list_branches,
        branches::fetch_branches,
        branches::switch_branch,
        worktrees::create_worktree,
        pty::spawn_pty,
        pty::write_pty,
        pty::write_pty_bytes,
        pty::resize_pty,
        pty::kill_pty,
        fs::affects_git,
        watch::watch_folder,
        watch::keep_watched,
        watch::unwatch_folder,
        quit::quit_app,
        ]
    };
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(pty::Ptys::default())
        .manage(watch::Watchers::default())
        .manage(search::Searches::default())
        .setup(|app| Ok(title::show_version(app)?))
        .menu(quit::menu)
        .on_menu_event(quit::on_menu_event)
        .on_window_event(|window, event| match event {
            // Closing the window quits mite, so it asks about unsaved edits first, like Cmd+Q.
            WindowEvent::CloseRequested { api, .. } => {
                api.prevent_close();
                quit::request(window);
            }
            WindowEvent::Destroyed => window.state::<pty::Ptys>().kill_all(),
            _ => {}
        })
        .invoke_handler(with_commands!(tauri::generate_handler))
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod tests {
    use std::sync::mpsc;
    use std::thread;

    use tauri::test::{INVOKE_KEY, mock_builder, mock_context, noop_assets};
    use tauri::webview::InvokeRequest;

    use super::*;

    /// Commands that only queue or set something in memory, so they don't stall the window and their calls stay in order;
    /// one that touches the disk or a process must be async, not added here.
    const SYNC_EXCEPTIONS: [&str; 6] = [
        "cancel_search",
        "keep_watched",
        "quit_app",
        "resize_pty",
        "write_pty",
        "write_pty_bytes",
    ];

    /// A plain sync command answers on the thread that delivers it, which in the app is the window's main thread.
    #[test]
    fn only_the_listed_commands_run_on_the_main_thread() {
        macro_rules! commands {
            ($($module:ident::$command:ident),* $(,)?) => {
                (mock_builder().invoke_handler(tauri::generate_handler![$($module::$command),*]), [$(stringify!($command)),*])
            };
        }
        let (builder, names) = with_commands!(commands);
        let app = builder.build(mock_context(noop_assets())).unwrap();
        let webview = tauri::WebviewWindowBuilder::new(&app, "main", Default::default())
            .build()
            .unwrap();

        // Without arguments most command bodies never run; only the thread that answers matters.
        let mut blocking: Vec<&str> = names
            .into_iter()
            .filter(|name| {
                let (sender, receiver) = mpsc::channel();
                let request = InvokeRequest {
                    cmd: (*name).into(),
                    callback: tauri::ipc::CallbackFn(0),
                    error: tauri::ipc::CallbackFn(1),
                    url: "tauri://localhost".parse().unwrap(),
                    body: Default::default(),
                    headers: Default::default(),
                    invoke_key: INVOKE_KEY.into(),
                };
                let respond = move |_, _, _, _, _| sender.send(thread::current().id()).unwrap();
                webview.as_ref().clone().on_message(request, Box::new(respond));
                // No answer means the body panicked on another thread: `pick_folder` has no dialog plugin here.
                receiver.recv().is_ok_and(|id| id == thread::current().id())
            })
            .collect();

        blocking.sort_unstable();
        assert_eq!(blocking, SYNC_EXCEPTIONS);
    }
}
