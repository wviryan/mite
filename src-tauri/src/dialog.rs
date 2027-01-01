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
    let result = app
        .dialog()
        .message(format!(
            "{name} changed on disk. Reload it and lose your unsaved edits?"
        ))
        .title("File changed on disk")
        .kind(MessageDialogKind::Warning)
        .buttons(MessageDialogButtons::OkCancelCustom(RELOAD.into(), KEEP.into()))
        .blocking_show_with_result();
    picked(&result, RELOAD)
}

/// Asks before saving over `name`, which changed on disk and couldn't be reread; false writes nothing.
#[tauri::command]
pub async fn ask_overwrite<R: Runtime>(app: AppHandle<R>, name: String) -> bool {
    let result = app
        .dialog()
        .message(format!(
            "{name} changed on disk and couldn't be reread. Overwrite it with your text?"
        ))
        .title("File changed on disk")
        .kind(MessageDialogKind::Warning)
        .buttons(MessageDialogButtons::OkCancelCustom(OVERWRITE.into(), CANCEL.into()))
        .blocking_show_with_result();
    picked(&result, OVERWRITE)
}

/// Asks before opening `name`, large enough to slow the editor; false leaves it closed.
#[tauri::command]
pub async fn ask_large<R: Runtime>(app: AppHandle<R>, name: String, megabytes: u64) -> bool {
    let result = app
        .dialog()
        .message(format!("{name} is {megabytes} MB. Opening it can make mite slow."))
        .title("Large file")
        .kind(MessageDialogKind::Warning)
        .buttons(MessageDialogButtons::OkCancelCustom(OPEN.into(), CANCEL.into()))
        .blocking_show_with_result();
    picked(&result, OPEN)
}

/// Asks before replacing `matches` matches in `files` files; false changes nothing.
#[tauri::command]
pub async fn ask_replace<R: Runtime>(app: AppHandle<R>, matches: usize, files: usize) -> bool {
    let result = app
        .dialog()
        .message(format!("Replace {matches} matches in {files} files?"))
        .title("Replace in files")
        .kind(MessageDialogKind::Warning)
        .buttons(MessageDialogButtons::OkCancelCustom(REPLACE.into(), CANCEL.into()))
        .blocking_show_with_result();
    picked(&result, REPLACE)
}

/// Closing the dialog without a button picks nothing.
fn picked(result: &MessageDialogResult, button: &str) -> bool {
    matches!(result, MessageDialogResult::Custom(label) if label == button)
}

/// Closing the dialog without a button counts as cancel.
fn choice(result: &MessageDialogResult) -> &'static str {
    match result {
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
    }

    #[test]
    fn picks_only_the_asked_button() {
        assert!(picked(&MessageDialogResult::Custom(RELOAD.into()), RELOAD));
        assert!(!picked(&MessageDialogResult::Custom(KEEP.into()), RELOAD));
        assert!(!picked(&MessageDialogResult::Cancel, RELOAD));
    }
}
