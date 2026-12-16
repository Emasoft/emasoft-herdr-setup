# Keeper

Hibernate, resume and restart the Claude Code and Codex sessions running in Herdr.

Open it with `ctrl-shift-r`.

- **hibernate**: quits the agent (esc, then ctrl+c) and keeps its session id, folder and safe launch flags.
- **resume**: runs `claude --resume <id>` or `codex resume <id>` in the same terminal, or in a new tab if that terminal is gone.
- **restart**: hibernate, then resume.
- A project with several sessions has the same buttons for all of them.
- **Not running any more** lists sessions that were running when last seen and whose terminal is back at a shell, for example after a reboot.

hibernate, restart and forget need a second click.

**Before you hibernate or restart:** quitting the agent loses any text typed in its input box and not sent. An agent that is working, waiting on a question, or has background commands running is refused; `python3 keeper.py hibernate <terminal> --force` overrides that and ends what it was doing.

A resumed session keeps only an allowlist of launch flags. The original prompt, Claude's `--settings`, `--permission-mode` and `--dangerously-skip-permissions`, and all of Codex's flags except the model, `--oss` and `--no-alt-screen` are dropped. Claude's `--add-dir`, `--agent`, `--plugin-dir` and `--mcp-config` are kept, because a session often needs them to work; they can widen what the agent may do (more folders, an agent's own permission mode, a plugin's hooks), exactly as they did when you first launched it.

Records are in `~/.config/herdr-app/data/keeper/records.json`. Over9k's sidebar refreshes them once a minute.

Unit tests: `PYTHONPATH=. python3 -B test_keeper.py`
