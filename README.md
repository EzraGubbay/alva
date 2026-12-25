# Alva

A small, fast, tabbed Markdown viewer and editor for macOS. Double-click a `.md` file and read it or type in it, with math, in a quiet serif page.

The name is the Hebrew עלווה, "foliage": each Markdown file is one leaf, and a window of tabs is the foliage.

## What it does

Alva opens Markdown files from Finder, the Dock, drag and drop or `⌘O` as tabs, and reopens the tabs you had the next time it starts. Each tab has three views:

- **Edit** (the default): the document renders as you type. Markdown's markers appear only where the caret is: put the caret in a bold word and its `**` show; move away and they go. Bullets, quote marks, checkboxes, images and tables never turn back into source. Display math, Mermaid diagrams and HTML blocks show their result until you click into them.
- **Reading** (`⌃⌘R`): fully rendered and read-only.
- **Raw** (`⌥⌘S`): the file as plain Markdown source.

It renders math (MathJax, with your own macros under Format → Math Macros…), Mermaid diagrams, callouts, algorithm blocks, highlighted code, task lists, tables, front matter, `==highlight==` and `[[wiki links]]`. Typing `\` in a formula suggests TeX names. Find and replace is `⌘F` and `⌥⌘F`.

Saving (`⌘S`) never changes what you did not edit: line endings, a byte-order mark and the final newline stay as they were. A file that changes on disk reloads in place. Light and dark themes follow the system or the Theme menu. View → Line Width sets how wide lines get in the Edit and Reading views (Standard, Wide or Full Window), for every document.

**File → Export as PDF…** (`⇧⌘P`) writes the document as the Reading view shows it, without its front matter, always in light colours and on your Mac's default paper size. `\newpage` (or `\pagebreak`, `\clearpage`) in a paragraph of its own starts a new page, as it does in pandoc.

### Shortcuts

| Action | Keys | Action | Keys |
|---|---|---|---|
| Bold / italic | `⌘B` / `⌘I` | Strikethrough / highlight | `⌘D` / `⇧⌘H` |
| Inline code / link | `⌃⌘C` / `⌘L` | Inline / display math | `⌘E` or `⌘M` / `⇧⌘E` or `⇧⌘M` |
| Heading 1–6 / plain | `⌘1`–`⌘6` / `⌘0` | Heading level up / down | `⌘+` / `⌘-` |
| Quote | `⌥⌘Q` | Bullet / numbered / task list | `⌥⌘U` / `⌥⌘O` / `⌥⌘X` |
| Code block | `⌥⌘C` | Table / horizontal rule | `⇧⌘T` / `⌥⌘-` |
| New tab / window | `⌘T` / `⌘N` | Next / previous tab | `⌃Tab` / `⌃⇧Tab` |
| Text size | `⌃⌘+` / `⌃⌘-` / `⌃⌘0` | Go to tab 1–9 | `⌃1`–`⌃9` |

## Design

- **Shell:** Rust with [Tauri 2](https://tauri.app), which uses the system web view, so there is no bundled browser.
- **Interface:** TypeScript with no framework.
- **Editor:** [CodeMirror 6](https://codemirror.net). The document stays plain text, so saving cannot reformat a file.

It only views and edits local Markdown files. It has no accounts, no network features and no AI.

## Build

You need Rust, Node 22 or later, pnpm and Xcode's command line tools.

```sh
pnpm install
pnpm tauri build
```

The app and a disk image appear under `src-tauri/target/release/bundle/`. Builds are not notarised yet, so macOS asks for confirmation the first time one is opened (System Settings → Privacy & Security → Open Anyway).

For development, `pnpm tauri dev` runs the app with live reload.

## Tests

```sh
pnpm test
cargo test --manifest-path src-tauri/Cargo.toml
```

## Speed

Speed is a feature, and it is measured against a release build:

```sh
pnpm tauri build --bundles app
pnpm fixtures
pnpm bench
```

The benchmark opens generated files the way Finder does and records the time from just before the open until the text has been painted in the right font. It reports the median and 95th percentile for a cold open and warm opens (20 runs each), switching tabs (20 switches), typing in a 1 MB file (200 keystrokes), and the bundle size. A run whose report is not the expected document, painted visibly, is counted as lost and listed with its reason. It launches and quits the app many times, so leave the Mac alone while it runs.

| Moment | Target | Must not exceed |
|---|---|---|
| Open a file, app not running | 400 ms | 700 ms |
| Open a file, app running with a window | 100 ms | 150 ms |
| Open a file, app running without a window | 220 ms | 300 ms |
| Switch to an open tab | 30 ms | 50 ms |
| Keystroke to screen in a 1 MB file (p95) | 16 ms | 33 ms |
| App bundle size | 15 MB | 25 MB |

## Licence

[MIT](LICENSE). The bundled fonts are under the SIL Open Font License; see [`public/fonts/LICENSE.txt`](public/fonts/LICENSE.txt).
