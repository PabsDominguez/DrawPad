# DrawPad

**A shared visual board for you and your coding agent.**

Your agent puts things on the board: designs it writes in HTML or SVG (screens, websites, logos, design
systems, anything), screenshots, notes. You react the way you would in a design tool: pin comments on the exact
spot, draw on top, add notes, group things in frames. When you're ready you press **Send to agent**, and the agent
reads everything as short, precise text: which element your pin is on, what you drew and where, what you replied.

```
 agent                          board (you)                         agent
 drawpad add html home.html ──▶ comment on the header, ──▶ Send ──▶ "c-12 on home v2 @0.50,0.08:
                                draw an arrow, reply               too heavy
                                                                   el: header h1 32px "Welcome" …"
```

![A DrawPad board: three onboarding designs from the agent, the human's pinned comments and a drawing, the agent's reply and "Done by agent", and the Comments panel](docs/board-dark.png)

What the agent reads for that round (`drawpad feedback`):

```
c-6 on onboard-b v1 @0.22,0.32: Love this direction. Can the route card also show when to start?
c-8 on onboard-a v1 @0.50,0.30: Feels like night mode. Too dark for a daytime app?
c-10 on onboard-c v1 @0.50,0.93: Ask this after sign-up, not before
m-12 ellipse on onboard-b 8,152 234x76px
```

<details><summary>Light theme, side panels hidden (⌘\)</summary>

![The same board in the light theme, zoomed in, with the side panels hidden](docs/board-light.png)
</details>

Why it exists: describing visual feedback in a chat is slow, and having an agent look at screenshots is
expensive. DrawPad keeps the loop visual for the human and textual for the agent.

- **Cheap for the agent.** Everything the agent reads is terse text; images only when it asks. One command
  places a design, renders it and checks it.
- **Free-form.** No templates: the agent designs whatever you ask for, at any size, in any layout, with its own
  notes wherever it wants them.
- **Built-in checks.** Every design is rendered and checked for cut-off text, tiny text, low contrast, broken
  images and small tap targets, so the agent catches problems before you do.
- **Feels like a design tool.** Infinite canvas, frames, comments with threads, drawing tools, Figma-style
  shortcuts.
- **Local and private.** One small server per project on your machine; boards are files in your project.
  No account, no cloud, zero runtime dependencies.

> Status: early, used daily on one real app. macOS only for now. Built for Claude Code; any agent that can run
> shell commands can use the CLI.

---

## Contents

