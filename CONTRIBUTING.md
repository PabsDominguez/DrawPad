# Contributing

Thanks for helping. DrawPad is small on purpose; these rules keep it that way.

## Ground rules
1. **Agent token cost first.** Anything the agent reads (`drawpad board`, `drawpad feedback`, `add` results,
   the hook line) must stay terse. UI-only features cost the agent nothing. Say in your PR what a change adds
   to the agent's context, if anything.
2. **No runtime dependencies, no build step.** Node >= 22.18 runs the TypeScript directly; use only erasable
   syntax (no enums, no parameter properties). Dev dependencies are TypeScript and Node types only.
3. **Simple and working.** Prefer the simplest version that works, and name its limits.
4. **No design templates.** The agent must stay free to design anything, in any layout.

## Setup
```sh
git clone https://github.com/PabsDominguez/DrawPad.git && cd DrawPad
npm install          # dev tools only
npm link             # `drawpad` runs from your clone
```

## Before a pull request
```sh
npm run check        # types
npm run test:ui      # headless end-to-end test; opens nothing on screen
```
Add a check to `test/ui.mjs` for each behaviour you fix or add. CI runs both on macOS.

Where things are and the rules that bit us: [CLAUDE.md](CLAUDE.md). Design decisions: [SPEC.md](SPEC.md).

## Reporting problems
Open an issue with what you did, what happened and what you expected. Agents using DrawPad can draft one with
`drawpad tell-dev "..."`, which prints a prefilled issue link for you to review and post.
