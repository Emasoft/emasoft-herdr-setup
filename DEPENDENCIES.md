# Dependencies

Written by `save-my-herdr-setup.py`. Versions are the ones on the computer the setup was saved from.

- Over9k: https://github.com/herunan/herdr-over9k at `2fde4a48f99b94b7ccbc8240c6504e96e4ed7997`
- Herdr: herdr-app 0.1.21
- herdr-core: hc 0.1.23
- git: git version 2.98.0
- jq: jq-1.8.2
- python3: Python 3.15.3 (needs SQLite with FTS5 trigram)
- node: v26.15.1 (Over9k's simulator and web preview, Guardian's secret redaction)
- C compiler: Apple clang version 21.0.0 (clang-2100.5.3.3) (Over9k's chat view)

## Pinned third-party sources

Restore takes each from its tag in this repo, never from upstream (see third-party.json).

- bc-herdr-subagents: https://github.com/nemesis312/bc-herdr-subagents at `b33f532ab588aa1110be20609540780142512e85` (MIT)

## Claude Code plugins

- `bc-plan-limits@bc-herdr-subagents` from the pinned bc-herdr-subagents

## Claude Code skills

- `guardian-evidence` (in claude-skills/)

## Installed mods

| Mod | Source |
|---|---|
| `agents` | Herdr built-in |
| `changes` | Herdr built-in |
| `changes-light` | custom (in mods/) |
| `confirm` | Herdr built-in |
| `files` | Herdr built-in |
| `files-light` | custom (in mods/) |
| `help` | Herdr built-in |
| `kanban-view` | custom (in mods/) |
| `keeper` | custom (in mods/) |
| `machine-add` | Herdr built-in |
| `menu` | Herdr built-in |
| `new-menu` | Herdr built-in |
| `over9k` | Over9k + patch |
| `over9k-chat` | Over9k + patch |
| `over9k-chat-media` | Over9k |
| `over9k-close` | Over9k |
| `over9k-extensions` | Over9k + patch |
| `over9k-footer` | Over9k |
| `over9k-handoff` | Over9k |
| `over9k-menu` | Over9k |
| `over9k-new-menu` | Over9k |
| `over9k-options` | Over9k |
| `over9k-pane` | Over9k + patch |
| `over9k-panel` | Over9k |
| `over9k-preview` | Over9k |
| `over9k-preview-screen` | Over9k |
| `over9k-prompts` | Over9k + patch |
| `over9k-rename` | Over9k |
| `over9k-search` | Over9k |
| `over9k-server-stop` | Over9k |
| `over9k-switcher` | Over9k |
| `over9k-tabs` | Over9k + patch |
| `over9k-todos` | Over9k + patch |
| `over9k-usage` | Over9k + patch |
| `over9k-viewtabs` | custom (in mods/) |
| `pane` | Herdr built-in |
| `peek` | Herdr built-in |
| `picker` | Herdr built-in |
| `prompt` | Herdr built-in |
| `sheet-pane` | Herdr built-in |
| `sheet-side` | Herdr built-in |
| `sheet-tabs` | Herdr built-in |
| `spaces` | Herdr built-in |
| `subagents` | bc-herdr-subagents (pinned) + patch |
| `tabs` | Herdr built-in |
| `terminals-bar` | Herdr built-in |
| `terminals-pane` | Herdr built-in |
| `toast` | Herdr built-in |
| `win98` | Herdr built-in |
| `workspace-chrome` | Herdr built-in |
| `workspace-status` | Herdr built-in |
| `worktree` | Herdr built-in |
