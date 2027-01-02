//! Runs without the test harness: macOS menus can only be built on the main thread.

use tauri::menu::MenuItemKind;
use tauri::test::{MockRuntime, mock_builder, mock_context, noop_assets};

fn label(item: &MenuItemKind<MockRuntime>) -> String {
    match item {
        MenuItemKind::MenuItem(item) => item.text(),
        MenuItemKind::Submenu(item) => item.text(),
        MenuItemKind::Predefined(item) => item.text(),
        MenuItemKind::Check(item) => item.text(),
        MenuItemKind::Icon(item) => item.text(),
    }
    .unwrap()
}

/// The edits in `quit.rs` go by position, so a Tauri upgrade that reorders its default menu must fail here.
fn main() {
    let app = mock_builder().build(mock_context(noop_assets())).unwrap();
    let menu = mite_lib::menu(app.handle()).unwrap();

    let left: Vec<(String, Vec<String>)> = menu
        .items()
        .unwrap()
        .iter()
        .map(|item| {
            let items = item.as_submenu_unchecked().items().unwrap();
            (label(item), items.iter().map(label).collect())
        })
        .collect();

    let name = &app.package_info().name;
    // macOS names About and Hide after the running program, which here is this test's binary.
    let program = std::env::current_exe().unwrap();
    let program = program.file_name().unwrap().to_str().unwrap();
    let (about, hide, quit) = (
        format!("About {program}"),
        format!("Hide {program}"),
        format!("Quit {name}"),
    );
    let expected = [
        (
            name.as_str(),
            vec![about.as_str(), "", "Services", "", &hide, "Hide Others", "", &quit],
        ),
        ("Edit", vec!["Undo", "Redo", "", "Cut", "Copy", "Paste", "Select All"]),
        ("View", vec!["Toggle Full Screen"]),
        ("Window", vec!["Minimize", "Zoom"]),
        ("Help", vec![]),
    ];
    assert_eq!(format!("{left:?}"), format!("{expected:?}"));
}
