# Script file specification

A Crabstick script is a Markdown file that someone reads aloud while typing code in one continuous take. This page defines what Crabstick reads from a script and how it shows it. Anything not covered here is shown as narration.

## A short example

````markdown
# Structs

> **Length:** about 8 minutes
> **Before recording:** open an empty `examples/structs.rs`, with a terminal next to it.

Rust doesn't have classes. It has structs, so let's write one.

**[SCREEN: editor, empty `examples/structs.rs`]**

We use the struct keyword, then the name, Person, and a pair of curly braces.

```rust
struct Person {
```

Inside, a name field, which is a String. Then we close the braces.

```rust
    name: String,
}
```

**[RUN]** `cargo run -q --example structs`

```text
error[E0601]: `main` function not found in crate `structs`
```

Rust wants a main function, so that's next.
````

## Files and folders

This section is for local mode, which reads a folder. In [hosted mode](HOSTING.md), scripts live in projects and their modules instead: each module is a group, its position and name replace the folder's order and name, and a script's address is `#/<project>/<script>`. Everything from Title onwards applies to both.

- A script is a UTF-8 file ending in `.md`, at any depth inside the folder Crabstick is started with. Line endings can be LF or CRLF.
- Files named `README.md` are never scripts.
- Scripts are grouped by the folder they're in and sorted by path within it, so number them to set their order: `01-structs.md`, `02-enums.md`.
- A script's path, relative to the scripts folder, is its address in the page, such as `#/02-custom-data-structures/01-structs.md`. Renaming a file loses the reading position saved for it.

### Group names and order

Without a `README.md` at the top of the scripts folder, each group is named after its folder, without a leading number and with dashes as spaces (`02-custom-data-structures` becomes "Custom Data Structures"), and groups are sorted by folder path.

With one, Crabstick reads its links to Markdown files in subfolders:

- A link to a script, such as `[Structs](02-custom-data-structures/01-structs.md)`, names that script's folder after the nearest `## ` heading above the link. A leading number such as `2. ` is dropped from the heading.
- A link to a subfolder's `README.md`, such as `[Log analyser](projects/log-analyser/README.md)`, names that folder after the link text.
- The first link to a folder decides its name, and folders are ordered by where that first link appears. Folders the README doesn't link to come after, sorted by path.
- Links to scripts before the first `## ` heading, links to files outside the scripts folder, and links to URLs are ignored.

## Title

The first line starting with `# ` is the script's title. It names the script in the list and in the page. Put it on the first line: the list only looks at the first 12 lines, and uses the file name when it finds no title there.

## Header

Lines starting with `>` that come before the first paragraph or code block are the header. Each header line in the form `> **Name:** value` is a field. Crabstick shows these four fields, in this order, in a setup card above the first beat:

| Field | Use |
| --- | --- |
| `Length` | How long the recording runs, such as `about 8 minutes`. Also shown in the script list, without "about", when it's in the first 12 lines. |
| `Project` | The project the episode belongs to. |
| `Code` | The finished code the script builds up to. Links show as their text. In local mode, each file it links to, relative to the script, is an attachment; see below. |
| `Before recording` | What to have open and ready before the take. |

Other fields, such as `> **Re-record:** ...`, are allowed and ignored.

### Attachments

A script's attachments are files kept with it for reference, usually the full example code it builds up to, such as `structs.rs`. Crabstick shows them in a panel beside the script, one tab per file, with syntax highlighting picked by the file's extension: `.rs`, `.php`, `.js`, `.ts`, `.json`, `.sh`, `.toml` and `.yaml`. Other files show as plain text.

In local mode, a script's attachments are the files its `Code` field links to, relative to the script, such as `` > **Code:** [`structs.rs`](../../episodes/examples/structs.rs) ``. Crabstick reads them even when they're outside the scripts folder, and skips links to URLs and to files that don't exist. In [hosted mode](HOSTING.md), attachments are stored with the script. Header lines that aren't fields are ignored. A `>` line after the header is shown as narration, `>` included.

## Body

After the header, the script is a sequence of blocks separated by blank lines. There are three kinds.

### Code blocks

A line starting with three backticks opens a code block, and the next line starting with three backticks closes it. Everything between is kept exactly, including indentation. A block left open runs to the end of the file. Fences of tildes, longer fences, nested fences and indented code blocks are not supported.

The language after the opening backticks decides what the block is:

- `text`, or no language: output, such as a program's output or a compiler error. It's shown small and dimmed, for reference, and isn't read aloud.
- Any other language, such as `rust`, `php`, `bash` or `toml`: code to type. It's shown large on a dark panel, with the language in the corner.

In code to type:

- Leading spaces are drawn as faint guides, one every four spaces, because the editor indents for you. Use spaces, not tabs.
- An empty first line means "type a blank line first" and is shown as a marker, as is any other empty line.
- Long lines wrap, and the wrapped part hangs under the line's indentation.
- Keep each block to the few lines typed while saying the narration above it. One to four lines reads best.

### Directions

A paragraph that starts with `**[` and has a matching `]**` is a direction: something to do rather than say.

```markdown
**[TYPE, between the struct and `main`]**
**[CHANGE the `birthday` signature]**
**[RUN]** `cargo run -q --example structs`
**[SHOW the compiler error, and HIGHLIGHT the second line]**
**[The size of a Box is 8 bytes on a 64-bit machine]**
```

Inside the brackets, the leading run of capitalised words, each at least two letters long, is the verb (`TYPE`, `SELECT ALL`). The rest, after any comma, colon or space, is the detail. Text after the closing `]**`, usually a command in backticks, is shown on its own line below, with code in backticks shown large.

The first word of the verb sets the colour:

| Verbs | Colour | Meaning |
| --- | --- | --- |
| `TYPE`, `CREATE`, `COPY` | Amber | Type or add code here |
| `CHANGE`, `REPLACE`, `MOVE`, `CUT` | Orange | Edit code already on screen |
| `DELETE`, `SELECT` | Red | Remove code |
| `RUN` | Green | Run a command |
| `SHOW`, `HIGHLIGHT`, `HOVER`, `OUTPUT` | Purple | Point something out on screen |
| `SCREEN`, `SWITCH`, `BACK`, and any other verb | Blue | Change what's on screen |
| No verb | Grey italic | A note to the presenter |

A direction ends at the next blank line, so give each one its own paragraph.

### Narration

Every other paragraph is narration, read aloud. Lines of one paragraph run together, so a single line break is a space.

Narration, directions and header fields support this inline Markdown:

- `` `code` `` in single backticks, shown in a monospace font. Double backticks are not supported.
- `**bold**` and `*italic*`.
- `[text](url)`, shown as its text only, since links can't be clicked while recording.

Anything else is shown as written: headings other than the title, lists, tables and images. HTML is shown as text, not rendered.

## Beats

Crabstick splits the body into beats, the unit that next and back move through. A beat runs from the end of the previous beat up to and including the next code block of either kind, so each press means "I've typed this" or "I've run this". Narration and directions after the last code block form the final beat.

Write a script so that each beat ends with the action the presenter has just done:

1. A sentence or two naming what's about to be typed, token by token where it matters.
2. Any direction that moves the cursor or changes the screen.
3. The code block typed while saying it.
4. Up to a sentence or two of explanation, which starts the next beat.

A beat taller than the window still works: next scrolls through it before moving on. But short beats, each ending in a small code block, are what make the take easy to read.
