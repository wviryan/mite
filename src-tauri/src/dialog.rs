use tauri::AppHandle;
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind, MessageDialogResult};

const SAVE: &str = "Save";
const DISCARD: &str = "Discard";
const CANCEL: &str = "Cancel";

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
}
