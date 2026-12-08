# Installing Crabstick

Crabstick needs Node.js 20 or newer and a browser. Its one dependency, `mysql2`, is only used in [hosted mode](HOSTING.md).

## Get it

Clone the repository, install it, and link the `crabstick` command onto your PATH:

```bash
git clone https://github.com/ryangjchandler/crabstick.git
cd crabstick
npm install
npm link
```

`npm link` points the global `crabstick` command at this checkout, so pulling new commits updates it. To run it without linking, use `node server.js` from the checkout instead of `crabstick`.

## Run it

Start Crabstick with the folder that holds your scripts:

```bash
crabstick ~/videos/scripts
```

It prints the folder it's reading and the address to open, http://127.0.0.1:4545. Open that in a browser, pick a script, and put the window beside your editor. On a large display, a window about a third of the screen wide works well; + and − change the text size.

Crabstick listens on 127.0.0.1 only, so nothing else on your network can reach it. Stop it with Ctrl-C.

To use another port, set `CRABSTICK_PORT`, and use the same port in your editor's keybindings:

```bash
CRABSTICK_PORT=4600 crabstick ~/videos/scripts
```

## Set up your editor

Follow [EDITORS.md](EDITORS.md) to bind next and back to keys in your editor. To check the server without an editor, send a command with curl; the reply says how many pages received it:

```bash
curl -s -X POST http://127.0.0.1:4545/next
```

## Update or remove it

Run `git pull` in the checkout to update. To remove the command, run `npm unlink -g crabstick`, then delete the checkout.
