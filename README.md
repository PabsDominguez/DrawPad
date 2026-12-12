# DrawPad

**A shared visual board for you and your coding agent** (Claude Code, Codex, Cursor, or any agent that can run
terminal commands).

You ask your agent for something visual. It designs it (in HTML or SVG: screens, websites, logos, design systems,
anything) and puts it on the board. It can also put screenshots there (of your running app, a website, the iOS
Simulator) so you can comment on what's really built, along with notes and links. Or you can add your own images or screenshots. You react the way you would in a design tool: pin comments on the exact spot,
draw on top, add notes. When you're ready you press **Send to agent**, and the agent gets all of it as short,
precise text.

![A DrawPad board: three onboarding designs from the agent, the human's pinned comments and a drawing, the agent's reply and "Done by agent", and the Comments panel](docs/board-dark.png)

<details><summary>Light theme, side panels hidden (⌘\)</summary>

![The same board in the light theme, zoomed in, with the side panels hidden](docs/board-light.png)
</details>

**Why it exists.** Describing visual feedback in a chat is slow, and having an agent look at screenshots is
expensive. DrawPad keeps the conversation visual for you and textual for the agent. The story behind it, with a
small token comparison against Figma, Paper and pen.dev: [DrawPad: a shared board for me and my coding agent](https://www.pabsdominguez.com/drawpad).

- **Cheap for the agent.** It reads text, not images (unless it asks for one), so feedback rounds use few tokens.
- **Your taste, not DrawPad's.** No templates or built-in style. The agent designs whatever you ask for.
- **Checked before you see it.** Every design is checked for cut-off text, overlaps, tiny text, low contrast,
  broken images and small tap targets, so the agent catches those problems instead of you.
- **Feels like a design tool.** Infinite canvas, frames, comment threads, drawing tools, Figma-style shortcuts.
- **Local and private.** Everything runs on your computer and the board is a folder in your project. No account, no
  cloud.

> Status: early, used daily on real projects on macOS. Windows and Linux should work but are untested so far.

## What you need

- **macOS** (tested daily). **Windows or Linux** also run DrawPad, but are untested: please report what breaks.
  There, boards open in your browser (the DrawPad window app is macOS only) and `capture sim` (iOS Simulator)
  isn't available.
- **Node.js 22.18 or newer.** Check with `node -v` in Terminal; get it from [nodejs.org](https://nodejs.org)
  or with `brew install node`.
- **git**, to download and update DrawPad. Most Macs that have had developer tools installed already have it;
  otherwise `xcode-select --install`.
- **A Chromium-based browser installed:** Chrome, Edge, Brave or Chromium. DrawPad uses it hidden in the
  background to turn designs into images; it never opens a window and doesn't need to be your browser. You can
  keep using Safari, Firefox or anything else. (Without one, everything works except designs.)

## Install

In Terminal:

```sh
git clone https://github.com/PabsDominguez/DrawPad.git ~/DrawPad
~/DrawPad/install.sh
```

Already cloned (say, an earlier try)? `git -C ~/DrawPad pull && ~/DrawPad/install.sh`. If it says it added
`drawpad` to your PATH, open a new terminal window before using it.

On Windows, in PowerShell (from the cloned folder: `git clone https://github.com/PabsDominguez/DrawPad.git`,
then `cd DrawPad`): `.\install.ps1`. On Linux, `./install.sh` works too, or run `npm link` then `drawpad setup`.

This checks the list above, adds the `drawpad` command and installs DrawPad's instructions for agents.

**Board in its own window, or in your browser (macOS).** By default the installer also adds **DrawPad.app**, a small
window just for boards with its own Dock icon (it's built on your Mac, which needs the Xcode command line tools:
`xcode-select --install`). If you'd rather have boards open as a tab in your usual browser, install with
`~/DrawPad/install.sh --no-app`. You can switch later with `drawpad setup --no-app` or `drawpad setup --app`.

Then, once in each project where you want a board:

```sh
cd ~/code/my-app
drawpad init      # lets your agent hear about your feedback in this project
drawpad open      # opens the board
```

Then connect your agent ([below](#connecting-your-agent)).

## Your first round

1. **Ask for something visual.** For example: *"Design three directions for the onboarding screen and put them
   on DrawPad."* The designs appear on the board, each with a note on the thinking behind it.
2. **React.** Pin comments, draw, write notes, group things in frames. Nothing reaches the agent yet: it waits
   in the Comments panel under *Not sent yet*.
3. **Press Send to agent** (⌘↩), then **message the agent** in its chat ("go" is enough, or "check DrawPad"
   for agents without automatic feedback, see [Connecting your agent](#connecting-your-agent)). If the agent
   is still busy when you send, it picks the feedback up when it finishes.
4. **The agent answers.** It updates the designs (new versions replace the old ones in place) and marks each
   comment done or replies. You check, then **Resolve**, or reply to keep talking.

The pill at the top of the board says **Agent working** while it works, and **Sent · message the agent** while
your feedback is waiting for your next message.

This is what the agent reads for a round like the one in the screenshot. Each line is a comment or a drawing,
with the design it's on, where (in the design's own pixels) and the element under it:

```
feedback rev 14: 3 comments, 1 drawing
c-6 on onboard-b v1 @0.22,0.36 (86,304px): Love this direction. Can the route card also show when to start?
  el: .map:nth-child(2) svg path:nth-child(1) 338x187 bg #e6dcc8
c-8 on onboard-a v1 @0.50,0.30 (195,253px): Feels like night mode. Too dark for a daytime app?
  el: svg path:nth-child(3) 310x160 bg #0f1b16
c-10 on onboard-a v1 @0.20,0.08 (78,68px): Logo feels small next to the art
  el: .brand:nth-child(1) 334x17 bg #0f1b16 color #ffffff 12px -apple-system "TRAILMARK"
m-12 ellipse on onboard-b 8,135 234x68px
    around: .map:nth-child(2) svg 338x300 bg #e6dcc8
```

That's about 200 tokens. The whole round (adding the designs, reading this, answering) costs the agent about
500 tokens of DrawPad output; it looks at an image only when it asks for one.

## Using the board

| Key | Tool / action |
| --- | --- |
| V | Select and move |
| C | Comment: click a spot, or drag over an area |
| F | Frame: drag out a box; what's fully inside joins it |
| T | Text: click, or drag out a width, then type (markdown works) |
| L / A / R / O | Line, arrow, rectangle, ellipse (Shift snaps to 45°, squares, circles) |
| Space-drag | Pan (or trackpad, or scroll wheel) |
| Pinch / ⌘-scroll | Zoom |
| ⇧1 / ⇧0 | Fit everything / zoom to 100% |
| ⌘A, ⌘C, ⌘X, ⌘V | Select all, copy, cut, paste (at the cursor) |
| ⌘Z / ⇧⌘Z | Undo / redo |
| ⌫ | Delete (the agent can bring it back; to remove it and its files for good: Settings (top right) → **Clear deleted items**) |
| ⌘↩ | Send to agent |
| ⌘\ | Hide or show the side panels |
| Right-click | Comment here, Text here, Frame, Copy, Paste here, Delete |

You can also paste images, links or text anywhere, drop image files on the board, and double-click empty space
to write a note.

**Comments.** Click a spot and type; Enter saves. A comment shrinks to a pin; click the pin to open it again.
There's no type to pick: write what you mean. The **Comments panel** (top right) lists every comment by state:
*Not sent yet*, *Agent replied*, *With the agent*, *Resolved*. Click one to jump to it. Resolving is just
tidying; nothing waits on it.

**Drawing.** A shape drawn on a design sticks to it: it moves with it, and the agent sees it and what it points
at. Drawn on empty canvas, it's a free shape.

**Frames and sections.** Press F and drag a box, or select items and click **Frame**. Drag a frame by its title;
double-click the title to rename it. The agent groups its work in sections, which grow to fit. The list on the
left shows every section with its open comments and new work; click one to go there.

**Boards.** Each project has its own board. Switch between them with the board name at the top left. Settings (top right)
switches light and dark and clears deleted items.

## Steering the look

DrawPad gives the agent a way of working, not a style: understand what the project already has, write a brief,
try options that really differ, use real content, explain each option, and review its own work before showing
you. The taste comes from your project and from you.

To steer it, write a `DESIGN.md` at the root of your project: principles, references you like, things you don't.
The agent reads it before designing. When you repeat a preference in comments, it offers to add it there.

## Connecting your agent

DrawPad works with any agent that can run terminal commands. The agent needs to know what DrawPad is (its
instructions are in [`skill/SKILL.md`](skill/SKILL.md)), and ideally to hear about your feedback on its own.

| Agent | Knows DrawPad | Hears your feedback |
| --- | --- | --- |
| Claude Code | Automatic (installed as a skill) | Automatic with `drawpad init`; start a new session after it |
| Others (Codex, Cursor, Gemini CLI…) | Paste `skill/SKILL.md` into its instructions file (for example `AGENTS.md`, or Cursor rules) | After you press Send, tell it "check DrawPad" |

## Updating

```sh
drawpad update
```

Open boards pick up the new version on their own.

## Learn more

[DrawPad in detail](docs/details.md): the commands the agent uses, how designs are drawn and checked, how the
agent connection works, where files are kept, uninstalling, troubleshooting, and how it's built.
