use std::collections::{BTreeMap, HashMap};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{Receiver, SyncSender, sync_channel};
use std::sync::{Arc, Mutex};

use grep_matcher::{Captures, LineTerminator, Matcher};
use grep_regex::{RegexMatcher, RegexMatcherBuilder};
use grep_searcher::{BinaryDetection, Searcher, SearcherBuilder, Sink, SinkFinish, SinkMatch};
use serde::{Deserialize, Serialize};
use tauri::State;
use tauri::ipc::Channel;

use crate::error::Error;
use crate::walk::{is_file, walker};

/// A search stops after this many matches.
const MAX_MATCHES: usize = 5000;

/// Files are searched on this many threads; more mostly wait for each other in the kernel when opening, which makes
/// the search slower.
const SEARCH_THREADS: usize = 3;

/// A thread takes this many files at a time, so the threads rarely have to wake each other.
const CHUNK: usize = 64;

/// The walk may be this many chunks ahead of the threads.
const CHUNKS_AHEAD: usize = 2 * SEARCH_THREADS;

/// The running searches by id, each with the flag that cancels it.
#[derive(Default)]
pub struct Searches(Mutex<HashMap<u32, Arc<AtomicBool>>>);

impl Searches {
    /// Runs `search` with the flag that `cancel` sets for `id`, which is known only while it runs.
    fn run<T>(&self, id: u32, search: impl FnOnce(&AtomicBool) -> T) -> T {
        let cancelled = Arc::new(AtomicBool::new(false));
        self.0.lock().unwrap().insert(id, cancelled.clone());
        let result = search(&cancelled);
        self.0.lock().unwrap().remove(&id);
        result
    }

    fn cancel(&self, id: u32) {
        if let Some(cancelled) = self.0.lock().unwrap().get(&id) {
            cancelled.store(true, Ordering::Relaxed);
        }
    }
}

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

fn matcher(query: &str, options: &SearchOptions) -> Result<RegexMatcher, Error> {
    RegexMatcherBuilder::new()
        .fixed_strings(!options.regex)
        .case_insensitive(!options.case)
        .word(options.word)
        .crlf(true)
        .build(query)
        .map_err(Error::message)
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
        let text = String::from_utf8_lossy(found.bytes())
            .trim_end_matches(['\r', '\n'])
            .to_string();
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
            self.lines.push(LineMatch {
                line: found.line_number().unwrap_or(0),
                text,
                ranges,
            });
        }
        Ok(!self.truncated)
    }

    fn finish(&mut self, _: &Searcher, finish: &SinkFinish) -> Result<(), Self::Error> {
        self.binary = finish.binary_byte_offset().is_some();
        Ok(())
    }
}

/// One file's matching lines, up to `room` matches; `None` for a binary or unreadable file.
fn search_file<'a>(
    searcher: &mut Searcher,
    matcher: &'a RegexMatcher,
    path: &Path,
    room: usize,
) -> Option<FileSink<'a>> {
    let mut sink = FileSink {
        matcher,
        room,
        lines: Vec::new(),
        matches: 0,
        truncated: false,
        binary: false,
    };
    let read = searcher.search_path(matcher, path, &mut sink).is_ok();
    (read && !sink.binary).then_some(sink)
}

fn searcher() -> Searcher {
    SearcherBuilder::new()
        .line_terminator(LineTerminator::crlf())
        .binary_detection(BinaryDetection::quit(0))
        .build()
}

/// A chunk of files in walk order, by number.
type Job = (usize, Vec<PathBuf>);

/// A chunk's number and its files that match.
type Found<'m> = (usize, Vec<(PathBuf, FileSink<'m>)>);

