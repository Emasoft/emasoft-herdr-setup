# bc-herdr-subagents

A panel for the [Herdr](https://herdr.dev) desktop app that shows the subagents of the Claude Code session in the current tab: which ones are running, who called whom, and how many tokens each model has used.

> [!WARNING]
> **In development.** There is no panel and no installer yet, so there is nothing to use. The [plan](docs/plan-v1.md) says what v1 will do and which parts are done.

It is planned for macOS only.

## Privacy

The mod reads files that Claude Code already keeps in `~/.claude`. It never writes there, changes no Claude Code settings and makes no network requests.

- From a transcript it takes message IDs, model names, token counts, times and tool names, plus the file name for Read, Edit, Write and NotebookEdit. Message IDs stay in the shell script that filters the transcript. Prompts, answers and commands never leave that script.
- From a Claude process it takes only its Herdr terminal ID. The rest of the process's environment is never kept or logged.
- It shows each agent's type and its short task description, as Claude Code wrote them.

## License

[MIT](LICENSE)
