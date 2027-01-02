use tauri::{App, Manager, Runtime};

/// Puts the app's version in the window's title bar, marking `tauri dev` runs so they aren't taken for the installed app.
pub fn show_version<R: Runtime>(app: &App<R>) -> tauri::Result<()> {
    let title = text(&app.package_info().version.to_string(), tauri::is_dev());
    app.get_webview_window("main")
        .expect("tauri.conf.json declares the main window")
        .set_title(&title)
}

fn text(version: &str, dev: bool) -> String {
    let mark = if dev { " dev" } else { "" };
    format!("mite · v{version}{mark}")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_title_shows_the_version_and_marks_dev_runs() {
        assert_eq!(text("1.2.3", false), "mite · v1.2.3");
        assert_eq!(text("1.2.3", true), "mite · v1.2.3 dev");
    }
}
