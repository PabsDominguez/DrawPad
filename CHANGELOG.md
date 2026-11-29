# Changelog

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
