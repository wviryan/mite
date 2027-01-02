# Guide

## Folders and git

Each open folder has its own tree, editor tabs and terminals; switching folders keeps them and the shells keep running.

- **Cmd+O** opens a folder. In a git repository it offers the worktrees that aren't open, **New worktree…** and
  **Other folder…**. A new worktree gets a new branch from HEAD in `<main checkout>-<branch>`, plus the ignored files
  listed in the main checkout's `.worktreeinclude` (gitignore syntax).
- Dropping a folder from Finder or the tree on the folder bar opens it. Files dropped from Finder on the tree are
  copied there; dropped on a terminal, their paths are typed at the cursor, escaped for the shell.
- **Cmd+Shift+W** (or ×) closes the folder: its terminals are killed, and mite asks about unsaved files.

The status bar shows the branch. Click it to switch: local and remote branches, newest commit first, filtered as you
type. Picking a remote branch creates a local one tracking it; one marked **worktree** opens that worktree instead. The
button beside the branch fetches all remotes and drops branches deleted there. mite never asks for a password, so a
fetch that needs one fails.

In a repository with a commit, changes are marked against a base commit, HEAD by default; click it in the middle of the
status bar to pick one of the last 8. With a picked commit, the **Commit diff** setting shows the changes since that
commit (**Since commit**, the default) or **This commit only**: then the tree marks just the files the commit changed,
and the editor margin marks the lines it wrote that no later change rewrote.

- The tree colors new files green, changed files and their folders yellow, and deleted files red; files also get an
  A, M or D after the name. A deleted file opens
  read-only.
- The editor margin shows green (added) and yellow (changed) bars and red triangles (deleted lines). Files missing from
  the base, or over about 1 MB, get none.
- Long lines wrap, and the wrapped rows start under the line's indentation.
- In Markdown, Enter on a numbered task (`- [ ] 11.`) starts the next one (`12.`); on an empty one it ends the list.

Errors show at the bottom right until closed or until the action succeeds.

## Files

**Cmd+P** opens a file by part of its name. It lists no ignored files, except ones already open.

In the tree:

- A click opens a preview tab (italics), which the next preview replaces. Editing or saving it, or double-clicking
  its tab, keeps it.
- Arrows move; Left and Right close and open folders; Shift+Up/Down extends the selection (as do Shift+click and
  Cmd+click); Space or Cmd+Down opens.
- Double-click or **Enter** renames (Esc cancels). **Cmd+N** / **Cmd+Shift+N** name a new file or folder.
- **Cmd+Backspace** moves the selection to the Trash without asking, while the tree has keyboard focus.
- Drag rows onto a folder to move them (Esc cancels). Renames and moves never overwrite, and open tabs follow.
- Right-click also offers Reveal in Finder, Copy Path, Copy Relative Path and Open in Terminal.
- Ignored files are dimmed; **Cmd+Shift+.** hides or shows them. The button above the tree closes all folders.

## Search in files

**Cmd+Shift+F** swaps the tree for a search of the folder. Click a match to open it, or a file name to fold it. The
toggles inside the field are **Aa** (match case), **.\*** (regular expression) and **ab** (whole word). Ignored and binary files and
symlinks are skipped, unsaved edits are not seen, and it stops after 5000 matches.

The chevron left of the field shows a replace field and, beside it, the **Replace all** button, which asks first. Open files change in their tab, unsaved (**Cmd+Z** undoes);
closed files are written to disk with no undo. With a regular expression, `$1` and `$name` stand for groups. It is
disabled when the search hit the limit.

## Editing

