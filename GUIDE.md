# Using mite

mite is a small macOS editor: a file tree, editor tabs and terminals, with one tab per open folder.

## Start

You need macOS, Node 26 or newer, Rust and git.

```sh
npm install
npm run tauri dev
```

To build an app instead, run `npm run tauri build`; `mite.app` lands in `src-tauri/target/release/bundle/macos/`.
The app's binary takes a folder to open:

```sh
mite.app/Contents/MacOS/mite /path/to/project
```

Without one, click **Open folder** or press Cmd+O.

## Folders and worktrees

Each open folder has its own tab at the top, with its own file tree, editor tabs and terminals. Switching folders
keeps all of them, and the shells keep running.

- **Cmd+O** opens a folder. In a git repository it first lists the worktrees that aren't open yet; pick one, or
  **Other folder…**.
- **Cmd+Shift+W** (or ×) closes the current folder. Its terminals are killed, and mite asks about unsaved files.

### Status bar

In a git repository the folder tab and the left end of the bottom bar show the branch (a short commit hash when
HEAD is detached). The base commit for change marks sits in the middle (see Git changes), and the gear at the
bar's right end opens the settings.

Click the branch in the bottom bar to switch. The list shows local and remote branches, newest commit first, with a ✓
on the current one: type to filter, arrow keys move, Enter picks and Esc closes. It opens at once, then fetches all
remotes and drops branches deleted there. Picking a remote branch creates a local one that tracks it. Picking a branch
marked **worktree**, checked out in another worktree, opens that worktree's folder, or focuses its tab when it is open.
mite never asks for a password; a fetch that needs one, and a switch git refuses, show as errors.

Errors, such as a failed save or a broken settings file, show as a message at the bottom right. It stays until you
close it with × or the same action succeeds.

## Files

Click a file in the tree to open it, or press **Cmd+P** and type part of its name. Arrow keys move, Enter opens,
Esc closes.

- A click in the tree opens a preview tab, in italics, which the next preview replaces. Editing or saving the file,
  or double-clicking its tab, keeps it.
- After a click in the tree, the arrow keys move through it: Left and Right close and open folders (Left also goes
  to the parent), Shift+Up and Shift+Down extend the selection, and Space or Cmd+Down opens the row.
- The button above the tree closes all open folders.
- Files ignored by git are dimmed in the tree; **Cmd+Shift+.** hides or shows them. Cmd+P never lists them.
- Double-click a file or folder, or press **Enter** on it in the tree, to rename it. Enter or a click elsewhere
  keeps the new name, Esc cancels. Open tabs follow, and an existing name is never overwritten.
- **Cmd+Backspace** moves the selected files and folders to the Trash, without asking. It works while the tree has
  the keyboard; clicking a file hands it to the editor, so select with Cmd+click or the arrow keys.
- Drag the selected files and folders onto a folder to move them there; dropped on a file, they go into its
  folder. Open tabs follow, Esc cancels, and a name already there stops the move.
- **Cmd+N** and **Cmd+Shift+N** name a new file or folder in the tree. It updates by itself.

### Git changes

In a git repository with a commit, changes are marked against a base commit, the last one (HEAD) by default. Click the
base in the middle of the status bar to pick an earlier one from the last 50 commits: type part of a subject or
hash to filter, arrow keys move, Enter picks and Esc closes. The current base has a ✓.

- The tree colors new files green and changed files yellow, and folders holding changes yellow.
- The editor's left margin shows a green bar beside added lines, a yellow bar beside changed lines and a red triangle
  where lines were deleted. The marks follow your typing. Files the base commit doesn't have, and files over about
  1 MB, have none.

## Search in files

**Cmd+Shift+F** swaps the file tree for a search of the current folder, and back. Results are grouped by file; click
one to open the file at that line. Click a file's name to fold or unfold its lines.

- **Aa** matches case, **.\*** takes the query as a regular expression, **ab** matches whole words only.
- Files ignored by git, binary files and symlinks are skipped. The search reads the files on disk, so unsaved edits are not
  seen. It stops after 5000 matches.
- **Replace all** asks first, then replaces in the files listed. Open files change in their tab, unsaved, and
  **Cmd+Z** in the editor undoes them; until saved they still show up in the search. Closed files are written to disk,
  which mite can't undo. It is disabled when the search stopped at the limit; narrow the search first.

## Editing

