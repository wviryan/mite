use std::collections::HashMap;
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use grep_matcher::{LineTerminator, Matcher};
use grep_regex::{RegexMatcher, RegexMatcherBuilder};
use grep_searcher::{BinaryDetection, Searcher, SearcherBuilder, Sink, SinkFinish, SinkMatch};
use serde::{Deserialize, Serialize};
use tauri::State;
use tauri::ipc::Channel;

use crate::files::walker;

/// A search stops after this many matches.
const MAX_MATCHES: usize = 5000;

/// The running searches by id, each with the flag that cancels it.
#[derive(Default)]
pub struct Searches(Mutex<HashMap<u32, Arc<AtomicBool>>>);

#[derive(Deserialize, Default)]
pub struct SearchOptions {
    case: bool,
    regex: bool,
    word: bool,
}

#[derive(Serialize, Clone, Debug)]
pub struct FileMatches {
    path: String,
    lines: Vec<LineMatch>,
}

/// A matching line, without its line break; `ranges` are the matches' byte offsets in `text`.
#[derive(Serialize, Clone, Debug)]
pub struct LineMatch {
    line: u64,
    text: String,
    ranges: Vec<(usize, usize)>,
}

#[derive(Serialize, Debug, PartialEq)]
pub struct SearchSummary {
    matches: usize,
    truncated: bool,
}

fn matcher(query: &str, options: &SearchOptions) -> Result<RegexMatcher, String> {
    RegexMatcherBuilder::new()
        .fixed_strings(!options.regex)
        .case_insensitive(!options.case)
        .word(options.word)
        .crlf(true)
        .build(query)
        .map_err(|e| e.to_string())
}

/// Collects one file's matching lines, up to `room` matches.
struct FileSink<'a> {
    matcher: &'a RegexMatcher,
    room: usize,
    lines: Vec<LineMatch>,
    matches: usize,
    truncated: bool,
    binary: bool,
}

impl Sink for FileSink<'_> {
    type Error = std::io::Error;

    fn matched(&mut self, _: &Searcher, found: &SinkMatch<'_>) -> Result<bool, Self::Error> {
        let text = String::from_utf8_lossy(found.bytes()).trim_end_matches(['\r', '\n']).to_string();
        let mut ranges = Vec::new();
        self.matcher
            .find_iter(text.as_bytes(), |range| {
                // Patterns like `x*` also match nothing, which is no result.
                if range.is_empty() {
                    return true;
                }
                if self.matches == self.room {
                    self.truncated = true;
                    return false;
                }
                self.matches += 1;
                ranges.push((range.start(), range.end()));
                true
            })
            .map_err(std::io::Error::other)?;
        if !ranges.is_empty() {
            self.lines.push(LineMatch { line: found.line_number().unwrap_or(0), text, ranges });
        }
        Ok(!self.truncated)
    }

    fn finish(&mut self, _: &Searcher, finish: &SinkFinish) -> Result<(), Self::Error> {
        self.binary = finish.binary_byte_offset().is_some();
        Ok(())
    }
}

/// Searches every file under `root` in path order, handing each file with matches to `on_file`. Binary and
/// unreadable files are left out.
fn find(
    root: &Path,
    query: &str,
    options: &SearchOptions,
    cancelled: &AtomicBool,
    mut on_file: impl FnMut(FileMatches),
) -> Result<SearchSummary, String> {
    let mut summary = SearchSummary { matches: 0, truncated: false };
    if query.is_empty() {
        return Ok(summary);
    }
    let matcher = matcher(query, options)?;
    let mut searcher = SearcherBuilder::new()
        .line_terminator(LineTerminator::crlf())
        .binary_detection(BinaryDetection::quit(0))
        .build();
    for entry in walker(root).sort_by_file_name(Ord::cmp).build().flatten() {
        if cancelled.load(Ordering::Relaxed) || summary.truncated {
            break;
        }
        if !entry.path().is_file() {
            continue;
        }
        let room = MAX_MATCHES - summary.matches;
        let mut sink =
            FileSink { matcher: &matcher, room, lines: Vec::new(), matches: 0, truncated: false, binary: false };
        if searcher.search_path(&matcher, entry.path(), &mut sink).is_err() || sink.binary {
            continue;
        }
        summary.matches += sink.matches;
        summary.truncated = sink.truncated;
        if !sink.lines.is_empty() {
            on_file(FileMatches { path: entry.path().to_string_lossy().into_owned(), lines: sink.lines });
        }
    }
    Ok(summary)
}

/// Searches the folder `path`; `on_match` gets each file's matches as they are found. Runs off the main
/// thread, so `cancel_search` with the same `id` can stop it.
#[tauri::command(async)]
pub fn search(
    searches: State<Searches>,
    id: u32,
    path: &Path,
    query: &str,
    options: SearchOptions,
    on_match: Channel<Vec<FileMatches>>,
) -> Result<SearchSummary, String> {
    let cancelled = Arc::new(AtomicBool::new(false));
    searches.0.lock().unwrap().insert(id, cancelled.clone());
    let summary = find(path, query, &options, &cancelled, |file| {
        let _ = on_match.send(vec![file]);
    });
    searches.0.lock().unwrap().remove(&id);
    summary
}

