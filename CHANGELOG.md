# Changelog

## Unreleased

- **Windows and Linux (untested):** DrawPad no longer needs macOS-only tools. Image sizes come from file
  headers, thumbnails and `look` JPGs from the hidden Chromium, boards open in the default browser, Chrome/Edge/
  Brave/Chromium are found in their Windows and Linux places, per-user data lives in `%APPDATA%\DrawPad` or
  `~/.config/drawpad`. New `install.ps1` for Windows. The window app and `capture sim` stay macOS only.
  Platform differences live in `src/platform.ts`; macOS behaves as before.
- Fix: an agent update's glow no longer disappears when the board re-renders during it.
- README rewritten shorter and plainer for designers; the CLI, hooks, files, troubleshooting and internals
  moved to [docs/details.md](docs/details.md). Docs speak of agents in general, with a table for connecting
  Claude Code and others.
- The DrawPad window app is optional: `install.sh --no-app` / `drawpad setup --no-app` (remembered;
  `--app` brings it back). Without it boards open in your default browser, any browser; the Chrome app-window
  fallback is gone.
- Fix: when a board's server was busy (a render, a loaded Mac) a CLI command could start a second server for
  the same board, two writers on one `board.json`. The CLI now waits up to ~5s for a live server.
- Designs need any Chromium browser installed (Chrome, Edge, Brave or Chromium), only as a hidden renderer;
  messages say so.

## 0.2.0 (2026-12-06)

Better designs from agents, and a session that no longer looks busy while it waits for you.

- **Design process for agents** (in the skill): find what the project already has (`DESIGN.md`, tokens, CSS,
  components, copy), put a brief on the board first, plan options that differ in idea, use real content and
  the hard states, explain each option in a note, look and critique against the brief, rethink after feedback
  and suggest `DESIGN.md` additions. DrawPad adds no templates or taste of its own.
- **Note cards:** `--note` on a design now shows as a card under it (kept until a new note; it follows the
  design when it grows). Change only the note with `drawpad add text "..." --key <key>-note`.
- **`drawpad look`:** a small JPG of one design, or of a whole section as laid out (`--section S`), so the
  agent can judge its work once before showing it (~1s, rendered by the server's warm Chrome).
- **New check:** text overlapping other text or a button/link.
- **Feedback without a held turn:** the Stop hook no longer waits up to 30 minutes for a Send (that made the
  session look busy in Claude Desktop). Press Send, then message the agent; your feedback goes in with the
  message, no extra tool call. Feedback sent while the agent works still reaches it before it stops. The pill
  says "Sent · message the agent". `drawpad init` updates old hooks; the old `--wait` is ignored.
- **Board:** hide/show the sidebar and the comments panel (⌘\ hides both); resizable sidebar; Clear resolved
  comments in one step; "Agent replied" group with a badge for new replies only; theme toggle next to Comments.
- **Fixes:** `--height` is remembered on re-add like `--width`; one-off renders from the CLI no longer stay
  alive 20s after finishing.
- README: screenshots and what the agent reads for a round.

Upgrade: `drawpad update`, then start a new agent session. In each project, `drawpad init` once tidies the hooks.

## 0.1.0 (2026-11-29)

First public version.

- Board: infinite canvas with images, text cards, links, frames and sections; comments pinned to a spot or a
  region with threads; line, arrow, rectangle and ellipse drawings that stick to the item under them;
  undo/redo, copy/paste, right-click menu, light/dark, Figma-style shortcuts.
- Agent CLI (`drawpad`): add images, HTML/SVG designs, text and links with versions and semantic placement;
  terse `board` and `feedback` views; `reply`, `done`, `outline`, `crop`, `capture sim`.
- Designs: rendered by headless Chrome at 2x, live up close; checks for cut text, tiny text, contrast, failed
  fonts, broken images and small tap targets; the element under each comment pin in feedback.
- Feedback is held until **Send to agent**; read receipts, "Done by agent" state, comments panel, latest-from-
  agent list, agent activity pill.
- Claude Code: skill for every agent, `drawpad init` hooks (feedback delivered automatically, waits for the next
  Send only during a round).
- Native macOS window (`DrawPad.app`), board switcher, `install.sh`, `drawpad setup` / `update`.
- Local only: one server per project, this machine only (Host/Origin checked), zero runtime dependencies.
