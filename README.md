# Hide Watched

A userscript that marks YouTube videos as watched and stores the IDs in GM storage.
Adds a button to the player area to toggle the watched state.

## Features

- **Mark as watched:** Click the button in the player to toggle watched state
- **Persistent storage:** Video IDs stored in GM storage across sessions
- **Button state:** Shows "Watched" or "Watch" depending on current state
- **Works on watch pages only** (`/watch?v=...`)

## Installation

1. Install a userscript manager (Tampermonkey or Violentmonkey)
2. Open [`hide-watched.user.js`](hide-watched.user.js) from this repo and choose **Install**
3. Or add via your manager's "Add new userscript" with this content:

```
@name         Hide Watched
@namespace    hide_watched
@version      1.0.0
@description  Mark YouTube videos as watched and optionally hide them from feeds
@match        *://www.youtube.com/*
@run-at       document-start
@grant        GM.getValue
@grant        GM.setValue
@grant        GM.deleteValue
```

## Usage

- Open any YouTube watch page (`https://www.youtube.com/watch?v=...`)
- A button will appear near the player (top-right by default)
- Click **Watch** to mark the video as watched (button turns to **Watched**)
- Click **Watched** to remove from the watched set
- The button state persists across page reloads and navigations

## Development

| Path | Purpose |
| --- | --- |
| `hide-watched.user.js` | The userscript (single source file) |
| `tests/test-harness.js` | Stub-DOM tests: loads the real script into a Node `vm` sandbox with fake DOM/GM/XHR |
| `package.json` | Scripts: `npm test` / `node tests/test-harness.js`, `npm run check` (syntax check + tests) |

## Version history

- **1.0.0** Initial release: mark watched button + GM storage