# Crabstick

A teleprompter for recording coding screencasts in one take: you read the narration aloud and type the code into Zed while you say it. Put Crabstick in a browser window next to Zed and drive it with keys in Zed, so the editor keeps focus for the whole take. It was built for the [Rust for PHP Developers](https://rustforphp.dev) recording scripts.

It needs only PHP 8.2 or newer and a browser.

## Run it

Point it at a folder of Markdown scripts:

```bash
./crabstick ~/code/rustforphp.dev/examples/scripts
```

Open http://127.0.0.1:4545, pick a script, and put the window beside Zed. Set `CRABSTICK_PORT` to use another port, and change the Zed tasks below to match. Crabstick remembers where you got to in each script, so a reload or a second take starts where you left off; press Home (or send `first`) to go back to the top.

## Scripts

Each `.md` file in the folder, at any depth, is a script, and each subfolder is a group in the list. Scripts follow the Rust for PHP Developers format:

- `# Title` on the first line, then an optional header of `> **Length:** ...`, `> **Project:** ...`, `> **Code:** ...` and `> **Before recording:** ...` lines, shown as a setup card.
- Plain paragraphs are narration.
- Paragraphs starting with a bold bracket, such as ``**[TYPE, below `main`]**`` or ``**[RUN]** `cargo run` ``, are directions.
- Fenced code blocks are code to type, except ` ```text ` blocks, which are output shown for reference.

When the folder has a `README.md` with `## ` headings followed by links into its subfolders, those headings name the groups and set their order. Without one, groups are named after their folders.

## How it reads

- Narration is large white text.
- Code to type sits on a dark panel with an amber bar. Indentation is drawn as faint guides, since Zed indents for you, and a blank line to type shows as "blank line".
- Directions are coloured tags: amber for TYPE, orange for CHANGE, MOVE and REPLACE, red for DELETE, green for RUN with its command, purple for SHOW, HIGHLIGHT and OUTPUT, and blue for SCREEN and SWITCH.
- Output and compiler errors are small and dashed, for reference only.

The script is split into beats. A beat runs up to and including the next code block: the code you type, or the output of a run. The current beat is bright and sits near the top of the window, finished beats fade out, and the next ones wait in grey so you can read ahead. Press next once after you type or run each block. When a beat is taller than the window, next scrolls through it before moving on.

## Drive it from Zed

Zed tasks can send Crabstick a command without taking focus. Add these to your global `~/.config/zed/tasks.json` (run `zed: open tasks`):

```json
[
    {
        "label": "Crabstick: next",
        "command": "curl -s -X POST http://127.0.0.1:4545/next",
        "reveal": "never",
        "hide": "always",
        "show_summary": false,
        "show_command": false,
        "allow_concurrent_runs": true
    },
    {
        "label": "Crabstick: back",
        "command": "curl -s -X POST http://127.0.0.1:4545/back",
        "reveal": "never",
        "hide": "always",
        "show_summary": false,
        "show_command": false,
        "allow_concurrent_runs": true
    }
]
```

Then bind them in `~/.config/zed/keymap.json` (run `zed: open keymap`). Neither key is bound in Zed's default macOS keymap:

```json
[
    {
        "context": "Workspace",
        "bindings": {
            "ctrl-cmd-]": ["task::Spawn", { "task_name": "Crabstick: next" }],
            "ctrl-cmd-[": ["task::Spawn", { "task_name": "Crabstick: back" }]
        }
    }
]
```

The dot at the top right of the page turns green when it's reaching the server. The server also takes `first`, `bigger` and `smaller` the same way, if you want keys for those.

Two side effects: each press is a Zed task, so `task: rerun` reruns the last Crabstick press, and Zed can briefly add a task tab to the terminal panel while curl runs. A foot pedal or Stream Deck can drive it too, by sending the Zed key or running the curl command.

## Keys in the browser window

When the Crabstick window has focus, use →, ↓, Space, Page Down or j for next and ←, ↑, Page Up or k for back. Home goes to the start, + and − change the text size, and Esc goes back to the script list. Clicking a beat jumps to it.

## How it works

`server.php` is a router for PHP's built-in server. It lists and serves the scripts, refusing paths outside the folder, and queues commands posted to `/next`, `/back`, `/first`, `/bigger` and `/smaller` in a file in the system temp folder. The page, `index.html` with `crabstick.js` and `crabstick.css`, parses the Markdown in the browser and polls `/api/commands` about eight times a second.
