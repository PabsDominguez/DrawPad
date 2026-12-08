# Changelog

## Unreleased

- **Delete for good:** deleting on the board only hides things (⌘Z, the agent can restore them). The board name
  menu now has **Delete removed items for good**, which removes them, what's on them and their files from the project.
- **Install without admin rights:** when `npm link` can't write (common on work Macs), `install.sh` links
  `drawpad` in `~/.local/bin` and adds it to your PATH instead of stopping.
Third QA round: screenshots of a running app, the iOS Simulator, and an agent that only has the skill in `AGENTS.md`.
- **Screenshots get checked:** `capture url` reports cut text, low contrast and the rest, like designs.
- **`capture sim --device "iPhone Air"`:** with several simulators booted it asks which one instead of guessing.
- **Agents without hooks** (Codex, Cursor…): the skill tells them to run `drawpad feedback` when you say you commented.
- **Note cards stay under their design when it grows,** and what's below moves down with them. A note added
  on its own (`add text --key <key>-note`) is as wide as its design. `board` lists notes as `+note`.
- Pins in empty space beside a short heading name the nearest text (the chip, not the heading).
- Contrast ratios are never rounded up to a pass (4.46 shows as 4.4:1).
- Fixes: a wrong `--right-of` no longer adds the item anyway; re-adding an unchanged design repeats its checks;
  a body `min-height` sets the design's height; new comments don't land on each other; the hidden Chrome says
  why it failed and retries; archived sections aren't "pushed"; clearer placement and `reply --done` lines.

## 0.3.1 (2026-12-07)

The rest of the QA round's findings.
- **Stale designs:** each design remembers the project files it uses (linked CSS and what it imports, fonts,
  images, scripts). `drawpad board` flags a design when one changed: `stale: tokens.css changed, re-add`.
- **Overlaps are reported:** `board` lists items lying on each other; `add` and `move` say when the result
  overlaps something.
- **`look --section` draws arrows and the human's drawings;** `look --width W` for more detail.
- **Arrows:** the same two items again updates the arrow (point, label) instead of adding a second.
- **Pins:** a pin in the gap of a grid or list names the nearest text or control ("near …"), with its font;
  comments on designs also give the pin in CSS px, like drawings.
- A new section made from items already on the board forms around them where they are.
- Known warnings on a re-add are named ("known, unchanged: …") instead of only counted.

## 0.3.0 (2026-12-07)

From a QA round: three fresh agents used DrawPad from the skill alone on three projects, through a full
feedback round.
- **`capture url <url|file> --width W`:** a screenshot of a page at any CSS width (phone widths too), rendered
  by the hidden Chromium. Agent screenshots now land at their real size, comparable with designs (Retina
  PNGs read their scale; Simulator shots divide by the device scale); the human's pastes stay small.
- **Drawings can be closed:** `drawpad done m-12`. `reply` on a drawing says what to do instead.
  `reply ... --done` replies and marks done in one call.
- **Note cards follow their design** when it moves, archives or is restored; a new `--note` stays under it.
- Re-adding a design with a new `--width` resizes its box (it used to keep the old one and scale up 3x).
- Re-adding an unchanged design or image says "unchanged" instead of making an identical version.
- Adding to an archived key restores it.
- Checks: colours from `color-mix()`, `oklch()` and other modern CSS are read right (contrast and the
  element under a pin were wrong); text cut with `text-overflow: ellipsis` and pages clipped with
  `overflow: hidden` aren't reported; long lists say "+N more".
- Sections placed beside another (`--right-of`) are pushed right, not down.
- Clearer text: `board` separates open comments from done ones and hides done drawings; the `feedback` header
  counts only what's there ("2 comments, 1 drawing").
- CI runs on macOS, Windows and Linux. `DRAWPAD_NOT_MAC=1` runs the Windows/Linux code paths on a Mac.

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
