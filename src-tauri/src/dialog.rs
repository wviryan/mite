use tauri::{AppHandle, Runtime};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind, MessageDialogResult};

const SAVE: &str = "Save";
const DISCARD: &str = "Discard";
const CANCEL: &str = "Cancel";
const RELOAD: &str = "Reload";
const KEEP: &str = "Keep mine";
const REPLACE: &str = "Replace";
const OPEN: &str = "Open";
const OVERWRITE: &str = "Overwrite";

/// Asks whether to save the unsaved files `names` before closing them: "save", "discard" or "cancel".
/// Async because the blocking dialog must stay off the main thread.
#[tauri::command]
pub async fn ask_unsaved<R: Runtime>(app: AppHandle<R>, names: Vec<String>) -> &'static str {
    let result = app
        .dialog()
        .message(names.join("\n"))
        .title("Save changes before closing?")
        .kind(MessageDialogKind::Warning)
        .buttons(MessageDialogButtons::YesNoCancelCustom(
            SAVE.into(),
            DISCARD.into(),
            CANCEL.into(),
        ))
        .blocking_show_with_result();
    choice(&result)
}

/// Asks whether to reload `name`, changed on disk while it has unsaved edits; false keeps the edits.
#[tauri::command]
pub async fn ask_reload<R: Runtime>(app: AppHandle<R>, name: String) -> bool {
    let message = format!("{name} changed on disk. Reload it and lose your unsaved edits?");
    confirm(&app, "File changed on disk", message, RELOAD, KEEP)
}

/// Asks before saving over `name`, which changed on disk and couldn't be reread; false writes nothing.
#[tauri::command]
pub async fn ask_overwrite<R: Runtime>(app: AppHandle<R>, name: String) -> bool {
    let message = format!("{name} changed on disk and couldn't be reread. Overwrite it with your text?");
    confirm(&app, "File changed on disk", message, OVERWRITE, CANCEL)
}

/// Asks before opening `name`, large enough to slow the editor; false leaves it closed.
#[tauri::command]
pub async fn ask_large<R: Runtime>(app: AppHandle<R>, name: String, megabytes: u64) -> bool {
    let message = format!("{name} is {megabytes} MB. Opening it can make mite slow.");
    confirm(&app, "Large file", message, OPEN, CANCEL)
}

/// Asks before replacing `matches` matches in `files` files; false changes nothing.
#[tauri::command]
pub async fn ask_replace<R: Runtime>(app: AppHandle<R>, matches: usize, files: usize) -> bool {
    let message = format!("Replace {matches} matches in {files} files?");
    confirm(&app, "Replace in files", message, REPLACE, CANCEL)
}

/// Shows a warning with the buttons `ok` and `cancel`; true only when `ok` was pressed.
fn confirm<R: Runtime>(app: &AppHandle<R>, title: &str, message: String, ok: &str, cancel: &str) -> bool {
    let result = app
        .dialog()
        .message(message)
        .title(title)
        .kind(MessageDialogKind::Warning)
        .buttons(MessageDialogButtons::OkCancelCustom(ok.into(), cancel.into()))
        .blocking_show_with_result();
    picked(&result, ok)
}

/// Closing the dialog without a button picks nothing.
fn picked(result: &MessageDialogResult, button: &str) -> bool {
    matches!(result, MessageDialogResult::Custom(label) if label == button)
}

/// Takes the button's label, or the `Yes`/`No` of its position. Closing the dialog without a button counts as cancel.
fn choice(result: &MessageDialogResult) -> &'static str {
    match result {
        MessageDialogResult::Yes => "save",
        MessageDialogResult::No => "discard",
        MessageDialogResult::Custom(label) if label == SAVE => "save",
        MessageDialogResult::Custom(label) if label == DISCARD => "discard",
        _ => "cancel",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn maps_button_labels_and_treats_anything_else_as_cancel() {
        assert_eq!(choice(&MessageDialogResult::Custom(SAVE.into())), "save");
        assert_eq!(choice(&MessageDialogResult::Custom(DISCARD.into())), "discard");
        assert_eq!(choice(&MessageDialogResult::Custom(CANCEL.into())), "cancel");
        assert_eq!(choice(&MessageDialogResult::Cancel), "cancel");
        assert_eq!(choice(&MessageDialogResult::Yes), "save");
        assert_eq!(choice(&MessageDialogResult::No), "discard");
        assert_eq!(choice(&MessageDialogResult::Ok), "cancel");
    }

    #[test]
    fn picks_only_the_asked_button() {
        assert!(picked(&MessageDialogResult::Custom(RELOAD.into()), RELOAD));
        assert!(!picked(&MessageDialogResult::Custom(KEEP.into()), RELOAD));
        assert!(!picked(&MessageDialogResult::Cancel, RELOAD));
    }
}
