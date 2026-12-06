---
name: drawpad
description: DrawPad is a shared visual board between the user and the agent (CLI `drawpad`). Use it to show them designs (HTML/SVG of anything), screenshots or notes, and to read their pinned comments and drawings. Use when they mention DrawPad, the board, comments or feedback on designs, or ask to see/mock up/explore something visually.
---

# DrawPad

A canvas the human watches (native window). You put things on it; they react with pinned comments, drawings,
notes and frames, then press **Send to agent**. You read that as compact text. One board per project
(`.drawpad/` at the project root; run commands from inside the project, or you get a new board and a
`new board in …` warning).

## The loop
1. Show work: `drawpad add html page.html --key home --section "Home ideas"` (any HTML/SVG, any size or
   layout: screens, sites, logos, design systems; you are free to design anything). Also
   `add image shot.png`, `add text "note"`, `add --many items.json`. Same `--key` again = new version.
   Read the result line: it reports checks (cut text, contrast, broken images) and placement.
2. `drawpad open` once so they see it (opens/raises the window).
3. Their feedback arrives through the hooks with their next message (or `drawpad feedback`): comments with the element under the pin,
   drawings, replies. Act on it, then `drawpad done <comment>` or `drawpad reply <comment> "..."` so they
   know. Comments have no type; read the text.
4. `drawpad board` = terse view of what's there; `drawpad outline <key>` = a design's text and positions.
   `drawpad crop <comment>` gives the crop PNG of a comment when you need to see it.

## Designing well
- Before drawing, decide each option in one line (idea, tone, type scale, palette). Options should differ in
  idea, not just colour. Use the project's real CSS, fonts and copy when it has them.
- Explain each option with `--note "why, and the risk"`: a note card under it on the board (change only the
  note: `drawpad add text "..." --key <key>-note`).
- Before you say it's ready, look once at each new design: `drawpad look <key>` prints a small JPG; open it
  and fix what reads badly (hierarchy, spacing, empty or crowded areas, alignment). The checks only catch
  mechanical problems. One look per design per round; after small fixes, trust the checks.

## Rules
- Text is cheap, images are not: beyond that one look, open a PNG only when the text views can't answer.
- Don't move or delete their items. `--no-push` places without shifting sections below.
- No hooks in this project yet (you're never told about feedback)? Run `drawpad init` once.
- DrawPad got in your way or cost tokens? `drawpad tell-dev "one point"`; it reaches DrawPad's developers.
- Everything else: `drawpad help`.
