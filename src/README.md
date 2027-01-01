# Frontend standards

Svelte 5 and TypeScript. A rule marked **(pending)** is the target of the `arch` task and today's code doesn't meet it
yet: follow it in new code.

## Layout

`src/lib/<area>/`, one folder per area, named with a lowercase singular noun. Areas are in three layers, plus two
helpers below them:

| Layer | Areas | May import |
| --- | --- | --- |
| app | `app` (shell, lifecycle, toasts), `session` | everything |
| features | `tree`, `search`, `quickopen`, `terminal` | core and `ui`, never another feature |
| core | `editor`, `git`, `workspace`, `settings`, `keys`, `icons` | core and `ui`, never a feature or app |
| helpers | `ui` (shared widgets, CSS), `fonts` | nothing above them |

- One exception: the `workspace` model holds each feature's state, so it imports the features' logic files
  (`*.svelte.ts`, `*.ts`), never their components.
- **(pending)** `app`, `ui` and `git` exist and hold their files; no core file imports a feature or app.
- **(pending)** ESLint enforces the layers.

## Files

- Components are `PascalCase.svelte`: rendering and local UI state.
- Components export nothing: no functions or shared state, from the module script or the instance. Shared logic and
  state live in `.ts` files. **(pending)**
- `<script module>` only registers commands, where doing it in a `.ts` file would create an import cycle.
- Rune stores are `camelCase.svelte.ts`, named for what they hold; pure logic is `camelCase.ts`.

## IPC

- `<area>/api.ts` holds typed wrappers and is the only place that calls `invoke`. A function is the camelCase of its
  Rust command (`readFile` for `read_file`), and the Rust return types are declared there. **(pending)**

## State

- Runes only, no `svelte/store`. Prefer `$derived` to `$effect`; effects only sync with IPC or the DOM.
- `$state.raw` for big lists.
- Drop stale replies with call counters or `sharedRuns`.
- Errors shown to the user go in the area's `<area>Status = $state({ error: "" })`, which the toasts list.
  **(pending:** the workspace's is `folderStatus`, in `FolderPicker.svelte`**)**

## Names

- Command ids (`area.action`), settings keys (`area.camelCase`) and events (kebab-case) appear in the user's config
  files or cross to Rust: don't rename them.

## Tests

- `<file>.test.ts` beside the source, test names are sentences, mock only `@tauri-apps/api/*`.