- **Cmd+S** saves; ● marks unsaved edits. **Cmd+W** closes the tab, asking if it is unsaved.
- **Cmd+Alt+Right/Left** steps through editor and terminal tabs.
- **Cmd+Z** / **Cmd+Shift+Z** undo and redo while the editor has focus.
- **Cmd+F** finds and replaces (**Enter** next, **Shift+Enter** previous, **Esc** closes), **Cmd+D** selects the next
  occurrence, **Cmd+/** toggles a comment.
- **Cmd+E** switches a Markdown or SVG file between text and rendered view; an SVG opens rendered.
- Files over 10 MB ask before opening.

When a file changes on disk, a tab without edits reloads (Cmd+Z brings the old text back) and one with edits asks
**Reload** or **Keep mine**. If it is deleted, the tab closes, or stays as unsaved if it had edits.

## Terminals

Terminals run your login shell. Only Cmd shortcuts go to mite; Ctrl, Alt and Esc go to the shell.

- **Cmd+J** swaps between editor and terminals, **Cmd+T** opens a terminal, **Cmd+W** closes it. A shell that exits
  cleanly closes its tab; otherwise the tab stays and shows the exit code.
- Each terminal keeps 10,000 lines of scrollback.
- **Cmd+K** clears the screen and scrollback, except in full-screen programs (vim, less).
- **Cmd+F** finds: **Enter** goes to the next older match, **Shift+Enter** to the newer one, **Esc** closes.
- **Shift+Enter** inserts a newline (Claude Code, zsh); **Cmd+Backspace** sends Ctrl+U.
- **Cmd+Left/Right** go to the line's start and end, **Option+Left/Right** move by word, **Option+fn+Delete** deletes
  the next word.
- **Cmd+Up/Down** scroll to the top and bottom of the scrollback.
- **Cmd+click** opens a URL, or a file path (with `:line:column`).
- A tab's × turns into ● when a hidden terminal rings the bell.
- A title that starts with ✳ or a braille spinner (Claude Code) shows as a dot before the name: gray when idle, blue
  and pulsing while working.

## Quitting

**Cmd+Q** and the window's close button quit after asking about unsaved files. Quitting from the Dock or logging out
does **not** ask. The next start reopens folders, editor tabs, cursors and terminals (as fresh shells).

## Settings

**Cmd+,** shows the settings; Cmd+, or Esc goes back. Set the code font, editor and terminal font sizes, tab width and
shortcuts there. Changes apply at once. To record a shortcut, click it and press the keys (with Cmd, Ctrl or Alt, or an
F key). **Pass to terminal** leaves a shortcut to the shell while a terminal has focus.

The files in `~/Library/Application Support/dev.mite.app/` can also be edited by hand, symlinks included.
`settings.json`:

```json
{ "code.font": "Menlo", "editor.fontSize": 17, "editor.tabWidth": 4, "terminal.fontSize": 14 }
```

`keybindings.json` (modifiers are `Cmd`, `Ctrl`, `Alt`, `Shift`; `""` unbinds):

```json
{
  "quickOpen.show": "Cmd+Shift+O",
  "terminal.toggle": { "chord": "Cmd+Shift+J", "passToTerminal": true }
}
```

| Command              | Default         |
| -------------------- | --------------- |
| `workspace.open`     | Cmd+O           |
| `workspace.close`    | Cmd+Shift+W     |
| `quickOpen.show`     | Cmd+P           |
| `search.toggle`      | Cmd+Shift+F     |
| `file.save`          | Cmd+S           |
| `tab.close`          | Cmd+W           |
| `tab.next`           | Cmd+Alt+ArrowRight |
| `tab.previous`       | Cmd+Alt+ArrowLeft |
| `edit.undo`          | Cmd+Z           |
| `edit.redo`          | Cmd+Shift+Z     |
| `markdown.toggle`    | Cmd+E           |
| `tree.toggleIgnored` | Cmd+Shift+.     |
| `tree.up`            | ArrowUp         |
| `tree.down`          | ArrowDown       |
| `tree.collapse`      | ArrowLeft       |
| `tree.expand`        | ArrowRight      |
| `tree.extendUp`      | Shift+ArrowUp   |
| `tree.extendDown`    | Shift+ArrowDown |
| `tree.open`          | Space           |
| `tree.openFinder`    | Cmd+ArrowDown   |
| `tree.rename`        | Enter           |
| `tree.trash`         | Cmd+Backspace   |
| `tree.newFile`       | Cmd+N           |
| `tree.newFolder`     | Cmd+Shift+N     |
| `terminal.toggle`    | Cmd+J           |
| `terminal.newTab`    | Cmd+T           |
| `terminal.clear`     | Cmd+K           |
| `terminal.find`      | Cmd+F           |
| `settings.toggle`    | Cmd+,           |
