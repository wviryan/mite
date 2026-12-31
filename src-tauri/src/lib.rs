mod config;
mod dialog;
mod files;
mod fs;
mod git;
mod pty;
mod quit;
mod root;
mod search;
mod session;
mod watch;
mod worktree;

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
            dialog::ask_replace,
            config::load_keymap,
            config::load_settings,
            config::set_override,
            config::reset_override,
            config::config_dir,
            session::load_session,
            session::save_session,
            files::list_files,
            fs::list_dir,
            fs::folders,
            fs::copy_into,
            fs::read_file,
            fs::path_exists,
            fs::write_file,
            fs::create_file,
            fs::create_dir,
            fs::rename_path,
            fs::trash_paths,
            fs::reveal_path,
            fs::copy_text,
            search::search,
            search::cancel_search,
            search::replace_in_text,
            search::replace_in_files,
            git::list_worktrees,
            git::branch_info,
            git::changes,
            git::base_text,
            git::base_commits,
            git::list_branches,
            git::fetch_branches,
            git::switch_branch,
            worktree::create_worktree,
            pty::pty_spawn,
            pty::pty_write,
            pty::pty_resize,
            pty::pty_kill,
            watch::watch,
            watch::unwatch,
            quit::quit
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
