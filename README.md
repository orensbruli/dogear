# dogear

Bookmarks for Claude Code sessions. Mark a message or a tool row, then jump back
to it without scrolling through the whole conversation.

*To dog-ear a page is to fold its corner so you can find it again.*

## Features

- Bookmark the row you selected with the mouse, or the last reply.
- Jump to a bookmark by number, step to the previous or next one, or pick it in a side pane.
- A yellow `⚑ bookmark` line above every marked row.
- Bookmarks are saved per session and survive `claude --resume`. A forked or
  backgrounded session inherits the bookmarks of the messages it keeps.

## Requirements

- Claude Code with support for hook modules (mods). Developed and tested on 2.1.345.
- The fullscreen terminal layout, needed for mouse selection.

## Install

Inside a Claude Code session:

```
/plugin install dogear --marketplace orensbruli/dogear
/reload-plugins
```

The repository is private, so git on your machine must already have access to
it (an SSH key, or `gh auth login` followed by `gh auth setup-git`).

To update, run this in your shell and then restart Claude Code:

```
claude plugin marketplace update dogear
claude plugin update dogear@dogear
```

## Usage

| Command | What it does |
| --- | --- |
| `/bm` or `/bm list` | Print the bookmarks |
| `/bm pane` or `/bm-pane` | Open or close the bookmarks pane |
| `/bm add [note]` or `/bm-add [note]` | Bookmark the selection, or the last reply |
| `/bm go <n>` | Jump to bookmark `n` |
| `/bm-prev`, `/bm-next` | Jump to the previous or next bookmark, wrapping around |
| `/bm rename <n> <note>` | Change the note of a bookmark |
| `/bm rm <n>` | Remove a bookmark |

To bookmark a specific row, select some of its text with the mouse and run
`/bm add`. The selected text becomes the excerpt shown in the list. The command
answers `Marked (selection)` or `Marked (last reply)`, so you can tell which row
it took. A row can only be bookmarked once.

Bookmarks are numbered in conversation order, so a number can change when you
add or remove one.

### Pane

- Jump: click a bookmark, press `Enter` on it, or press its number (1 to 9).
- Rename: press `✎`, type the note and press `Enter`. An empty note shows the
  excerpt again.
- Delete: press `✕`.
- Undo: **Undo delete** or **Undo rename** (or `u`) reverts the last change
  made in the pane. Only one level is kept, until the pane is reopened or a
  command changes the list.
- `↑` and `↓` move from row to row. `Tab` also reaches `✎` and `✕`.
- `Esc` closes the pane while it has focus.

## Keyboard shortcuts

Plugins do not install key bindings. Add these to `~/.claude/keybindings.json`,
merging them with any bindings you already have:

```json
{
  "$schema": "https://www.schemastore.org/claude-code-keybindings.json",
  "bindings": [
    {
      "context": "Chat",
      "bindings": {
        "ctrl+up": "command:bm-prev",
        "ctrl+down": "command:bm-next",
        "ctrl+x m": "command:bm-add",
        "ctrl+x l": "command:bm-pane"
      }
    }
  ]
}
```

`ctrl+up` and `ctrl+down` also move through the diff file list by default, and
some window managers and terminals use them too. Pick other keys if they clash.
The bindings act while the prompt has focus.

## Limitations

- A selection that spans several rows, or lies outside the transcript, is
  ignored, and the last reply is bookmarked instead.
- Jumping to rows far back in a very long or compacted session has not been tested.
- Bookmarks are stored on the local machine only.

## Development

```
claude --plugin-dir .             # load the working copy in a new session
claude plugin validate --strict . # check the manifests and the module
claude plugin test .              # run the tests
```

| Path | Contents |
| --- | --- |
| `hooks/register.tsx` | Commands, `⚑` marker and pane |
| `hooks/arrange.ts` | Ordering and de-duplication |
| `hooks/neighbour.ts` | Previous and next navigation |
| `hooks/row.ts` | `↑` and `↓` in the pane |
| `hooks/inherit.ts` | Bookmarks of forked sessions |
| `hooks/register.test.tsx` | Tests |
| `types/index.d.ts` | Shape of the stored bookmarks |

Bump `version` in `.claude-plugin/plugin.json` on every release. Installed
copies do not update otherwise.

## License

[MIT](LICENSE)