- [Requirements](#requirements)
- [Install](#install)
- [Quick start](#quick-start)
- [How a round works](#how-a-round-works)
- [Using the board](#using-the-board)
- [For agents: the CLI](#for-agents-the-cli)
- [Designs (HTML and SVG)](#designs-html-and-svg)
- [Claude Code integration](#claude-code-integration)
- [Using other agents](#using-other-agents)
- [Where things live](#where-things-live)
- [Updating, moving and uninstalling](#updating-moving-and-uninstalling)
- [Troubleshooting](#troubleshooting)
- [How it works](#how-it-works)
- [Development](#development)

---

## Requirements

- **macOS** (uses `sips` for images and a small native WebKit window).
- **Node.js 22.18 or newer** (runs the TypeScript sources directly; no build step). `node -v` to check;
  get it from [nodejs.org](https://nodejs.org) or `brew install node`.
- **Google Chrome**, used headless to render designs (nothing appears on screen).
- **Xcode command line tools** for git and the native window: `xcode-select --install`.
  Without them boards open in a Chrome app window instead.

## Install

```sh
git clone https://github.com/PabsDominguez/DrawPad.git ~/DrawPad
~/DrawPad/install.sh
```

`install.sh` checks the requirements, puts the `drawpad` command on your PATH (`npm link`, so it runs from the
cloned folder) and runs `drawpad setup`, which:

- builds **DrawPad.app** in `~/Applications` (open it from Spotlight or the Dock), and
- links the **DrawPad skill** into `~/.claude/skills/drawpad`, so every Claude Code agent knows what DrawPad is
  and how to use it (it only loads the details when DrawPad comes up).

## Quick start

In each project where you want a board, once:

```sh
cd ~/code/my-app
drawpad init      # adds the Claude Code hooks to .claude/settings.local.json
drawpad open      # starts the board and opens its window
```

Start a new Claude Code session in that project (hooks load at session start) and ask for something visual:

> "Design three directions for the onboarding screen and put them on DrawPad."

The agent writes the designs, adds them to the board and tells you. Comment on them, press **Send to agent**
(⌘↩), and the agent picks your feedback up, makes the changes (new versions appear on the same items) and marks
your comments done or replies.

## How a round works

1. **The agent shows work.** `drawpad add …` puts a design, screenshot or note on the board. Adding the same
   key again makes a new version of that item. A soft glow shows where the agent's work just landed, and the
   **Latest from agent** list (left) jumps to it.
2. **You react.** Pin comments, draw, write notes, make frames. Nothing reaches the agent yet: your feedback is
   held as a batch ("Not sent yet" in the Comments panel).
3. **You press Send to agent** (Comments panel, or ⌘↩), then **message the agent** in its chat (anything, "go"
   is enough): the hooks hand it the feedback with your message. If it's still working when you send, it gets
   the feedback when it finishes and carries on, no message needed.
4. **The agent acts and answers.** It updates the designs, then marks each comment done or replies. Your
   comment shows a green "Done by agent" / "Agent updated it (v3)" bar; you check and **Resolve** it, or reply to
   keep the conversation going.

The pill at the top shows **Agent working** while it works, and **Sent · message the agent** while your sent
feedback waits for your next message.

## Using the board

### Tools and shortcuts

| Key | Tool / action |
| --- | --- |
| V | Select and move |
| C | Comment: click a spot, or drag a region, on an item |
| F | Frame: drag out a box; what's fully inside joins it |
| T | Text block: click, or drag out a width, then type (markdown) |
| L / A / R / O | Line, arrow, rectangle, ellipse (Shift snaps: 45°, squares, circles) |
| Space-drag | Pan (also trackpad or scroll wheel) |
| Pinch / ⌘-scroll | Zoom |
| ⇧1 / ⇧0 | Fit everything / zoom to 100% |
| ⌘A, ⌘C, ⌘X, ⌘V | Select all, copy, cut, paste (at the cursor) |
| ⌘Z / ⇧⌘Z | Undo / redo |
| ⌫ | Delete (archived; the agent can restore) |
| ⌘↩ | Send to agent |
| ⌘\ | Hide / show the side panels (sidebar button top left, Comments top right toggle each; drag the sidebar edge to resize it) |
| Right-click | Comment here, Text here, Frame, Copy, Paste here, Delete |

You can also paste images, URLs or text anywhere, drop image files, and double-click empty space to write a card.

### Comments

- Click a spot (or drag a region) on any item and type; Enter saves. The comment collapses to its pin; click the
  pin to open it beside the spot. Open comments can be dragged, edited (pencil) or deleted (bin).
- Comments have no type to choose: write what you mean, the agent reads the text.
- The agent receives the element under your pin (on designs), the comment's position, and a crop of the image
  with your pin and drawings on it when it needs to see it.
- **Comments panel** (top right): every comment grouped as *Not sent yet*, *Agent replied* (the agent replied or
  finished), *With the agent* and *Resolved*. Click one to jump to it. The badge on the Comments button counts
  only replies you haven't opened; resolving is optional tidying, nothing waits on it. The **Show on canvas** switch hides all
  comments from the canvas. **Send to agent** lives at the bottom of the panel, which opens by itself when you
  have something to send.
- Resolved comments leave the canvas but stay in the panel (click one to see it again; Reopen brings it back).
  **Clear** on the Resolved header deletes them all at once (⌘Z undoes).

### Drawing

Drawn inside an item, a shape sticks to it (moves and scales with it) and is included in that item's crops, so
the agent sees it; on designs the agent also gets it in CSS pixels with the elements at each end. Drawn on empty
canvas it's a free shape. Select a drawing to move it or drag its ends.

### Frames and sections

Press F and drag a box, or select items and click **Frame**. Drag the title to move the frame with its contents;
double-click it to rename. Agent sections (named groups the agent creates) grow to fit their items. Dropping an
item into a frame adds it; dropping it outside a drawn frame takes it out. The left list shows every section with
counts of open comments and new agent work; click one to jump there.

### Boards and windows

Each project has its own board and window. The board name at the top left switches between your boards.
DrawPad.app opens the most recent board when launched from the Dock or Spotlight. ◐ toggles light/dark.

## For agents: the CLI

Run from anywhere inside the project (DrawPad finds the board by walking up to the nearest `.drawpad/`; a
command run outside any board creates a new one and says so). `drawpad help` prints the full reference.

```sh
# Show things
drawpad add html design/home.html --key home --section "Home" [--width 390] [--note "Why: calmer"]
                                       # a design (HTML or SVG); --note = a note card under it
drawpad add image shot.png --key s1 [--title "Login"] [--below home | --right-of home | --at x,y]
drawpad add text "Why: denser, calmer" --key why-a --right-of home
drawpad add link https://example.com --key ref
drawpad add --many items.json          # [{kind,key,path|text|url,section,...}] in one call
drawpad capture sim --key s3 [--bundle com.me.app]   # iOS Simulator screenshot

# Read the board and feedback
drawpad board [--section S]            # terse outline of what's on the board
drawpad feedback [--crops] [--section S]   # sent feedback, marks it delivered
drawpad outline home [--boxes]         # a design's visible text with positions (no image needed)
drawpad look home                      # small JPG of a design's render: one look before showing it
drawpad look --section "Home"          # the whole section in one small JPG, as laid out
drawpad crop c-12                      # path of a comment's crop PNG, when you must see it

# Answer
drawpad done c-12                      # tell the human it's handled
drawpad reply c-12 "Moved it 8px up; want it bolder?"

# Arrange
drawpad section "Onboarding" s1 s2     drawpad move s1 --at 0,800
drawpad title home "Home · direction A"   drawpad arrow note-1 s1 --point 0.5,0.2
drawpad archive s2 / restore s2        drawpad drop home --version 3
```

Every `add` answers with one line: where the item went, what moved, and any check problems (or `checks ok`).
Placement flags: `--below`, `--right-of`, `--in-row-with`, `--at`, `--section`; `--no-push` places an item
without shifting the sections below.

## Designs (HTML and SVG)

**Your taste, not DrawPad's.** DrawPad has no templates or style of its own. Its skill gives the agent a process:
find what the project already has, put a brief on the board, plan options that really differ, use real content,
explain each option in a note, look at the result and critique it against the brief, and rethink after feedback.
To steer the look, write a `DESIGN.md` at your project root (principles, references, dislikes): the agent reads it
first, and when you repeat a preference it suggests adding it there.

The agent writes a normal `.html` or `.svg` file in your project with its own editor and adds it:

```sh
drawpad add html design/landing.html --key landing --width 1280
# edit the file, run the same command again: version 2 (width and --height are remembered)
```

- Rendered by headless Chrome at 2x, full page height (or `--height`). Zoomed out you see the image; zoomed in
  the live page.
- Relative links (CSS, fonts, images) load from the project, so designs can share one stylesheet or real
  design tokens instead of repeating them.
- **Checks** after every render: content cut at the frame, fonts that failed to load, text overlapping other text or a button/link, cut-off text, text under
  11px, contrast below WCAG AA, broken images, and elements marked `data-tap` smaller than 44×44. Re-adds only
  report new problems. Mark deliberate choices with `data-drawpad-ignore` to skip their checks.
- `drawpad outline <key>` lists the visible text with positions and sizes, so the agent can verify content and
  alignment without reading an image.

## Claude Code integration

DrawPad works with any agent that can run shell commands. With Claude Code it goes further:

**The skill** (`skill/SKILL.md`, linked by `drawpad setup`) teaches every agent what DrawPad is. Only its
one-line description sits in context; the instructions load when DrawPad is relevant.

**The hooks** (`drawpad init` adds them to the project's `.claude/settings.local.json`):

```json
{ "hooks": {
  "UserPromptSubmit": [ { "hooks": [ { "type": "command", "command": "drawpad hook" } ] } ],
  "PostToolUse":      [ { "hooks": [ { "type": "command", "command": "drawpad hook" } ] } ],
  "Stop":             [ { "hooks": [ { "type": "command", "command": "drawpad hook" } ] } ]
} }
```

- **UserPromptSubmit:** when you message the agent and sent feedback is waiting, the feedback itself goes in
  with your message (no extra tool call). Silent otherwise.
- **PostToolUse:** one line of context when you send feedback while the agent is working.
- **Stop:** if you sent feedback while the agent was working, it doesn't stop; it gets the feedback and carries
  on. It never holds the session open waiting for you. (Older setups used `--wait 1800`, which kept the turn
  open up to 30 minutes and made the session look busy; `drawpad init` updates them.)

Without hooks, the agent runs `drawpad feedback` when you tell it to.

## Using other agents

The board and the CLI don't depend on Claude: any agent that can run shell commands (Codex, Cursor, Aider,
Gemini CLI…) can add designs, read feedback and answer comments. What differs:

- **Teaching it DrawPad:** paste the body of [`skill/SKILL.md`](skill/SKILL.md) into the agent's instructions
  file (for example `AGENTS.md`, or Cursor rules).
- **Hearing about feedback:** without Claude Code's hooks, tell the agent "check DrawPad" after you press
  Send, and it runs `drawpad feedback`. (`drawpad wait --feedback` blocks until you send, for agents that can
  run a long command.)
- The "Agent working" pill comes from the hooks, so it stays off.

## Where things live

| What | Where |
| --- | --- |
| A project's board | `<project>/.drawpad/` (`board.json`, `assets/`, history). Add it to `.gitignore`, or commit it to share the board |
| Board server info and log | `<project>/.drawpad/server.json`, `server.log` |
| The native app | `~/Applications/DrawPad.app` |
| List of your boards (for the switcher) | `~/Library/Application Support/DrawPad/projects.json` |
| Render profiles (headless Chrome) | `~/Library/Application Support/DrawPad/render/` |
| The skill | `~/.claude/skills/drawpad` → `<DrawPad>/skill` |

Each project gets a fixed local port (47100–47999, from its path), reachable only from this machine.

## Updating, moving and uninstalling

- **Update:** `drawpad update` (git pull + setup). Running boards restart on their next command or when reopened.
- **Move a board** to another machine: copy the project's `.drawpad/` folder with the project.
- **Uninstall:** `npm unlink -g drawpad`, then delete `~/Applications/DrawPad.app`,
  `~/.claude/skills/drawpad`, `~/Library/Application Support/DrawPad` and the cloned folder. Remove the
  `drawpad hook` entries from your projects' `.claude/settings.local.json` and, if you like, their `.drawpad/`
  folders.

## Troubleshooting

- **`drawpad: command not found`** after install: check `npm prefix -g`'s `bin` is on your PATH, or rerun
  `install.sh`.
- **"rendering designs needs Google Chrome"**: install Chrome in `/Applications`.
- **The window says it can't connect**: run any `drawpad` command in the project (it starts the server), then
  reload with ⌘R.
- **The agent never hears about feedback**: run `drawpad init` in the project and start a new agent session.
  Did you press **Send to agent**?
- **Nothing shows up on my board**: the agent may have run commands outside your project and created a new
  board; it's told when that happens (`new board in …`).
- **Switched Node versions** (nvm): run `drawpad setup` again; the app remembers the Node path.

## How it works

- **One server per project** (`src/server.ts`), started on demand by any CLI command and the only writer of
  `board.json`. The CLI, the board UI and the hooks are thin clients that send operations to it.
- **The board UI** (`ui/`) is plain TypeScript and DOM, no framework; the server strips the types on the fly.
  It updates live over server-sent events.
- **Designs** are rendered by one headless Chrome per server through the DevTools protocol (`src/images.ts`);
  `src/probe.js` runs inside the page for checks, outlines and "what's under this pin".
- **What the agent reads** is produced in `src/report.ts`, written to be as short as possible.
- **The window** is a tiny Swift/WebKit app (`app/DrawPad.swift`) built on your machine by `drawpad setup`.

More background and design decisions: [`SPEC.md`](SPEC.md).

## Development

```sh
npm install          # dev only: TypeScript and Node types for checks
npm run check        # type-check
npm run test:ui      # headless end-to-end test (throwaway project in /tmp; nothing opens on screen)
```

No build step: Node runs `src/*.ts` directly, so edits apply on the next command (running servers restart
themselves when the code changes). See [`CLAUDE.md`](CLAUDE.md) for notes on the codebase and its rules.
