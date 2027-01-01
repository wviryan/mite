use std::path::Path;

use ignore::{DirEntry, WalkBuilder};

/// The one walk over a folder's files, for quick open and search: hidden files are in, only git's ignore
/// rules apply (not `.ignore` files), also outside a repo, and `.git` is skipped.
pub fn walker(root: &Path) -> WalkBuilder {
    let mut walker = WalkBuilder::new(root);
    walker
        .hidden(false)
        .ignore(false)
        .require_git(false)
        .filter_entry(|entry| entry.file_name() != ".git");
    walker
}

/// Whether the entry is a file itself, not a link to one. The walk knows this without asking the disk again.
pub fn is_file(entry: &DirEntry) -> bool {
    entry.file_type().is_some_and(|kind| kind.is_file())
}

/// Every file and link to a file under `path`, sorted; what can't be read is left out.
#[tauri::command(async)]
pub fn list_files(path: &Path) -> Vec<String> {
    let mut files: Vec<String> = walker(path)
        .build()
        .flatten()
        .filter(|entry| is_file(entry) || (entry.path_is_symlink() && entry.path().is_file()))
        .map(|entry| entry.path().to_string_lossy().into_owned())
        .collect();
    files.sort();
    files
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::fs::tests::{folder, repo};

    /// The listed files, relative to the folder.
    fn listed(root: &Path) -> Vec<String> {
        let prefix = format!("{}/", root.display());
        list_files(root)
            .iter()
            .map(|file| file.strip_prefix(&prefix).unwrap().to_string())
            .collect()
    }

    #[test]
    fn lists_nested_files_dotfiles_and_linked_files_without_the_git_folder() {
        let dir = repo(&[("src/deep/a.rs", ""), (".env.example", ""), ("b.txt", "")]);
        std::os::unix::fs::symlink("b.txt", dir.path().join("link")).unwrap();
        std::os::unix::fs::symlink("src", dir.path().join("linked-folder")).unwrap();

        assert_eq!(listed(dir.path()), [".env.example", "b.txt", "link", "src/deep/a.rs"]);
    }

    #[test]
    fn skips_what_git_ignores_but_not_what_only_dot_ignore_files_name() {
        let dir = repo(&[
            (".gitignore", "*.log\nout/\n"),
            (".ignore", "kept\n"),
            ("app.log", ""),
            ("out/nested/x", ""),
            ("kept", ""),
        ]);

        assert_eq!(listed(dir.path()), [".gitignore", ".ignore", "kept"]);
    }

    #[test]
    fn follows_gitignore_outside_a_repository() {
        let dir = folder(&[(".gitignore", "*.log\n"), ("app.log", ""), ("kept", "")]);

        assert_eq!(listed(dir.path()), [".gitignore", "kept"]);
    }
}

#[cfg(test)]
mod bench {
    use super::*;
    use crate::bench::{folder, time};

    #[test]
    #[ignore = "bench: `make bench`"]
    fn bench_list_files() {
        let (root, _guard) = folder();

        time("list_files", || list_files(&root));
    }
}
