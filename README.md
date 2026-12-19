# Thinking Desk · Graph Notes App

A small static web app (plain HTML/CSS/JS, no build step) to browse a folder of
Markdown notes with a file explorer, note tabs and a force-directed **graph
view** of the links between notes. Everything runs **entirely in the user's
browser**: there is no backend, so it can be published on GitHub Pages as-is.

## Note sources

The app reads notes from one of two sources, chosen in the app (⚙ button):

- **📂 Carpeta local** — open any folder on your computer, VS Code style.
  - In Chrome/Edge it uses the [File System Access API](https://developer.mozilla.org/en-US/docs/Web/API/File_System_Access_API):
    the chosen folder is remembered between sessions (handle stored in
    IndexedDB, only after your permission grant).
  - In other browsers it falls back to the standard folder picker
    (`<input webkitdirectory>`); it works the same, but the folder must be
    picked again after a reload.
  - The picked folder **is** the root: the explorer cannot go above it.
- **🐙 Repositorio de GitHub** — public or private.
  - Public repos are read through `raw.githubusercontent.com` (no token
    needed, not rate-limited).
  - Private repos need a **fine-grained personal access token** with
    `contents: read` on that repo. The token is stored only in the browser's
    localStorage and is only ever sent to `api.github.com`; revoke it anytime
    from your GitHub settings.
  - The repo can also be fixed via URL parameters:
    `?source=github&owner=…&repo=…&branch=…&root=notes`

In both cases all paths inside the app are relative to the source root
(the picked folder, or the notes folder inside the repo).

## Views

- **Sidebar** (hideable with ☰): file explorer rooted at the source root.
- **Tabs** (main area, `+` button):
  - **Markdown tab**: a note rendered pretty (marked + DOMPurify) or as plain
    text. Internal links to other `.md` notes open in new tabs; images and other
    files resolve relative to the note. Read-only for now (no editing).
  - **Graph tab**: every `.md` note is a node; edges are Markdown links
    `[text](note.md)` and wikilinks `[[Note]]` between notes. Click a node to
    open it, double-click to centre it, drag nodes to rearrange, drag the
    background to pan, mouse wheel to zoom, hover to highlight neighbours, and
    the search box to find/centre notes.

## Publishing on GitHub Pages

1. Make the repository **public** (Settings → General → Danger Zone →
   *Change visibility* → Public). Free Pages for private repos would need a
   paid plan.
2. Settings → Pages → *Deploy from a branch* → branch `main`, folder `/ (root)`.
3. The app is then served at
   `https://<owner>.github.io/Thinking-Desk-Graph-Notes-App/`.

Open it and pick the source with ⚙ (by default it suggests this repo itself,
`alfco28/Thinking-Desk-Graph-Notes-App`, root `notes`, which contains sample
notes for testing).

## Project layout

```
index.html          app shell
css/style.css       styles + light/dark/auto theme
js/config.js        namespace, storage helpers, persisted UI state
js/source.js        note sources: GitHub repo + local folder (provider interface)
js/links.js         wikilink/markdown link parsing and path resolution
js/explorer.js      sidebar file tree
js/tabs.js          tab bar management and persistence
js/markdown_tab.js  note view (pretty/raw)
js/graph_tab.js     D3 force-directed graph view
js/main.js          boot, source picker modal, quick note picker
vendor/             DOMPurify, marked and D3, vendored locally (no CDN)
notes/              sample notes (test data)
```

## Browser support

Any modern browser for the GitHub source. The local-folder source needs the
File System Access API (Chrome/Edge 86+) for the folder to persist between
sessions; elsewhere the `webkitdirectory` fallback works but asks for the
folder again on each reload. Private GitHub repos work in every browser
(they go through the REST API with the token).

## Security notes

- Rendered Markdown is sanitised with DOMPurify before injection.
- Library files are vendored locally (`vendor/`), not loaded from a CDN.
- The GitHub token never leaves the browser except to `api.github.com`
  (Authorization header); it is stored in localStorage, so use a fine-grained
  token scoped to the notes repo and revoke it when you no longer need it.
