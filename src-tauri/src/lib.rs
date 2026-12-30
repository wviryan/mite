mod config;
mod dialog;
mod fs;
mod git;
mod pty;
mod root;

use tauri::{Manager, WindowEvent};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(pty::Ptys::default())
        .on_window_event(|window, event| {
            if let WindowEvent::Destroyed = event {
                window.state::<pty::Ptys>().kill_all();
            }
        })
        .invoke_handler(tauri::generate_handler![
            root::initial_root,
            root::pick_folder,
            dialog::ask_unsaved,
            config::load_keymap,
            fs::list_dir,
            fs::read_file,
            fs::write_file,
            git::list_worktrees,
            pty::pty_spawn,
            pty::pty_write,
            pty::pty_resize,
            pty::pty_kill
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
