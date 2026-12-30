mod config;
mod fs;
mod root;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            root::get_root,
            config::load_keymap,
            fs::list_dir,
            fs::read_file,
            fs::write_file
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
