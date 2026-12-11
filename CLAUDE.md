# DrawPad: notes for agents working on this repo

DrawPad is a shared visual board for one human and one coding agent. The agent puts things on it
(screenshots, notes, HTML/SVG designs of anything); the human reacts with pinned comments, drawings, notes and frames;
the agent reads that feedback as compact text. Design and decisions: `SPEC.md`. Install and controls: `README.md` (kept short, for designers);
the CLI, hooks, files and troubleshooting: `docs/details.md`.

## Priorities (in order)
1. **Agent token cost.** Everything the agent reads (`drawpad board`, `drawpad feedback`, the hook line) is
   terse text; images only on request. UI-only features cost the agent nothing; keep it that way. Judge every
   feature by what it adds to the agent's context.
2. **Simple, working, now.** Ship the simplest version and name its limits. Don't fight macOS for polish
   (window focus, permissions); offer the simple path instead.
3. Feels like a design tool to the human (Figma conventions: V, F frame, ⇧1 fit, ⇧0 100%, Shift snaps).

## Stack
- TypeScript run directly by Node >= 22.18 (type stripping): no build step. Only `erasableSyntaxOnly` TS
  (no enums, no parameter properties). Zero runtime deps; dev deps are `typescript` + `@types/node` for checks.
- The server strips types from `ui/*.ts` on the fly for the browser. Plain DOM, no framework.
- Every OS difference lives in `src/platform.ts` (macOS tested; Windows/Linux same code, in CI). Keep new
  OS-specific calls there. Try the Windows/Linux paths on a Mac: `DRAWPAD_NOT_MAC=1 DRAWPAD_CHROME=<chrome
  binary> npm run test:ui`.
- macOS: `sips` for image sizes/thumbnails; optional native WebKit app for the window (else the default browser; `setup --no-app`);
  one hidden headless Chromium (Chrome/Edge/Brave/Chromium) per server for design renders (DevTools protocol, `src/images.ts`).

## Architecture
- One **server per project** (`src/server.ts`), auto-started by any CLI command, the **single writer** of
  `<project>/.drawpad/board.json` (atomic rename). Fixed port per project (hash of the path, 47100-47999).
  The CLI restarts a server whose code is older than the source (`codeStamp`), so code changes apply on the
  next CLI command or when the board is reopened.
- The UI (`ui/`), the CLI (`src/cli.ts`) and the hook are thin clients: every mutation is `POST /api/op`
  `{op, ...args}` (see the `ops` map in `server.ts`). `batch` runs several ops as one human undo step.
- Live refresh: SSE `/api/events` sends the revision; the UI refetches `/api/board` and re-renders.
- Feedback: human items/replies/drawings get `sent` (= revision) + `delivered=false` when saved, but the agent only
  sees those with `sent <= board.released`; the human's **Send to agent** button (⌘↩, op `release`) moves it.
  `drawpad feedback` prints them and marks them delivered (closes the round). `drawpad hook`
  (UserPromptSubmit) prints one line only when something is waiting.

## Files
- `src/types.ts` data model (Board, Item, Section, Comment, Reply, Mark).
- `src/store.ts` all board mutations (add/upsert-by-key with versions, move with section rules, frames,
  comments, replies, marks, archive, rounds). Every mutation: bump revision, set `it.rev`, `save()`.
- `src/layout.ts` placement for agent items (semantic: section/below/rightOf, overlap resolution) and
  `sectionRect` (members' box, never smaller than a drawn frame; comments don't stretch it).
- `src/images.ts` image sizes/thumbs (sips), design render + probes via headless Chrome; `src/probe.js` runs inside
  that page (checks, element under a pin, outline). Plain JS, inlined as a script.
- `src/report.ts` the agent's text views. **Every byte costs tokens.**
- `src/cli.ts` verbs, server start/restart, `open`, `app` (builds the native `~/Applications/DrawPad.app` from
  `app/DrawPad.swift`: WebKit window per board, Info.plist holds node/cli paths; `recent` gives it a URL).
- `ui/app.ts` the whole canvas: render, pointer tools, editors, undo stack, copy/paste. `ui/style.css`.
- `skill/SKILL.md` the skill every agent sees (linked into `~/.claude/skills/drawpad`). Keep it short and in sync
  with the CLI: it is what agents in other projects know about DrawPad.
- `test/install.sh` install.sh where `npm link` can't write (throwaway HOME; in CI on macOS/Linux).
- `test/ui.mjs` headless UI smoke test (real input via Chrome DevTools Protocol, throwaway project in /tmp).

## Rules that bit us
- Comment cards and their editors keep screen size at any zoom (`scale(var(--inv))`); world-space math
  for them multiplies by `1/view.z`.
- Don't replace DOM under a click (`setHTML` compares first); `#view` must never scroll (focus with
  `preventScroll`).
- Human undo is client-side: `act(redo, undo)` pushes inverse ops; creations use the key in the result line.
- Agent sections only stretch when an item is dragged; drawn frames (with `w/h`) release items dropped
  outside them.
- Designs (`add html`) are image items whose version has `html` (source copy) and `cw`; the PNG keeps every
  image feature (crops, drawings) working. Render: `src/images.ts` `renderHtml`. Don't add design templates:
  the agent is free to make anything, any layout, any number of options.
- Drawings stuck to an image store 0..1 coords of that image and are burned into its crops.

## Working on it
- `inbox.md` (gitignored) collects `drawpad tell-dev` reports from agents using this copy of DrawPad. When it
  has entries, summarise them for the human first with a recommendation each; move handled ones to `inbox-done.md`.
- `npm run check` (types) and `npm run test:ui` (headless; opens nothing on screen) after changes.
  `node docs/demo/run.mjs` prints what the agent reads in one demo round, with sizes: run it after changing
  anything the agent sees, and compare. `--shots` regenerates the README screenshots from the same demo.
  Add a check to `test/ui.mjs` for each behaviour you fix or add.
- Never open windows or dialogs on the human's screen to test without asking; tests are headless.
- Personal setup (live boards, push rules) goes in `CLAUDE.local.md` (gitignored).
