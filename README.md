<p align="center"><img src="public/logo.svg" alt="Crabstick" width="160"></p>

# Crabstick

A teleprompter for recording coding screencasts in one take, reading the narration aloud while you type the code. Put Crabstick in a browser window next to your editor and drive it with keys in the editor, so the editor keeps focus for the whole take.

```bash
crabstick ~/videos/scripts
```

Then open http://127.0.0.1:4545 and pick a script. [INSTALL.md](INSTALL.md) covers getting it running, [EDITORS.md](EDITORS.md) sets up the keys in your editor, and [SPEC.md](SPEC.md) defines the script format.

Crabstick can also run online, on Laravel Cloud or any Node host. Hosted mode keeps scripts in MySQL, grouped into projects and modules, behind a password, with an MCP server so an agent can write and edit them. [HOSTING.md](HOSTING.md) covers it.

## How it reads

- Narration is large white text.
- Code to type sits on a dark panel with an amber bar. Indentation is drawn as faint guides, since your editor indents for you, and a blank line to type shows as "blank line".
- Directions are coloured tags: amber for TYPE, orange for CHANGE, MOVE and REPLACE, red for DELETE, green for RUN with its command, purple for SHOW, HIGHLIGHT and OUTPUT, and blue for SCREEN and SWITCH.
- Output and compiler errors are small and dashed, for reference only.
- A setup card at the top shows the script's length and what to have ready before recording.
- A script's attachments, such as the finished example code, sit in a panel on the right with line numbers and syntax highlighting, for reference while you read. The Code button in the top bar, or c, shows and hides it.

The script is split into beats. A beat runs up to and including the next code block: the code you type, or the output of a run. The current beat is bright and sits near the top of the window, finished beats fade out, and the next ones wait in grey so you can read ahead. Press next once after you type or run each block. When a beat is taller than the window, next scrolls through it before moving on.

Crabstick remembers where you got to in each script, so a reload or a second take starts where you left off. Press Home, or send `first`, to go back to the top.

## Controls

From your editor, a key sends `next` or `back` to Crabstick; see [EDITORS.md](EDITORS.md). The dot at the top right of the page turns green when the page is connected.

When the Crabstick window has focus, use →, ↓, Space, Page Down or j for next and ←, ↑, Page Up or k for back. Home goes to the start, + and − change the text size, c shows or hides the attached code, and Esc goes back to the script list. Clicking a beat jumps to it, and typing in the list's filter box narrows it down.

## How it works

`server.js` is a Node server. In local mode it listens on 127.0.0.1 only and reads the scripts folder, refusing paths outside it. In hosted mode it reads MySQL through `mysql2`, its one dependency, and adds the password page and the MCP server at `/mcp`. A `POST` to `/next`, `/back`, `/first`, `/bigger` or `/smaller` is pushed straight to every open page over server-sent events. The page in `public/` parses the Markdown in the browser.
