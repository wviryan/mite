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
mod walk;
mod watch;

use git::{branches, changes, worktrees};
use tauri::{Manager, WindowEvent};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(pty::Ptys::default())
        .manage(watch::Watchers::default())
        .manage(search::Searches::default())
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
        .invoke_handler(tauri::generate_handler![
            root::initial_root,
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
            config::config_dir,
            config::config_targets,
            session::load_session,
            session::save_session,
            walk::list_files,
            fs::list_dir,
            fs::folders,
            fs::copy_into,
            fs::read_file,
            fs::file_size,
            fs::path_exists,
            fs::is_file,
            fs::write_file,
            fs::create_file,
            fs::create_dir,
            fs::rename_path,
            fs::trash_paths,
            shell::reveal_path,
            shell::open_url,
            shell::copy_text,
            search::search,
            search::cancel_search,
            search::replace_in_text,
            search::replace_in_files,
            worktrees::list_worktrees,
            branches::branch_info,
            changes::changes,
            changes::base_text,
            changes::base_commits,
            branches::list_branches,
            branches::fetch_branches,
            branches::switch_branch,
            worktrees::create_worktree,
            pty::pty_spawn,
            pty::pty_write,
            pty::pty_resize,
            pty::pty_kill,
            watch::watch,
            watch::keep_watched,
            watch::unwatch,
            quit::quit
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod tests {
    use std::sync::mpsc;
    use std::thread;

    use tauri::test::{INVOKE_KEY, mock_builder, mock_context, noop_assets};
    use tauri::webview::InvokeRequest;

    use crate::git::{branches, changes, worktrees};

    use super::*;

    /// A plain sync command answers on the thread that delivers it, which in the app is the window's main thread.
    #[test]
    fn git_and_file_commands_run_off_the_main_thread() {
        macro_rules! commands {
            ($($module:ident::$command:ident),* $(,)?) => {
                (mock_builder().invoke_handler(tauri::generate_handler![$($module::$command),*]), [$(stringify!($command)),*])
            };
        }
        let (builder, names) = commands![
            walk::list_files,
            fs::list_dir,
            fs::folders,
            fs::copy_into,
            fs::read_file,
            fs::file_size,
            fs::path_exists,
            fs::is_file,
            fs::write_file,
            fs::create_file,
            fs::create_dir,
            fs::rename_path,
            fs::trash_paths,
            shell::reveal_path,
            shell::open_url,
            shell::copy_text,
            worktrees::list_worktrees,
            branches::branch_info,
            changes::changes,
            changes::base_text,
            changes::base_commits,
            branches::list_branches,
            branches::fetch_branches,
            branches::switch_branch,
            worktrees::create_worktree,
        ];
        let app = builder.build(mock_context(noop_assets())).unwrap();
        let webview = tauri::WebviewWindowBuilder::new(&app, "main", Default::default())
            .build()
            .unwrap();

        // Without arguments no command body runs; only the thread that answers matters.
        let blocking: Vec<&str> = names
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
                receiver.recv().unwrap() == thread::current().id()
            })
            .collect();

        assert!(blocking.is_empty(), "run on the main thread: {blocking:?}");
    }
}
