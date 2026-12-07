# DrawPad: design notes

What DrawPad is and how to use it: [README.md](README.md) and [docs/details.md](docs/details.md).
This file records how it is designed and why, for people changing it. Codebase notes and rules: [CLAUDE.md](CLAUDE.md).

## Purpose

A shared visual board between one human and one coding agent. The agent shows work (HTML/SVG designs of
anything, screenshots, notes); the human reacts visually (pinned comments, drawings, notes, frames); the agent
reads the reaction as compact text. Visual for the human, textual for the agent.

## Principles

1. **Agent token cost first.** Everything the agent reads is terse text; images only on request. Features that
   only change the UI cost the agent nothing; every byte in `drawpad board`, `drawpad feedback` and the hook
   line has to earn its place.
2. **Simple and working now.** Ship the simplest version and name its limits. Don't fight the OS for polish.
3. **Free-form.** No templates or fixed layouts: the agent can design anything, at any size, with any number of
   options, and write its own notes wherever it wants.
4. **Feels like a design tool** to the human (Figma conventions and shortcuts).
5. **Local and dependency-free.** One server per project, files in the project, zero runtime dependencies,
   no build step.

## Model

- **Board** (`.drawpad/board.json`): items, sections, a monotonic `revision`, `released` (what the human has
  sent), history snapshots. Written only by the project's server (atomic rename).
- **Item**: stable readable `key`, kind (`image`, `text`, `link`, `arrow`, `mark`), position and size,
  `versions[]` (re-adding a key adds a version), `createdBy` (`agent | human`), `seenByHuman`, `section`.
  - **Designs** are image items whose version also holds the HTML source copy and its CSS width; the PNG keeps
    crops and drawings working everywhere an image works.
  - **Comments** are text items with `comment` (target, version, point or region, crop, thread, status
    `open | addressed | resolved`) and an arrow to their pin.
  - **Marks** are drawings (line, arrow, rect, ellipse); drawn on an item they store 0..1 coordinates of it.
- **Sections**: named groups. The agent's sections grow to fit their items; frames the human draws have an
  explicit box.

## Ownership

Content belongs to its author: the human can't edit inside an agent's design and the agent doesn't alter the
human's items. Either can comment on, move or archive anything. Deletes are soft (archive); the human's undo
is client-side and covers their own actions.

## The feedback round

1. Human items, replies and drawings get `sent = revision` when saved but stay held.
2. **Send to agent** (`release`) sets `board.released`; only items with `sent <= released` reach the agent.
3. `drawpad feedback` (or the Stop hook) prints them and marks them delivered. Comments the agent read but
   hasn't answered are listed again in full ("still waiting on you") until it replies or marks them done.
4. The agent answers with `done` / `reply`; the human sees it on the card and resolves.

Hooks (Claude Code): UserPromptSubmit hands over the sent feedback itself with the human's message; PostToolUse
adds one line when feedback is sent mid-turn; Stop blocks with the feedback if it was sent while the agent
worked. Nothing holds the turn open waiting for a Send (that looked like a busy session in Claude Desktop): the
human sends, then messages the agent. The hooks also write the agent's activity (`working | idle`) for the
board's pill, which says "Sent · message the agent" while sent feedback waits.

## What the agent reads (cost rules)

- `add` answers in one line: placement, what moved, and render check problems (or `checks ok`); re-adds list
  only new problems.
- Feedback per comment: key, target and version, pin position, the element under the pin on designs
  (selector, size, colours, text), drawings in item coordinates (CSS px and end elements on designs), replies
  with what they answer. Crops only with `--crops` or `drawpad crop`.
- `outline` gives a design's visible text and boxes with positions, so layout questions don't need an image.

## Rendering

One headless Chrome per project server (DevTools protocol), started on the first render and closed after 10
idle minutes. Pages render at 2x with exact CSS sizes; `probe.js` runs inside for checks, outlines and pin
lookups. Relative links resolve against the project, so designs share real CSS, fonts and tokens.

## Decisions worth keeping

- One board per project, one server per board, fixed port per project path; servers restart when the code
  changes and only serve this machine (Host/Origin checked).
- Feedback is held until the human sends it: reading partial feedback mid-thought caused wasted agent work.
- No comment types: the agent reads the text; a picker cost the human a click for little signal.
- Picking between options (choose/dim) was built and removed: exploring rarely needs it. Revisit on a real need.
- Resolved comments leave the canvas but stay in the comments panel.

## Not built yet

- Themes and tokens: base tokens + small theme overrides rendered as a screens × themes grid; shared
  components re-rendering their users on change.
- Linux/Windows; sharing a board with other people; capture of real app views beyond the iOS Simulator.
