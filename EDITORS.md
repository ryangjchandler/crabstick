# Driving Crabstick from your editor

Crabstick is driven by HTTP requests, so any editor that can run a command from a key can drive it without losing focus. A key in the editor runs `curl`, the server pushes the command to the open page, and the page moves straight away.

| Request | What it does |
| --- | --- |
| `POST /next` | Next beat, or scroll through a beat taller than the window |
| `POST /back` | Previous beat, or scroll back up through a tall beat |
| `POST /first` | Back to the top of the script |
| `POST /bigger`, `POST /smaller` | Change the text size |

The address is `http://127.0.0.1:4545` unless you started Crabstick with another `CRABSTICK_PORT`. The reply says how many pages received the command, which is handy for checking with curl:

```bash
curl -s -X POST http://127.0.0.1:4545/next
```

Pick keys you can reach without leaving the home row and that your editor doesn't already use. The examples use ctrl-cmd-] and ctrl-cmd-[ in GUI editors, and F8 and F7 in terminal editors, because the terminal keeps cmd for itself. Bind them in insert mode too where the editor has modes, so you can press next mid-sentence while typing.

Vim and Neovim are tested against a running Crabstick, and Zed against hosted Crabstick. The others follow each editor's documentation.

The examples drive local Crabstick. For [hosted Crabstick](HOSTING.md), change `http://127.0.0.1:4545` to your hosted URL and send the token with each press. Set `CRABSTICK_TOKEN` in the environment your editor starts from, and add the header to each curl command:

```bash
curl -s -X POST -H "Authorization: Bearer $CRABSTICK_TOKEN" https://<your-crabstick>/next
```

In Neovim, add `'-H', 'Authorization: Bearer ' .. vim.env.CRABSTICK_TOKEN` to the list passed to `vim.system`, and in Vim, `'-H', 'Authorization: Bearer ' . $CRABSTICK_TOKEN` to the list passed to `job_start`. In Sublime Text, pass `headers={"Authorization": "Bearer " + os.environ["CRABSTICK_TOKEN"]}` to `urllib.request.Request`, with `import os` at the top.

## Zed

Add two tasks to `~/.config/zed/tasks.json` (run `zed: open tasks`). `reveal: never` and `hide: always` keep the terminal out of the way:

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

Bind them in `~/.config/zed/keymap.json` (run `zed: open keymap`). Neither key is bound in Zed's default macOS keymap:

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

Each press is a Zed task, so `task: rerun` reruns the last Crabstick press, and Zed can briefly add a task tab to the terminal panel while curl runs.

### Zed with hosted Crabstick

Zed opened from the Dock doesn't see variables set in your shell profile, so keep the token in a file instead of `CRABSTICK_TOKEN`. Create the token as [HOSTING.md](HOSTING.md) describes and save it:

```bash
mkdir -p ~/.config/crabstick
printf '%s' 'YOUR_TOKEN' > ~/.config/crabstick/token
chmod 600 ~/.config/crabstick/token
```

Then use these tasks instead of the local ones, with your hosted URL in place of `crabstick.laravel.cloud`. `--max-time 3` stops a press from hanging if the network drops:

```json
[
    {
        "label": "Crabstick: next",
        "command": "curl -s --max-time 3 -X POST -H \"Authorization: Bearer $(cat ~/.config/crabstick/token)\" https://crabstick.laravel.cloud/next",
        "reveal": "never",
        "hide": "always",
        "show_summary": false,
        "show_command": false,
        "allow_concurrent_runs": true
    },
    {
        "label": "Crabstick: back",
        "command": "curl -s --max-time 3 -X POST -H \"Authorization: Bearer $(cat ~/.config/crabstick/token)\" https://crabstick.laravel.cloud/back",
        "reveal": "never",
        "hide": "always",
        "show_summary": false,
        "show_command": false,
        "allow_concurrent_runs": true
    }
]
```

The keymap stays the same. Before recording, open your hosted Crabstick in the browser, sign in with the password, pick a script, and wait for the green dot that shows the page is listening for presses. If the app sleeps when idle, the first press after a long break can take a few seconds while it wakes, so open the page before you start.

## VS Code, Cursor and Windsurf

Run `Tasks: Open User Tasks` and add two tasks. The presentation settings stop the terminal panel from opening, and `instanceLimit` lets quick presses overlap:

```json
{
    "version": "2.0.0",
    "tasks": [
        {
            "label": "Crabstick: next",
            "type": "shell",
            "command": "curl -s -o /dev/null -X POST http://127.0.0.1:4545/next",
            "presentation": { "reveal": "never", "focus": false, "echo": false, "showReuseMessage": false, "close": true },
            "runOptions": { "instanceLimit": 10 },
            "problemMatcher": []
        },
        {
            "label": "Crabstick: back",
            "type": "shell",
            "command": "curl -s -o /dev/null -X POST http://127.0.0.1:4545/back",
            "presentation": { "reveal": "never", "focus": false, "echo": false, "showReuseMessage": false, "close": true },
            "runOptions": { "instanceLimit": 10 },
            "problemMatcher": []
        }
    ]
}
```

