# Keeper

Hibernate, resume and restart the Claude Code and Codex sessions running in Herdr.

Open it with `ctrl-shift-r`.

- **hibernate**: quits the agent (esc, then ctrl+c) and keeps its session id, folder and safe launch flags.
- **resume**: runs `claude --resume <id>` or `codex resume <id>` in the same terminal, or in a new tab if that terminal is gone.
- **restart**: hibernate, then resume.
- A project with several sessions has the same buttons for all of them.
- **Not running any more** lists sessions that were running when last seen and whose terminal is back at a shell, for example after a reboot.

hibernate, restart and forget need a second click. An agent that is working or waiting on a question is refused; `python3 keeper.py hibernate <terminal> --force` overrides that.

Permission-bypass flags and the original prompt are never carried over to a resumed session.

Records are in `~/.config/herdr-app/data/keeper/records.json`. Over9k's sidebar refreshes them once a minute.

Unit tests: `PYTHONPATH=. python3 -B test_keeper.py`
