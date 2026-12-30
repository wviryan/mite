use tauri::AppHandle;
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind, MessageDialogResult};

const SAVE: &str = "Save";
const DISCARD: &str = "Discard";
const CANCEL: &str = "Cancel";
const RELOAD: &str = "Reload";
const KEEP: &str = "Keep mine";

/// Asks whether to save the unsaved files `names` before closing them: "save", "discard" or "cancel".
/// Async because the blocking dialog must stay off the main thread.
#[tauri::command]
pub async fn ask_unsaved(app: AppHandle, names: Vec<String>) -> &'static str {
    let result = app
        .dialog()
        .message(names.join("\n"))
        .title("Save changes before closing?")
        .kind(MessageDialogKind::Warning)
        .buttons(MessageDialogButtons::YesNoCancelCustom(SAVE.into(), DISCARD.into(), CANCEL.into()))
        .blocking_show_with_result();
    choice(&result)
}

/// Asks whether to reload `name`, changed on disk while it has unsaved edits; false keeps the edits.
#[tauri::command]
pub async fn ask_reload(app: AppHandle, name: String) -> bool {
    let result = app
        .dialog()
        .message(format!("{name} changed on disk. Reload it and lose your unsaved edits?"))
        .title("File changed on disk")
        .kind(MessageDialogKind::Warning)
        .buttons(MessageDialogButtons::OkCancelCustom(RELOAD.into(), KEEP.into()))
        .blocking_show_with_result();
    reloads(&result)
}

/// Closing the dialog without a button keeps the edits.
fn reloads(result: &MessageDialogResult) -> bool {
    matches!(result, MessageDialogResult::Custom(label) if label == RELOAD)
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
    fn reloads_only_on_the_reload_button() {
        assert!(reloads(&MessageDialogResult::Custom(RELOAD.into())));
        assert!(!reloads(&MessageDialogResult::Custom(KEEP.into())));
        assert!(!reloads(&MessageDialogResult::Cancel));
    }
}