/// Searches the chunks that come in until the walk is over, the search is cancelled or `over`.
fn work<'m>(
    matcher: &'m RegexMatcher,
    jobs: &Mutex<Receiver<Job>>,
    results: SyncSender<Found<'m>>,
    cancelled: &AtomicBool,
    over: &AtomicBool,
) {
    let mut searcher = searcher();
    loop {
        // Its own statement, so the lock is not held during the search.
        let job = jobs.lock().unwrap().recv();
        let Ok((chunk, paths)) = job else { break };
        let mut found = Vec::new();
        for path in paths {
            if cancelled.load(Ordering::Relaxed) || over.load(Ordering::Relaxed) {
                return;
            }
            if let Some(sink) = search_file(&mut searcher, matcher, &path, MAX_MATCHES)
                && !sink.lines.is_empty()
            {
                found.push((path, sink));
            }
        }
        // Nobody listens anymore once the search has stopped.
        if results.send((chunk, found)).is_err() {
            break;
        }
    }
}

/// Searches every file under `root`, several at once, handing each file with matches to `on_file` in path order.
/// Binary and unreadable files are left out, and so are symlinks: one can point outside the folder, where
/// Replace all must not write.
fn find(
    root: &Path,
    query: &str,
    options: &SearchOptions,
    cancelled: &AtomicBool,
    mut on_file: impl FnMut(FileMatches),
) -> Result<SearchSummary, Error> {
    let mut summary = SearchSummary {
        matches: 0,
        truncated: false,
    };
    if query.is_empty() {
        return Ok(summary);
    }
    let matcher = matcher(query, options)?;
    let (jobs, queued) = sync_channel::<Job>(CHUNKS_AHEAD);
    let queued = Arc::new(Mutex::new(queued));
    let over = AtomicBool::new(false);
    std::thread::scope(|scope| {
        let (sender, results) = sync_channel(CHUNKS_AHEAD);
        for _ in 0..SEARCH_THREADS {
            let (queued, sender) = (queued.clone(), sender.clone());
            let (matcher, over) = (&matcher, &over);
            scope.spawn(move || work(matcher, &queued, sender, cancelled, over));
        }
        // Only the threads hold these now, so the walk and the results end with them.
        drop((queued, sender));
        scope.spawn(move || {
            let mut files = walker(root)
                .sort_by_file_name(Ord::cmp)
                .build()
                .flatten()
                .filter(is_file)
                .map(|entry| entry.into_path());
            for number in 0.. {
                let chunk: Vec<PathBuf> = files.by_ref().take(CHUNK).collect();
                // Sending fails once the search has stopped, which ends the walk.
                if chunk.is_empty() || jobs.send((number, chunk)).is_err() {
                    break;
                }
            }
        });
        // The chunks that are done before an earlier one.
        let mut early = BTreeMap::new();
        let mut wanted = 0;
        'results: for (chunk, found) in results {
            early.insert(chunk, found);
            while let Some(found) = early.remove(&wanted) {
                wanted += 1;
                for (path, mut sink) in found {
                    if cancelled.load(Ordering::Relaxed) {
                        break 'results;
                    }
                    let room = MAX_MATCHES - summary.matches;
                    // The threads don't know how much room is left: the file that passes the cap is searched again.
                    if sink.matches > room {
                        let Some(cut) = search_file(&mut searcher(), &matcher, &path, room) else {
                            continue;
                        };
                        sink = cut;
                    }
                    summary.matches += sink.matches;
                    summary.truncated = sink.truncated;
                    if !sink.lines.is_empty() {
                        on_file(FileMatches {
                            path: path.to_string_lossy().into_owned(),
                            lines: sink.lines,
                        });
                    }
                    if summary.truncated {
                        break 'results;
                    }
                }
            }
        }
        over.store(true, Ordering::Relaxed);
    });
    Ok(summary)
}

