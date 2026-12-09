# Hosting Crabstick

In hosted mode, Crabstick keeps your scripts in MySQL instead of a folder. A password page protects it, and an MCP server lets an agent such as Amp or Claude create and edit scripts. Your editor keys still drive the prompter, sending a token with each press.

Hosted mode starts when you run `crabstick` with no folder and the database is configured. It listens on every interface, on `PORT` if it's set.

## What it stores

A project, such as a course, has many modules, and a module, such as a chapter, has many scripts. A script can also sit directly in its project, outside any module. Projects, modules and scripts each have a slug, lowercase letters, numbers and dashes, and a position that sets their order.

The page shows each project as a heading, its scripts outside any module first, then each module as a group. A script's slug is unique in its project and its address leaves the module out, `#/<project>/<script>` such as `#/rust-for-php-developers/structs`, so moving a script between modules keeps its address and saved reading position. Deleting a module keeps its scripts in the project.

A script's title and length come from its Markdown, as described in [SPEC.md](SPEC.md), so a script needs a `# Title` line.

A script can also have attachments, files such as the finished example code, which the page shows in a panel beside the script. Each has a name, such as `structs.rs`, that's unique within its script, and deleting a script deletes its attachments.

## Settings

| Variable | Use |
| --- | --- |
| `CRABSTICK_PASSWORD` | Required. The password for the page. Changing it signs every browser out. Sessions otherwise last 30 days. |
| `DATABASE_URL` | The MySQL connection, such as `mysql://user:password@host:3306/crabstick`. Laravel Cloud sets this when you attach a database. |
| `DB_HOST`, `DB_PORT`, `DB_DATABASE`, `DB_USERNAME`, `DB_PASSWORD` | Used instead of `DATABASE_URL` when it isn't set. |
| `PORT` | The port to listen on. Defaults to 4545. |

Crabstick creates its tables when it starts, and again with `crabstick migrate`, which is safe to run on every deploy.

## Deploy to Laravel Cloud

1. Create an application from the Crabstick repository, or your fork of it. Cloud detects Node.js from `package.json`.
2. On the infrastructure canvas, add a Laravel MySQL database and attach it. Cloud injects `DATABASE_URL`.
3. Under environment variables, add `CRABSTICK_PASSWORD`.
4. Keep the build command Cloud suggests, `npm ci --audit false`, and the start command `node server.js`. Set the deploy command to `node server.js migrate`.
5. Deploy, then open the environment's URL and sign in.

Crabstick passes presses to open pages in memory, so run one instance: set the App cluster's replicas to 1 and leave autoscaling off. With scale to zero on, the first visit before a session takes a few seconds to wake it.

### Create the token

The token signs in your editor keys and MCP clients. Create it once with the Laravel Cloud CLI:

```bash
cloud command:run
```

Choose the environment and run `node server.js token`. It prints the token once; save it in your password manager. Running it again creates a new token and stops the old one working, so you'd update your editor and MCP client too. The command's output stays in the environment's command history, so treat that history as sensitive.

### Copy your scripts in

Run the import from your machine against the hosted database. Enable the database's public endpoint, copy its connection details from View credentials into `DATABASE_URL`, then run:

```bash
DATABASE_URL='mysql://…' crabstick import ~/code/my-course/scripts "My Course"
```

The folder becomes one project with that name. Each subfolder group becomes a module, in the folder's order and named as the folder's README names it, and scripts at the top of the folder sit outside any module. A script's slug is its file name without the leading number; when two folders use the same file name, the folder goes in front. The files each script's `Code` field links to become its attachments. Importing again updates modules, scripts and attachments with the same slugs or names and leaves the rest alone. Disable the public endpoint afterwards.

## Connect an MCP client

The MCP server is at `https://<your-crabstick>/mcp`, over Streamable HTTP, and expects the token as a Bearer token. In Amp, for example:

```bash
amp mcp add crabstick --header "Authorization=Bearer crabstick_…" https://<your-crabstick>/mcp
```

Other clients take the same URL and header. It offers these tools:

| Tool | What it does |
| --- | --- |
| `list_projects` | Every project in order, with its number of modules and scripts |
| `create_project` | A new project, last unless given a position |
| `update_project` | Rename a project, change its slug or move it |
| `delete_project` | Delete a project with all its modules and scripts |
| `list_modules` | A project's modules in order, with their number of scripts |
| `create_module` | A new module, last in its project unless given a position |
| `update_module` | Rename a module, change its slug or move it |
| `delete_module` | Delete a module, keeping its scripts in the project |
| `list_scripts` | A project's scripts in order with their modules and number of attachments, optionally one module's, without their content |
| `get_script` | A script's Markdown |
| `create_script` | A new script from Markdown, in a module if given one, last there unless given a position |
| `update_script` | Replace a script's Markdown, rename it, reorder it, or move it to another module or project |
| `delete_script` | Delete a script and its attachments |
| `list_attachments` | A script's attachments, with their number of lines |
| `get_attachment` | One attachment's content |
| `save_attachment` | Attach a file to a script, or replace the one with the same name |
| `delete_attachment` | Delete an attachment |

The `crabstick://spec` resource holds [SPEC.md](SPEC.md), so an agent can read the script format before writing one.

## Drive it from your editor

Point your editor keys at the hosted URL and add the token as a header. [EDITORS.md](EDITORS.md) covers each editor.

```bash
curl -s -X POST -H "Authorization: Bearer $CRABSTICK_TOKEN" https://<your-crabstick>/next
```

Each press now travels to Laravel Cloud and back down to the page, which adds a short delay. If your connection drops mid-take the prompter stops moving, so keep local mode, `crabstick <folder>`, as the fallback.

## What's open without signing in

The password page, the page's stylesheet and script, and `/up`, a health check that returns `{"ok":true}`. Everything else needs either a signed-in browser or the token, and the token only drives the prompter and the MCP server. It can't read scripts through the page.