- **Cmd+S** saves. A ● on a tab means unsaved edits.
- **Cmd+W** (or × / ●) closes the file; with unsaved edits mite asks what to do.
- **Cmd+Z** undoes, **Cmd+Shift+Z** redoes. They change the file only while the cursor is in the editor; in the search
  box, other fields and the terminal they leave it alone.
- **Cmd+F** finds and replaces in the current file, **Cmd+D** selects the next occurrence, **Cmd+/** toggles a
  comment.
- In the find bar, **Enter** goes to the next match, **Shift+Enter** to the previous one and **Esc** closes it.
  **Aa**, **.\*** and **ab** work as in [Search in files](#search-in-files).

When a file changes outside mite (a `git switch`, a formatter, an agent):

- A tab without unsaved edits reloads. Cmd+Z brings the old text back.
- A tab with unsaved edits asks: **Reload** or **Keep mine**.
- If the file was deleted, the tab closes; with unsaved edits it stays open as unsaved.

## Terminals

- **Cmd+J** swaps between the editor and the terminals.
- **Cmd+T** opens a new terminal in the folder.
- **Cmd+K** clears the terminal and its scrollback, keeping the prompt line. It does nothing while
  a full-screen program such as vim or less is showing.
- **Cmd+F** opens a find bar under the terminal. **Enter** goes to the next older match, **Shift+Enter** to the newer
  one and **Esc** in the bar closes it.
- **Cmd+W** closes the terminal while the terminals show. Ctrl+W goes to the shell.
- **Shift+Enter** inserts a newline (in Claude Code and zsh) instead of submitting.

Terminals run your login shell. In a terminal only Cmd shortcuts go to mite; Ctrl, Alt and Esc go to the shell.
When a shell exits, close its tab with Cmd+W or ×.

## Quitting

**Cmd+Q** and the window's close button quit mite, after asking about unsaved files. Cmd+W never does. Quitting from the
Dock or logging out does **not** ask.

The next start reopens your folders, editor tabs, cursors and terminals (as fresh shells).

## Settings

**Cmd+,** shows the settings in place of the editor; Cmd+, again or Esc goes back. Pick the code font and set the editor font size,
tab width and terminal font size there, and tick **Pass to terminal** to leave a shortcut to the shell while a terminal has focus.
Shortcuts are grouped by area. Click one and press the new keys to change it (Esc cancels); a key another command
already has asks before it replaces it.
**Reset** brings back a default. Changes apply at once.

They are saved in `~/Library/Application Support/dev.mite.app/settings.json`, which you can also edit by hand (also
through a symlink, at its target):

```json
{ "editor.fontSize": 17, "editor.tabWidth": 4, "terminal.fontSize": 14 }
```

## Shortcuts

To change shortcuts, edit `keybindings.json` in the same folder:

```json
{
  "quickOpen.show": "Cmd+E",
  "terminal.toggle": { "chord": "Cmd+Shift+J", "passToTerminal": true }
}
```

Modifiers are `Cmd`, `Ctrl`, `Alt` and `Shift`. `passToTerminal` leaves the key to the shell while a terminal has
focus. Mistakes and clashes show as an error message at the bottom right.

| Command                | Default     |
| ---------------------- | ----------- |
| `workspace.open`       | Cmd+O       |
| `workspace.close`      | Cmd+Shift+W |
| `quickOpen.show`       | Cmd+P       |
| `search.toggle`        | Cmd+Shift+F |
| `file.save`            | Cmd+S       |
| `tab.close`            | Cmd+W       |
| `edit.undo`            | Cmd+Z       |
| `edit.redo`            | Cmd+Shift+Z |
| `tree.toggleIgnored`   | Cmd+Shift+. |
| `tree.up`              | ArrowUp     |
| `tree.down`            | ArrowDown   |
| `tree.collapse`        | ArrowLeft   |
| `tree.expand`          | ArrowRight  |
| `tree.extendUp`        | Shift+ArrowUp |
| `tree.extendDown`      | Shift+ArrowDown |
| `tree.open`            | Space       |
| `tree.openFinder`      | Cmd+ArrowDown |
| `tree.rename`          | Enter       |
| `tree.trash`           | Cmd+Backspace |
| `terminal.toggle`      | Cmd+J       |
| `terminal.newTab`      | Cmd+T       |
| `terminal.clear`       | Cmd+K       |
| `terminal.find`        | Cmd+F       |
| `settings.toggle`      | Cmd+,       |
