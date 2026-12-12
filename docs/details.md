# DrawPad in detail

The [README](../README.md) covers installing and using DrawPad. This page is for when you want to know more:
what the agent does with the board, how designs are drawn and checked, how DrawPad connects to agents,
where its files live, and how it's built.

- [What install.sh does](#what-installsh-does)
- [Windows and Linux](#windows-and-linux)
- [The commands the agent uses](#the-commands-the-agent-uses)
- [Designs (HTML and SVG)](#designs-html-and-svg)
- [Connecting agents](#connecting-agents)
- [More about the board](#more-about-the-board)
- [Where things live](#where-things-live)
- [Updating, moving and uninstalling](#updating-moving-and-uninstalling)
- [Troubleshooting](#troubleshooting)
- [How it works](#how-it-works)
- [Development](#development)

## What install.sh does

It checks the requirements, puts the `drawpad` command on your PATH (`npm link`, so it runs from the cloned
folder; when that needs admin rights, as on many work Macs, a link in `~/.local/bin` added to your shell's PATH) and runs `drawpad setup` (arguments are passed on, so `install.sh --no-app` works), which:

- links the **DrawPad skill** into `~/.claude/skills/drawpad`, so Claude Code knows what DrawPad is in every
  project (only its one-line description is loaded until DrawPad comes up), and
- builds **DrawPad.app** in `~/Applications`: a small WebKit window for boards with its own Dock icon, compiled on
  your Mac from `app/DrawPad.swift` (needs the Xcode command line tools). It's optional: `drawpad setup --no-app`
  removes it and remembers the choice, `--app` brings it back. Without it, `drawpad open` opens boards in your
  default browser. `drawpad init` adds the hooks described below to the
project's `.claude/settings.local.json`.

## Windows and Linux

DrawPad is developed and tested on macOS. Windows and Linux run the same code with a few swaps
(`src/platform.ts`); they are **untested**, so reports are welcome as [GitHub issues](https://github.com/PabsDominguez/DrawPad/issues)
(your agent can draft one with `drawpad tell-dev "..."`: it prints a prefilled issue link for you to post).

- **Install:** Windows: `.\install.ps1` in PowerShell from the cloned folder (checks git and Node, `npm link`,
  `drawpad setup`). Linux: `./install.sh`, or `npm link` then `drawpad setup`. On Windows the skill is linked as
  a directory junction (no admin rights needed).
- **Boards** open in your default browser (`start` on Windows, `xdg-open` on Linux). The DrawPad window app
  (`drawpad app`, `setup --app`) is macOS only.
- **Designs** need Chrome, Edge, Brave or Chromium: on Windows in Program Files or `%LOCALAPPDATA%`, on Linux
  on the PATH (`google-chrome`, `chromium`, `chromium-browser`, `microsoft-edge`, `brave-browser`). Or set
  `DRAWPAD_CHROME` to the executable.
- **Images:** sizes are read from the file header (PNG, JPEG, GIF, WebP; macOS uses `sips` and reads any
  format). Thumbnails and `drawpad look` JPGs come from the hidden Chromium; a thumbnail appears a moment
  after the image does.
- **`capture sim`** (iOS Simulator) is macOS only; save a screenshot and `drawpad add image` it instead.
- **Untested:** all of it on real Windows/Linux machines, the hooks under Claude Code for Windows, WebP sizes,
  paths with non-ASCII characters, designs linking files on another drive than the project (Windows).

## The commands the agent uses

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
drawpad capture url http://localhost:3000 --key s4 --width 390   # a page at any CSS width (local files too)
drawpad capture sim --key s3 [--device "iPhone 17"] [--bundle com.me.app]   # iOS Simulator screenshot

# Read the board and feedback
drawpad board [--section S]            # terse outline of what's on the board
drawpad feedback [--crops] [--section S]   # sent feedback, marks it delivered
drawpad outline home [--boxes]         # a design's visible text with positions (no image needed)
drawpad look home                      # small JPG of a design's render: one look before showing it
drawpad look --section "Home"          # the whole section in one small JPG, as laid out
drawpad crop c-12                      # path of a comment's crop PNG, when you must see it

# Answer
drawpad done c-12                      # tell the human it's handled (comments and drawings)
drawpad reply c-12 "Moved it 8px up; want it bolder?"   # add --done to also mark it handled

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

- Rendered at 2x by a hidden (headless) Chromium browser, full page height (or `--height`). Zoomed out you see the image; zoomed in
  the live page.
- Relative links (CSS, fonts, images) load from the project, so designs can share one stylesheet or real
  design tokens instead of repeating them.
- **Checks** after every render: content cut at the frame, fonts that failed to load, text overlapping other text or a button/link, cut-off text, text under
  11px, contrast below WCAG AA, broken images, and elements marked `data-tap` smaller than 44×44. Re-adds only
  report new problems. Mark deliberate choices with `data-drawpad-ignore` to skip their checks.
- `drawpad outline <key>` lists the visible text with positions and sizes, so the agent can verify content and
  alignment without reading an image.

## Connecting agents

The board and the CLI don't depend on any one agent: anything that can run shell commands (Claude Code, Codex,
Cursor, Gemini CLI, Aider…) can add designs, read feedback and answer comments. An agent needs two things.

**To know what DrawPad is.** The instructions are [`skill/SKILL.md`](../skill/SKILL.md). Claude Code loads it as a
skill (linked by `drawpad setup`). For other agents, paste its body into their instructions file (for example
`AGENTS.md`, or Cursor rules).

**To hear about your feedback.** Any agent can run `drawpad feedback` when you tell it to ("check DrawPad"
after you press Send). Agents that can run a long command can also wait with `drawpad wait --feedback`, which
returns as soon as you send.

With Claude Code this is automatic through hooks, which `drawpad init` adds to the project's
`.claude/settings.local.json`:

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

The **Agent working** pill on the board comes from these hooks, so with other agents it stays off. Any agent
with a similar hook system can call `drawpad hook` the same way.

## More about the board

- **Comments** carry the element under your pin (on designs), the pin's position, and, when the agent asks, a
  crop of the image with your pin and drawings on it. Open comments can be dragged, edited (pencil) or deleted
  (bin). The badge on the Comments button counts only replies you haven't opened. **Show on canvas** hides all
  comments from the canvas. Resolved comments leave the canvas but stay in the panel (Reopen brings one back);
  **Clear** on the Resolved header deletes them all (⌘Z undoes).
- **Drawings** stuck to an item are included in its crops; on designs the agent also gets them in CSS pixels with
  the elements at each end. Select a drawing to move it or drag its ends.
- **Frames:** dropping an item into a frame adds it; dropping it outside a drawn frame takes it out. Agent
  sections grow to fit their items.
- **Panels:** the sidebar button (top left) and the Comments toggle (top right) hide each panel; drag the
  sidebar's edge to resize it. When the agent adds work, a soft glow shows where it landed and **Latest from
  agent** (left) jumps to it.
- **Deleting** archives: the agent can restore it, and its files stay in `.drawpad/assets/`. To remove them for good,
  open Settings (top right) → **Clear deleted items**: it drops everything you deleted on this
  board, the comments and drawings on it, their files, files nothing on the board uses, and the round snapshots in
  `.drawpad/history/`. It asks first and can't be undone.
- **DrawPad.app** (if installed) opens your most recent board when launched from the Dock or Spotlight.

## Where things live

| What | Where |
| --- | --- |
| A project's board | `<project>/.drawpad/` (`board.json`, `assets/`, history). Add it to `.gitignore`, or commit it to share the board |
| Board server info and log | `<project>/.drawpad/server.json`, `server.log` |
| The board window app (optional) | `~/Applications/DrawPad.app` |
| List of your boards (for the switcher) | `~/Library/Application Support/DrawPad/projects.json` (Windows: `%APPDATA%\DrawPad\`, Linux: `~/.config/drawpad/`) |
| Render profiles (the hidden browser) | `~/Library/Application Support/DrawPad/render/` (same folder on Windows/Linux) |
| The skill | `~/.claude/skills/drawpad` → `<DrawPad>/skill` |

Each project gets a fixed local port (47100–47999, from its path), reachable only from this machine.

## Updating, moving and uninstalling

- **Update:** `drawpad update` (git pull + setup). Running boards restart on their next command or when reopened.
- **Move a board** to another machine: copy the project's `.drawpad/` folder with the project.
- **Uninstall:** `npm unlink -g drawpad` (or delete `~/.local/bin/drawpad`), then delete `~/Applications/DrawPad.app`,
  `~/.claude/skills/drawpad`, `~/Library/Application Support/DrawPad` and the cloned folder. Remove the
  `drawpad hook` entries from your projects' `.claude/settings.local.json` and, if you like, their `.drawpad/`
  folders.

## Troubleshooting

- **`drawpad: command not found`** after install: check `npm prefix -g`'s `bin` is on your PATH, or rerun
  `install.sh`.
- **"rendering designs needs a Chromium browser"**: install Chrome, Edge, Brave or Chromium (on macOS in `/Applications`;
  see [Windows and Linux](#windows-and-linux)) (it only runs hidden), or point `DRAWPAD_CHROME` at another Chromium-based browser's executable.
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
- **The window** is an optional tiny Swift/WebKit app (`app/DrawPad.swift`) built on your machine by
  `drawpad setup`; without it the board is a normal page in your browser.

More background and design decisions: [`SPEC.md`](../SPEC.md).

## Development

```sh
npm install          # dev only: TypeScript and Node types for checks
npm run check        # type-check
npm run test:ui      # headless end-to-end test (throwaway project in /tmp; nothing opens on screen)
node docs/demo/run.mjs           # the README demo round: every text the agent reads, with its size in tokens
node docs/demo/run.mjs --shots   # same, and rewrites docs/board-dark.png and docs/board-light.png (headless)
```

No build step: Node runs `src/*.ts` directly, so edits apply on the next command (running servers restart
themselves when the code changes). See [`CLAUDE.md`](../CLAUDE.md) for notes on the codebase and its rules.
