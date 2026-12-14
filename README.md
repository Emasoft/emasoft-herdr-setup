# bc-herdr-subagents

[![CI](https://github.com/nemesis312/bc-herdr-subagents/actions/workflows/ci.yml/badge.svg)](https://github.com/nemesis312/bc-herdr-subagents/actions/workflows/ci.yml)

A panel for the [Herdr](https://herdr.dev) desktop app that shows the subagents of the Claude Code session in the current tab: which ones are running, who called whom, and how many tokens each model has used.

![The panel: a chart of agents with lines from caller to callee, the details of one, and token bars per model](docs/images/panel.png)

*Made-up session.*

## Install

You need:

- The Herdr desktop app on macOS. Built against version 0.1.21 and Claude Code 2.1.346.
- The `herdr-app` command. Check with `herdr-app status`, which must work while Herdr is open.
- [Node.js](https://nodejs.org) 20 or newer, and Git.
- Claude Code 2.1.333 or newer, only for the optional plugin that saves your plan limits.

With Herdr open, run:

```sh
git clone https://github.com/nemesis312/bc-herdr-subagents.git
cd bc-herdr-subagents
npm run install-mods
```

There are no packages to install first, and Herdr doesn't need a restart.

The installer changes two things in `~/.config/herdr-app`:

1. Copies the mod to `mods/subagents`.
2. Saves a backup of `keys.json`, then adds `cmd-shift-a` to it. If you already use that key, it is left alone and the installer says so.

Once `keys.json` has been edited, Herdr no longer adds new default shortcuts to it.

## Use

Press `Cmd+Shift+A`, or choose "Show subagents" in the command palette. The panel opens beside the terminal and the keyboard stays where it was. Do the same again to close it. Each tab has at most one panel.

- Click a box for its caller, model, tokens and current tool.
- Each caller shows its working agents, plus up to 3 that finished in the last 5 minutes. The rest go into a "✓ 12 done" box: click it to open it, and **Fold done** at the top to close it.
- The color of the circle is the model. The bars show output tokens per model, split by agent.
- When the boxes don't fit side by side, they go in rows of 3 or 2 under their caller. An agent that called others gets its own row, with its agents right below. In a very narrow panel, the chart becomes an indented tree.
- With several Claude sessions in one tab, the panel shows the one you used last.

| Status | Meaning |
|---|---|
| Working | Active in the last 5 minutes |
| Quiet | Not finished, but no activity for 5 minutes. It may be a long command or a dead agent: Claude Code's files don't tell them apart |
| Done | Finished, with the time it took |
| Stopped | Stopped by you, or left unfinished when Claude was closed |

Colors come from your Herdr theme.

### Limits

- macOS only, and Claude Code only.
- Sessions on remote machines aren't supported.
- Claude Code must use its default folder, `~/.claude`.
- It reads files that Claude Code doesn't document, so an update can break it. The panel then says "Can't read this session".
- It refreshes every 2 seconds while its tab is visible. Very large transcripts can refresh less often.

## Privacy

The mod reads files that Claude Code already keeps in `~/.claude`. It never writes there, changes no Claude Code settings and makes no network requests.

- From a transcript it takes message IDs, model names, token counts, times and tool names, plus the file name for Read, Edit, Write and NotebookEdit. Message IDs stay in the shell script that filters the transcript. Prompts, answers and commands never leave that script.
- From a Claude process it takes only its Herdr terminal ID. The rest of the process's environment is never kept or logged.
- It shows each agent's type and its short task description, as Claude Code wrote them, and the terminal's title as the main session's task. Keep that in mind when you share your screen.

Herdr mods are not sandboxed. This one runs `sh` with macOS's own tools, such as `ps`, `stat`, `grep` and `awk`, only to read.

## Update

```sh
git pull
npm run install-mods
```

## Uninstall

1. Close the panel in every tab.
2. Remove the `cmd-shift-a` line from `~/.config/herdr-app/keys.json`.
3. Delete `~/.config/herdr-app/mods/subagents`.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE). This project is not affiliated with Herdr or Anthropic.