Then run `Preferences: Open Keyboard Shortcuts (JSON)` and bind them:

```json
[
    { "key": "ctrl+cmd+]", "command": "workbench.action.tasks.runTask", "args": "Crabstick: next" },
    { "key": "ctrl+cmd+[", "command": "workbench.action.tasks.runTask", "args": "Crabstick: back" }
]
```

On Windows and Linux, use keys such as `ctrl+alt+]` and `ctrl+alt+[` instead.

## JetBrains IDEs

This works the same in PhpStorm, RustRover, IntelliJ IDEA and the other JetBrains IDEs.

1. In Settings, go to Tools → External Tools and add a tool named "Crabstick next". Set Program to `curl` and Arguments to `-s -o /dev/null -X POST http://127.0.0.1:4545/next`.
2. Under Advanced Options, untick "Synchronize files after execution" and "Open console for tool output", so the IDE stays as it is.
3. Add a second tool, "Crabstick back", with `/back` at the end of the arguments.
4. In Settings → Keymap, open External Tools, right-click each tool, choose Add Keyboard Shortcut, and press the key you want.

## Neovim

Neovim 0.10 or newer. Add this to your `init.lua`:

```lua
local function crabstick(action)
    return function()
        vim.system({ 'curl', '-s', '-o', '/dev/null', '-X', 'POST', 'http://127.0.0.1:4545/' .. action })
    end
end

vim.keymap.set({ 'n', 'i' }, '<F8>', crabstick('next'), { desc = 'Crabstick: next' })
vim.keymap.set({ 'n', 'i' }, '<F7>', crabstick('back'), { desc = 'Crabstick: back' })
```

`vim.system` runs curl in the background, so pressing F8 in insert mode doesn't interrupt what you're typing.

## Vim

Vim 8.2 or newer, built with `+job` (check `:version`). Add this to your `.vimrc`:

```vim
function! s:Crabstick(action) abort
    call job_start(['curl', '-s', '-o', '/dev/null', '-X', 'POST', 'http://127.0.0.1:4545/' . a:action])
endfunction

nnoremap <silent> <F8> <Cmd>call <SID>Crabstick('next')<CR>
inoremap <silent> <F8> <Cmd>call <SID>Crabstick('next')<CR>
nnoremap <silent> <F7> <Cmd>call <SID>Crabstick('back')<CR>
inoremap <silent> <F7> <Cmd>call <SID>Crabstick('back')<CR>
```

`<Cmd>` mappings run without leaving insert mode, and `job_start` doesn't wait for curl.

## Sublime Text

Choose Tools → Developer → New Plugin, replace its contents with this, and save it as `crabstick.py` in the `User` folder it suggests:

```python
import threading
import urllib.request

import sublime_plugin


class CrabstickCommand(sublime_plugin.WindowCommand):
    def run(self, action):
        def send():
            request = urllib.request.Request("http://127.0.0.1:4545/" + action, method="POST")
            try:
                urllib.request.urlopen(request, timeout=1)
            except OSError:
                pass

        threading.Thread(target=send).start()
```

Then choose Preferences → Key Bindings and add:

```json
[
    { "keys": ["ctrl+super+]"], "command": "crabstick", "args": { "action": "next" } },
    { "keys": ["ctrl+super+["], "command": "crabstick", "args": { "action": "back" } }
]
```

## Helix

Add this to `~/.config/helix/config.toml`:

```toml
[keys.normal]
F8 = ":run-shell-command curl -s -o /dev/null -X POST http://127.0.0.1:4545/next"
F7 = ":run-shell-command curl -s -o /dev/null -X POST http://127.0.0.1:4545/back"

[keys.insert]
F8 = ":run-shell-command curl -s -o /dev/null -X POST http://127.0.0.1:4545/next"
F7 = ":run-shell-command curl -s -o /dev/null -X POST http://127.0.0.1:4545/back"
```

## Any editor, with a global hotkey

If your editor can't run commands from a key, or you switch between apps during a take, bind a system-wide hotkey instead. It works whichever app has focus, and the key no longer reaches any app.

On macOS with [Hammerspoon](https://www.hammerspoon.org), add this to `~/.hammerspoon/init.lua` and reload the config:

```lua
local function crabstick(action)
    return function()
        hs.http.asyncPost('http://127.0.0.1:4545/' .. action, '', nil, function() end)
    end
end

hs.hotkey.bind({ 'ctrl', 'cmd' }, ']', crabstick('next'))
hs.hotkey.bind({ 'ctrl', 'cmd' }, '[', crabstick('back'))
```

Raycast and Alfred script commands, Stream Deck buttons and other launchers work too: have them run `curl -s -X POST http://127.0.0.1:4545/next`. A USB foot pedal can send whichever key you bound above.