/// Stops a running search; unknown ids are already done.
#[tauri::command]
pub fn cancel_search(searches: State<Searches>, id: u32) {
    if let Some(cancelled) = searches.0.lock().unwrap().get(&id) {
        cancelled.store(true, Ordering::Relaxed);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::fs::tests::{folder, repo};

    /// Each matching line as (file relative to the folder, line number, text, ranges), and the summary.
    type Found = (Vec<(String, u64, String, Vec<(usize, usize)>)>, SearchSummary);

    fn found(root: &Path, query: &str, options: SearchOptions) -> Found {
        let prefix = format!("{}/", root.display());
        let mut lines = Vec::new();
        let summary = find(root, query, &options, &AtomicBool::new(false), |file| {
            let path = file.path.strip_prefix(&prefix).unwrap();
            lines.extend(file.lines.into_iter().map(|l| (path.to_string(), l.line, l.text, l.ranges)));
        });
        (lines, summary.unwrap())
    }

    fn texts(root: &Path, query: &str, options: SearchOptions) -> Vec<String> {
        found(root, query, options).0.into_iter().map(|line| line.2).collect()
    }

    #[test]
    fn finds_a_literal_with_line_numbers_and_byte_ranges() {
        let dir = folder(&[("b.txt", "a.b\n"), ("a/x.txt", "none\r\né a.b a.b\r\naxb\n")]);

        let (lines, summary) = found(dir.path(), "a.b", SearchOptions::default());

        assert_eq!(
            lines,
            [
                ("a/x.txt".to_string(), 2, "é a.b a.b".to_string(), vec![(3, 6), (7, 10)]),
                ("b.txt".to_string(), 1, "a.b".to_string(), vec![(0, 3)]),
            ]
        );
        assert_eq!(summary, SearchSummary { matches: 3, truncated: false });
    }

    #[test]
    fn ignores_case_unless_asked() {
        let dir = folder(&[("a", "Word\nword\n")]);

        assert_eq!(texts(dir.path(), "word", SearchOptions::default()), ["Word", "word"]);
        assert_eq!(texts(dir.path(), "word", SearchOptions { case: true, ..Default::default() }), ["word"]);
    }

    #[test]
    fn matches_whole_words_when_asked() {
        let dir = folder(&[("a", "sword\na word.\n")]);

        assert_eq!(texts(dir.path(), "word", SearchOptions { word: true, ..Default::default() }), ["a word."]);
    }

    #[test]
    fn takes_the_query_as_a_regex_when_asked() {
        let dir = folder(&[("a", "fn one\r\nfn two()\r\n")]);

        assert_eq!(texts(dir.path(), r"fn \w+$", SearchOptions { regex: true, ..Default::default() }), ["fn one"]);
    }

    #[test]
    fn skips_ignored_and_binary_files() {
        let dir = repo(&[(".gitignore", "*.log\n"), ("app.log", "hit"), ("image", "hit\n\0"), ("kept", "hit")]);

        let (lines, _) = found(dir.path(), "hit", SearchOptions::default());

        assert_eq!(lines.iter().map(|line| line.0.as_str()).collect::<Vec<_>>(), ["kept"]);
    }

    #[test]
    fn stops_at_the_cap_and_says_so() {
        let full = "x\n".repeat(MAX_MATCHES);
        let dir = folder(&[("a", &full)]);

        assert_eq!(
            found(dir.path(), "x", SearchOptions::default()).1,
            SearchSummary { matches: MAX_MATCHES, truncated: false }
        );

        std::fs::write(dir.path().join("b"), "x x").unwrap();
        let (lines, summary) = found(dir.path(), "x", SearchOptions::default());

        assert_eq!(lines.len(), MAX_MATCHES);
        assert_eq!(summary, SearchSummary { matches: MAX_MATCHES, truncated: true });
    }

    #[test]
    fn stops_when_cancelled() {
        let dir = folder(&[("a", "x"), ("b", "x")]);
        let cancelled = AtomicBool::new(false);
        let mut files = 0;

        find(dir.path(), "x", &SearchOptions::default(), &cancelled, |_| {
            files += 1;
            cancelled.store(true, Ordering::Relaxed);
        })
        .unwrap();

        assert_eq!(files, 1);
    }

    #[test]
    fn an_empty_query_finds_nothing_and_a_bad_regex_is_an_error() {
        let dir = folder(&[("a", "x")]);
        let regex = SearchOptions { regex: true, ..Default::default() };

        assert_eq!(texts(dir.path(), "", SearchOptions::default()), Vec::<String>::new());
        assert!(find(dir.path(), "(", &regex, &AtomicBool::new(false), |_| {}).is_err());
    }
}
