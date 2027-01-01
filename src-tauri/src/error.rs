use std::path::PathBuf;

use serde::{Serialize, Serializer};

/// The error every command returns; the frontend receives its message as a plain string.
#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[error(transparent)]
    Io(#[from] std::io::Error),
    /// A foreign error about one file, named first.
    #[error("{}: {source}", path.display())]
    Path {
        path: PathBuf,
        source: Box<dyn std::error::Error + Send + Sync>,
    },
    #[error(transparent)]
    Tauri(#[from] tauri::Error),
    /// What git wrote to stderr.
    #[error("{0}")]
    Git(String),
    /// A fixed or prefixed text, or a foreign error with no variant of its own.
    #[error("{0}")]
    Message(String),
}

impl Serialize for Error {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_str(&self.to_string())
    }
}
