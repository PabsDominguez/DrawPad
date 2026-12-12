---
name: drawpad
description: DrawPad is a shared visual board between the user and the agent (CLI `drawpad`). Use it to show them designs (HTML/SVG of anything), screenshots or notes, and to read their pinned comments and drawings. Use when they mention DrawPad, the board, comments or feedback on designs, or ask to see/mock up/explore something visually.
---

# DrawPad

A canvas the human watches (its own window or a browser tab). You put things on it; they react with pinned comments, drawings,
notes and frames, then press **Send to agent**. You read that as compact text. One board per project
(`.drawpad/` at the project root; run commands from inside the project, or you get a new board and a
`new board in …` warning).

## The loop
1. Show work: `drawpad add html page.html --key home --section "Home ideas"` (any HTML/SVG, any size or
   layout: screens, sites, logos, design systems; you are free to design anything). Width defaults to 1280:
   pass `--width 393` (or the device's width) for phone screens. Same `--key` again = new version.
   Screenshots of what's built: `drawpad capture url http://localhost:3000 --key home-now --width 390` (any
   width, local files too), `capture sim` (iOS Simulator) or `add image shot.png`. Also `add text "note"`,
   `add --many items.json`. Place things with `--right-of K` / `--below K`.
   Read the result line: it reports checks (overlaps, cut text, contrast, broken images; designs and `capture url`)
   and placement. Several simulators booted: `capture sim --device "iPhone 17"`.
2. `drawpad open` once so they see it (opens/raises the window).
3. Their feedback: `drawpad feedback` when they say they commented or "check DrawPad" (Claude Code with
   hooks gets it with their next message). Comments with the element under the pin, drawings, replies. Act on it, then close every item so they know: `drawpad done <comment|drawing>`, or
   `drawpad reply <comment> "..." --done` (reply without `--done` when you need their answer). Comments have
   no type; read the text.
4. `drawpad board` = terse view of what's there (flags overlapping items, and designs whose CSS or images
   changed since they were added: re-add those); `drawpad outline <key>` = a design's text and positions.
   `drawpad crop <comment>` gives the crop PNG of a comment when you need to see it.

## Designing well (a process; the taste comes from the project and the human, not from you)
1. **Find what exists.** Read `DESIGN.md` at the project root if there is one (the human's principles; they
   override your defaults). Look for the project's tokens, CSS, fonts, components, screens and real copy, and
   design with them (designs can link project files by relative path).
2. **Brief first.** Put a short note on the board before any design: goal, who it's for, constraints, what
   you're assuming (`drawpad add text "Brief: ..." --key brief --section S`). Judge every option against it.
3. **Plan the options.** One line each: the idea, and how it differs from the others in idea, not just colour.
4. **Real content.** Real-length copy and plausible data; show the hard states that matter here (long names,
   empty, error, offline) instead of only the ideal one.
5. **Explain each one** with `--note "why, and the risk"`: a note card under it that moves and archives with
   it (change only the note: `drawpad add text "..." --key <key>-note`).
6. **Look, then critique against the brief** before saying it's ready: `drawpad look <key>` (one design) or
   `drawpad look --section S` (the set as laid out; often enough on its own). Open the JPG and ask: does it
   answer the brief? where does the eye land first, and is that right? consistent spacing and type scale?
   anything empty, crowded or misaligned? are the options really different? Fix, then trust the checks for
   small edits. The checks only catch mechanical problems.
7. **On feedback, rethink, don't just patch.** Apply the change, look at the whole design again, and update
   its note with what changed and why. When the same preference comes up twice, suggest adding it to
   `DESIGN.md`; write it only when the human agrees.

## Rules
- Text is cheap, images are not: beyond the looks in step 6, open a PNG only when the text views can't answer.
- Don't move or delete their items; `drawpad archive <key>` your options they turned down. `--no-push` places without shifting sections below.
- Claude Code and never told about feedback? `drawpad init` once adds the hooks (from the next session).
- DrawPad got in your way or cost tokens? `drawpad tell-dev "one point"`. It's saved locally, not sent: give the human the GitHub issue link it prints.
- Everything else: `drawpad help`.