/// Searches the folder `path`; `on_match` gets each file's matches as they are found. Runs off the main
/// thread, so `cancel_search` with the same `id` can stop it.
#[tauri::command(async)]
pub fn search_files(
    searches: State<Searches>,
    id: u32,
    path: &Path,
    query: &str,
    options: SearchOptions,
    on_match: Channel<Vec<FileMatches>>,
) -> Result<SearchSummary, Error> {
    searches.run(id, |cancelled| {
        find(path, query, &options, cancelled, |file| {
            let _ = on_match.send(vec![file]);
        })
    })
}

/// Stops a running search; unknown ids are already done.
#[tauri::command]
pub fn cancel_search(searches: State<Searches>, id: u32) {
    searches.cancel(id);
}

#[derive(Serialize, Debug, PartialEq)]
pub struct Replaced {
    text: String,
    count: usize,
}

#[derive(Serialize, Debug, PartialEq)]
pub struct ReplaceSummary {
    files: usize,
    matches: usize,
}

const BOM: &[u8] = b"\xEF\xBB\xBF";

/// Replaces the matches line by line, as `find` sees them, and counts them. In regex mode `$1` and `$name`
/// in `replacement` stand for the groups.
fn replace(
    contents: &[u8],
    matcher: &RegexMatcher,
    options: &SearchOptions,
    replacement: &str,
) -> Result<(Vec<u8>, usize), Error> {
    let mut out = Vec::with_capacity(contents.len());
    let mut count = 0;
    // The search skips a byte order mark, so `^` has to match after it here too.
    let body = contents.strip_prefix(BOM).unwrap_or(contents);
    out.extend_from_slice(&contents[..contents.len() - body.len()]);
    let mut captures = matcher.new_captures().map_err(Error::message)?;
    for line in body.split_inclusive(|&byte| byte == b'\n') {
        let end = line
            .iter()
            .rposition(|byte| !b"\r\n".contains(byte))
            .map_or(0, |last| last + 1);
        let text = &line[..end];
        let mut copied = 0;
        matcher
            .captures_iter(text, &mut captures, |found| {
                let Some(range) = found.get(0).filter(|range| !range.is_empty()) else {
                    return true;
                };
                out.extend_from_slice(&text[copied..range.start()]);
                if options.regex {
                    let index = |name: &str| matcher.capture_index(name);
                    found.interpolate(index, text, replacement.as_bytes(), &mut out);
                } else {
                    out.extend_from_slice(replacement.as_bytes());
                }
                copied = range.end();
                count += 1;
                true
            })
            .map_err(Error::message)?;
        out.extend_from_slice(&line[copied..]);
    }
    Ok((out, count))
}

/// Replaces every match in `text`, an open tab's contents.
#[tauri::command(async)]
pub fn replace_in_text(text: &str, query: &str, options: SearchOptions, replacement: &str) -> Result<Replaced, Error> {
    let (out, count) = replace(text.as_bytes(), &matcher(query, &options)?, &options, replacement)?;
    let text = String::from_utf8(out).map_err(Error::message)?;
    Ok(Replaced { text, count })
}

