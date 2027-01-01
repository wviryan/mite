use tauri::menu::{Menu, MenuEvent, MenuItem, MenuItemKind, WINDOW_SUBMENU_ID};
use tauri::{AppHandle, Emitter, Runtime, WebviewWindow};

use crate::error::Error;

/// Id of mite's own Quit menu item.
const QUIT_ITEM: &str = "quit";
/// Event asking the frontend to quit once unsaved edits are saved or discarded.
const QUIT_REQUESTED: &str = "quit-requested";

/// The default menu with its stock Quit (Cmd+Q) swapped for mite's own: the stock item ends the
/// process at once on macOS, with no close event, so unsaved edits could not be asked about.
/// The stock Close Window items go too: their Cmd+W would quit mite instead of closing a tab.
pub fn menu<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<Menu<R>> {
    let menu = Menu::default(app)?;
    if let Some(MenuItemKind::Submenu(app_menu)) = menu.items()?.into_iter().next() {
        if let Some(last) = app_menu.items()?.len().checked_sub(1) {
            app_menu.remove_at(last)?;
        }
        let label = format!("Quit {}", app.package_info().name);
        app_menu.append(&MenuItem::with_id(app, QUIT_ITEM, label, true, Some("CmdOrCtrl+Q"))?)?;
    }
    // On macOS the File menu holds only Close Window; in the Window menu it is last, after a separator.
    for item in menu.items()? {
        if let MenuItemKind::Submenu(submenu) = &item
            && submenu.text()? == "File"
        {
            menu.remove(submenu)?;
        }
    }
    if let Some(MenuItemKind::Submenu(window_menu)) = menu.get(WINDOW_SUBMENU_ID) {
        for _ in 0..2 {
            if let Some(last) = window_menu.items()?.len().checked_sub(1) {
                window_menu.remove_at(last)?;
            }
        }
    }
    Ok(menu)
}

/// Cmd+Q asks the frontend to quit.
pub fn on_menu_event<R: Runtime>(app: &AppHandle<R>, event: MenuEvent) {
    if event.id().as_ref() == QUIT_ITEM {
        request(app);
    }
}

/// Asks the frontend to quit; it calls `quit_app` unless the user cancels.
pub fn request<R: Runtime, E: Emitter<R>>(emitter: &E) {
    if let Err(error) = emitter.emit(QUIT_REQUESTED, ()) {
        eprintln!("quit request not delivered: {error}");
    }
}

/// Closes the window without asking again; its `Destroyed` event kills the shells and mite exits.
#[tauri::command]
pub fn quit_app<R: Runtime>(window: WebviewWindow<R>) -> Result<(), Error> {
    window.destroy()?;
    Ok(())
}