/// Replaces every match in the files `paths`, writing only the files that change. Files with a NUL byte
/// (binary or UTF-16) are left alone, and so are symlinks, which a file can have become since the search.
/// Stops at the first file that can't be read or written.
#[tauri::command(async)]
pub fn replace_in_files(
    paths: Vec<PathBuf>,
    query: &str,
    options: SearchOptions,
    replacement: &str,
) -> Result<ReplaceSummary, Error> {
    let matcher = matcher(query, &options)?;
    let mut summary = ReplaceSummary { files: 0, matches: 0 };
    for path in paths {
        if path.is_symlink() {
            continue;
        }
        let failed = |e: std::io::Error| Error::path(&path, e);
        let contents = std::fs::read(&path).map_err(failed)?;
        if contents.contains(&0) {
            continue;
        }
        let (out, count) = replace(&contents, &matcher, &options, replacement)?;
        if count == 0 {
            continue;
        }
        if out != contents {
            std::fs::write(&path, out).map_err(failed)?;
        }
        summary.files += 1;
        summary.matches += count;
    }
    Ok(summary)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::fs::tests::{folder, repo};
    use std::time::SystemTime;

    /// Each matching line as (file relative to the folder, line number, text, ranges), and the summary.
    type Found = (Vec<(String, u64, String, Vec<(usize, usize)>)>, SearchSummary);

    fn found(root: &Path, query: &str, options: SearchOptions) -> Found {
        let prefix = format!("{}/", root.display());
        let mut lines = Vec::new();
        let summary = find(root, query, &options, &AtomicBool::new(false), |file| {
            let path = file.path.strip_prefix(&prefix).unwrap();
            lines.extend(
                file.lines
                    .into_iter()
                    .map(|l| (path.to_string(), l.line, l.text, l.ranges)),
            );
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
        assert_eq!(
            summary,
            SearchSummary {
                matches: 3,
                truncated: false
            }
        );
    }

    #[test]
    fn ignores_case_unless_asked() {
        let dir = folder(&[("a", "Word\nword\n")]);

        assert_eq!(texts(dir.path(), "word", SearchOptions::default()), ["Word", "word"]);
        assert_eq!(
            texts(
                dir.path(),
                "word",
                SearchOptions {
                    case: true,
                    ..Default::default()
                }
            ),
            ["word"]
        );
    }

    #[test]
    fn matches_whole_words_when_asked() {
        let dir = folder(&[("a", "sword\na word.\n")]);

        assert_eq!(
            texts(
                dir.path(),
                "word",
                SearchOptions {
                    word: true,
                    ..Default::default()
                }
            ),
            ["a word."]
        );
    }

    #[test]
    fn takes_the_query_as_a_regex_when_asked() {
        let dir = folder(&[("a", "fn one\r\nfn two()\r\n")]);

        assert_eq!(
            texts(
                dir.path(),
                r"fn \w+$",
                SearchOptions {
                    regex: true,
                    ..Default::default()
                }
            ),
            ["fn one"]
        );
    }

    #[test]
    fn skips_ignored_and_binary_files() {
        let dir = repo(&[
            (".gitignore", "*.log\n"),
            ("app.log", "hit"),
            ("image", "hit\n\0"),
            ("kept", "hit"),
        ]);

        let (lines, _) = found(dir.path(), "hit", SearchOptions::default());

        assert_eq!(lines.iter().map(|line| line.0.as_str()).collect::<Vec<_>>(), ["kept"]);
    }

    #[test]
    fn skips_symlinks() {
        let outside = folder(&[("b.txt", "hit outside")]);
        let dir = folder(&[("a.txt", "hit")]);
        std::os::unix::fs::symlink(outside.path().join("b.txt"), dir.path().join("link.txt")).unwrap();

        assert_eq!(texts(dir.path(), "hit", SearchOptions::default()), ["hit"]);
    }

    #[test]
    fn stops_at_the_cap_and_says_so() {
        let full = "x\n".repeat(MAX_MATCHES);
        let dir = folder(&[("a", &full)]);

        assert_eq!(
            found(dir.path(), "x", SearchOptions::default()).1,
            SearchSummary {
                matches: MAX_MATCHES,
                truncated: false
            }
        );

        std::fs::write(dir.path().join("b"), "x x").unwrap();
        let (lines, summary) = found(dir.path(), "x", SearchOptions::default());

        assert_eq!(lines.len(), MAX_MATCHES);
        assert_eq!(
            summary,
            SearchSummary {
                matches: MAX_MATCHES,
                truncated: true
            }
        );
    }

    #[test]
    fn keeps_path_order_over_many_files_and_cuts_the_file_that_passes_the_cap() {
        let names: Vec<String> = (0..300).map(|i| format!("a/{i:03}")).collect();
        let mut files: Vec<(&str, &str)> = names.iter().map(|name| (name.as_str(), "x")).collect();
        let rest = "x\n".repeat(MAX_MATCHES - names.len() - 1);
        files.extend([("a-b", rest.as_str()), ("a.txt", "x x"), ("b", "x")]);
        let dir = folder(&files);

        let (lines, summary) = found(dir.path(), "x", SearchOptions::default());

        let paths: Vec<&str> = lines.iter().map(|line| line.0.as_str()).collect();
        assert_eq!(paths[..names.len()], names);
        assert!(paths[names.len()..paths.len() - 1].iter().all(|path| *path == "a-b"));
        assert_eq!(
            lines.last().unwrap(),
            &("a.txt".to_string(), 1, "x x".to_string(), vec![(0, 1)])
        );
        assert_eq!(
            summary,
            SearchSummary {
                matches: MAX_MATCHES,
                truncated: true
            }
        );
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
    fn a_search_can_be_cancelled_by_its_id_only_while_it_runs() {
        let searches = Searches::default();

        searches.run(1, |cancelled| {
            searches.cancel(2);
            assert!(!cancelled.load(Ordering::Relaxed));
            searches.cancel(1);
            assert!(cancelled.load(Ordering::Relaxed));
        });

        assert!(searches.0.lock().unwrap().is_empty());
    }

    #[test]
    fn leaves_queued_files_unread_once_the_search_stops() {
        let dir = folder(&[("a", "x")]);
        let matcher = matcher("x", &SearchOptions::default()).unwrap();

        for (cancelled, over) in [(true, false), (false, true)] {
            let (jobs, queued) = sync_channel(1);
            let (sender, results) = sync_channel(1);
            jobs.send((0, vec![dir.path().join("a")])).unwrap();
            drop(jobs);

            work(
                &matcher,
                &Mutex::new(queued),
                sender,
                &AtomicBool::new(cancelled),
                &AtomicBool::new(over),
            );

            assert!(results.recv().is_err());
        }
    }

    #[test]
    fn an_empty_query_finds_nothing_and_a_bad_regex_is_an_error() {
        let dir = folder(&[("a", "x")]);
        let regex = SearchOptions {
            regex: true,
            ..Default::default()
        };

        assert_eq!(texts(dir.path(), "", SearchOptions::default()), Vec::<String>::new());
        assert!(find(dir.path(), "(", &regex, &AtomicBool::new(false), |_| {}).is_err());
    }

    fn replaced(text: &str, query: &str, options: SearchOptions, replacement: &str) -> (String, usize) {
        let replaced = replace_in_text(text, query, options, replacement).unwrap();
        (replaced.text, replaced.count)
    }

    #[test]
    fn replaces_a_literal_in_any_case_and_keeps_line_breaks() {
        let result = replaced("A.b a.b\r\naxb\na.b", "a.b", SearchOptions::default(), "$0");

        assert_eq!(result, ("$0 $0\r\naxb\n$0".to_string(), 3));
    }

    #[test]
    fn replaces_only_what_the_toggles_match() {
        let options = SearchOptions {
            case: true,
            word: true,
            ..Default::default()
        };

        assert_eq!(
            replaced("word Word sword", "word", options, "x"),
            ("x Word sword".to_string(), 1)
        );
    }

    #[test]
    fn expands_groups_in_a_regex_replacement_line_by_line() {
        let options = SearchOptions {
            regex: true,
            ..Default::default()
        };

        let result = replaced("fn one\r\nfn two\n", r"^fn (\w+)$", options, "$1()");

        assert_eq!(result, ("one()\r\ntwo()\n".to_string(), 2));
    }

    #[test]
    fn replaces_in_files_without_touching_files_that_have_no_match_or_are_binary() {
        let dir = folder(&[("hit", "\u{feff}old\nold\n"), ("miss", "new\n"), ("binary", "old\0")]);
        let paths = ["hit", "miss", "binary"].map(|name| dir.path().join(name));
        let past = SystemTime::UNIX_EPOCH;
        std::fs::File::options()
            .write(true)
            .open(&paths[1])
            .unwrap()
            .set_modified(past)
            .unwrap();
        let options = SearchOptions {
            regex: true,
            ..Default::default()
        };

        let summary = replace_in_files(paths.to_vec(), "^old", options, "new").unwrap();

        assert_eq!(summary, ReplaceSummary { files: 1, matches: 2 });
        assert_eq!(std::fs::read_to_string(&paths[0]).unwrap(), "\u{feff}new\nnew\n");
        assert_eq!(std::fs::metadata(&paths[1]).unwrap().modified().unwrap(), past);
        assert_eq!(std::fs::read(&paths[2]).unwrap(), b"old\0");
    }

    #[test]
    fn a_replace_that_fails_partway_names_the_file_and_stops_there() {
        let dir = folder(&[("a", "old"), ("locked", "old"), ("z", "old")]);
        let paths = ["a", "locked", "z"].map(|name| dir.path().join(name));
        let mut permissions = std::fs::metadata(&paths[1]).unwrap().permissions();
        permissions.set_readonly(true);
        std::fs::set_permissions(&paths[1], permissions).unwrap();

        let error = replace_in_files(paths.to_vec(), "old", SearchOptions::default(), "new").unwrap_err();

        assert!(error.to_string().contains(&*paths[1].to_string_lossy()), "{error}");
        assert_eq!(
            paths.map(|path| std::fs::read_to_string(path).unwrap()),
            ["new", "old", "old"]
        );
    }

    #[test]
    fn does_not_replace_through_a_symlink() {
        let outside = folder(&[("b.txt", "old")]);
        let dir = folder(&[]);
        let link = dir.path().join("link.txt");
        std::os::unix::fs::symlink(outside.path().join("b.txt"), &link).unwrap();

        let summary = replace_in_files(vec![link], "old", SearchOptions::default(), "new").unwrap();

        assert_eq!(summary, ReplaceSummary { files: 0, matches: 0 });
        assert_eq!(std::fs::read_to_string(outside.path().join("b.txt")).unwrap(), "old");
    }
}

#[cfg(test)]
mod bench {
    use super::*;
    use crate::bench::{folder, generated, time};

    const ABSENT: &str = "zzqx_no_such_text";

    fn search(root: &Path, query: &str) -> Vec<FileMatches> {
        let mut found = Vec::new();
        let options = SearchOptions::default();
        find(root, query, &options, &AtomicBool::new(false), |file| found.push(file)).unwrap();
        found
    }

    #[test]
    #[ignore = "bench: `make bench`"]
    fn bench_search_no_match() {
        let (root, _guard) = folder();

        time("search no match", || search(&root, ABSENT));
    }

    #[test]
    #[ignore = "bench: `make bench`"]
    fn bench_search_common() {
        let (root, _guard) = folder();

        time("search common", || search(&root, "fn "));
    }

    #[test]
    #[ignore = "bench: `make bench`"]
    fn bench_searches_at_once() {
        let (root, _guard) = folder();

        time("searches at once", || {
            std::thread::scope(|scope| {
                for query in ["fn ", "value", "return", ABSENT] {
                    let root = &root;
                    scope.spawn(move || search(root, query));
                }
            });
        });
    }

    /// Always on the generated folder: it writes.
    #[test]
    #[ignore = "bench: `make bench`"]
    fn bench_replace_in_files() {
        let dir = generated();
        let paths: Vec<PathBuf> = search(dir.path(), "marker_old")
            .into_iter()
            .map(|file| file.path.into())
            .collect();
        let (mut from, mut to) = ("marker_old", "marker_new");

        time("replace_in_files", || {
            let summary = replace_in_files(paths.clone(), from, SearchOptions::default(), to).unwrap();
            assert_eq!(summary.files, paths.len());
            std::mem::swap(&mut from, &mut to);
        });
    }
}
