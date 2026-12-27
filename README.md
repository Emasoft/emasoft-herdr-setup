# emasoft-herdr-setup

My [Herdr](https://herdr.dev) setup: [Over9k](https://github.com/herunan/herdr-over9k), [bc-herdr-subagents](https://github.com/nemesis312/bc-herdr-subagents) and my own mods, plus my changes to them, with a script to save it and a script to restore it.

## Restore or update Herdr from this repo

```sh
git clone https://github.com/Emasoft/emasoft-herdr-setup.git
python3 emasoft-herdr-setup/restore-my-herdr-setup.py
```

On a new Mac, if macOS asks to install the command line developer tools for `python3`, accept and run it again. The script then:

1. installs what is missing, asking first: Homebrew, `git`, `jq`, `node`, a `python3` with FTS5, and Herdr and its core at the saved versions (`config/herdr.json`)
2. builds every patched mod in a temporary folder first, so a patch that no longer applies stops it before anything is installed
3. saves a copy of your current mods and keys in `<herdr-home>/backups/`
4. installs the **pinned** copy of Over9k stored in this repo (tag `pinned-over9k-<commit>`) with its own installer (never the latest version)
5. installs the other people's mods listed in `third-party.json` at their **pinned** commit (tag `pinned-<source>-<commit>` in this repo, never downloaded from their project), with the patches in `patches/third-party/`
6. applies the patches in `patches/`, the mods in `mods/`, layouts, `settings.json` and key bindings (themes and avatars are added only where no file with that name exists)
7. installs the Claude Code plugins the mods need (listed in `third-party.json`), from the same pinned commit, as a local marketplace in `~/.local/share/emasoft-herdr-setup/marketplaces/`
8. installs the Claude Code skills in `claude-skills/` into your Claude Code skills folder (`~/.claude/skills/`), replacing an older copy after saving it in `<herdr-home>/backups/`. `guardian-evidence` is part of the Guardian mod: agents use it to search Guardian's events, with plain SQL too, and to read its evidence with secrets hidden
9. turns off Over9k's Update button, which would install stock Over9k over the patches

It is safe to run again, and it keeps `.git` and `.gitignore` in your mod folders. Over9k's installer also offers to set up Claude Code (a to-do rule, command and hook); `--yes` accepts that, `--no-claude` skips it and the Claude Code skills and plugins.

A missing Herdr is installed at the saved version, with the checksums recorded when it was saved; its built-in mods come with it. One already installed is left alone, and the app updates itself later. The restore says so when your Herdr version differs from the saved one.

To update later: `git -C emasoft-herdr-setup pull`, then run the restore script again.

## Save the current Herdr setup into this repo

```sh
python3 save-my-herdr-setup.py
git status        # review, then commit and push (with --tags after a new pin)
```

It stores changed Over9k mods and changed third-party mods as patches against their pinned copy, stores whole any mod that comes from none of them nor Herdr, copies layouts, key bindings, themes and the Claude Code skills the mods use, records the Herdr version, and rewrites `DEPENDENCIES.md` with the installed mods, the pins and tool versions. It never commits or pushes.

If something saved here is not installed on this computer, it stops instead of deleting it from the repo. For a mod you removed on purpose, add `--drop <name>`.

Herdr's built-in mods are not saved. Herdr puts its own version back at every start and moves an edited one to `<name>-edited`, so to change one, copy it under a new name and use that name in the layout, as `changes-light` and `files-light` do here.

Before anything is written here, the files are scanned with [secrets-shield-core](https://github.com/Emasoft/secrets-shield-core) and any secret is redacted. If the scanner is not available, nothing is saved. This needs `bun` and a clone of that repo in `~/Code/secrets-shield-core` (or `SECRETS_SHIELD_CORE=<path>`). A file you never changed keeps its upstream copy, so a scanner false positive in someone else's code never becomes a patch. The save also stops if your username or home folder appears anywhere, and it skips per-machine folders inside mods (`.git`, `.claude`, caches).

## Pinned versions

Other people's mods change, and a new version may break the changes made here. So this repo stores the exact version that works: as the git tag `pinned-over9k-<commit>` (commit in `upstream.env`), and restoring only ever installs that.

To move to a newer version:

**Over9k's `install.sh` overwrites your changes to its mods, its layout and its key bindings, and deletes the files it doesn't know, including what is inside `.git` in those mod folders. Over9k's own Update button runs the same installer: don't click it.** Do the steps in order.

1. Save what works now: `python3 save-my-herdr-setup.py`, commit, push. Then make a full copy in a new folder, which also keeps the local git history: `B=~/herdr-app-before-update-$(date +%Y%m%d-%H%M%S); cp -Rp ~/.config/herdr-app "$B"; echo "$B"`
2. Install the new Over9k from a git clone of it: `sh install.sh`
3. Put your changes back on top of it, from the folder `~/.config/herdr-app/mods`: `for p in <this-repo>/patches/*.patch; do git apply -p3 --reject "$p"; done` (one patch at a time: given several at once, git stops at the first that conflicts). A change that no longer fits is left in a `.rej` file next to its file: apply it by hand, then delete the `.rej`. Save refuses while a `.rej` is left, but it cannot tell whether you really applied it.
4. Put your layout and key bindings back from the copy made in step 1: `cp -p "$B/layouts/over9k.json" ~/.config/herdr-app/layouts/` and `cp -p "$B/keys.json" ~/.config/herdr-app/`. Copy back any `.git` you want from `$B/mods/`. Check that Herdr works.
5. Run `python3 save-my-herdr-setup.py`. It tags the version you installed as the new pin and regenerates the patches against it.
6. Review `git diff patches config`, commit, and push with the tag: `git push origin main --tags`. Never delete old pin tags.
7. Run `python3 restore-my-herdr-setup.py` once, so later saves keep this pin and the Update button goes away.

To go back to an older pin: check out the older commit of this repo and run `python3 restore-my-herdr-setup.py`.

To move a third-party mod or plugin (`third-party.json`) to a newer commit: put the new full 40-character commit in its source, then install that version of the mod in `~/.config/herdr-app/mods/<name>` and re-apply your change on top of it (the old patch is in `patches/third-party/<name>.patch`). Run `python3 save-my-herdr-setup.py`: it fetches that exact commit once, tags it `pinned-<source>-<commit>`, and regenerates the patch. Commit and push with `--tags`. A Claude Code plugin from that source follows the same pin on the next restore.

Herdr itself and the mods built into it are not stored here: `config/herdr.json` records the app and core versions, and restore downloads those from Herdr.

## What is different from stock Over9k

- **Prompts tab** above the sidebar tree: a searchable SQLite archive of the prompts you typed into Claude Code and Codex, with sorting, favourites and your own saved prompts. The archive is built locally from your history files and is never stored in this repo.
- **Guardian tab**: a macOS monitor of system anomalies (process kills and crashes, Claude Code session starts, restarts and ends, gateways and proxies, MCP servers, persistence, disk images, swap), with an Events list and evidence folders. Agents search it with the `guardian-evidence` skill. Its state lives in `~/.local/state/herdr-guardian/`, never here.
- **Agent cards** with project folder, avatar in a context gauge, model, effort, mission, tokens, cache state and mode; smaller ones for the agents and subagents each one started, and a bordered box for its shells and scheduled prompts. Everything scales with the width of the sidebar, and the agent the terminal shows has a glowing border.
- **OpenRouter credits** in the usage area, shown when `OPENROUTER_API_KEY` is set in your login shell.
- **Terminal | Subagents view tabs** under the agent tabs of the central pane (mod `over9k-viewtabs`): Subagents shows [bc-herdr-subagents](https://github.com/nemesis312/bc-herdr-subagents) for the focused agent, a tree of its subagents with their usage, and follows the agent you select. Its plan-limit bars come from the `bc-plan-limits` Claude Code plugin.
- **Kanban button** in the top bar (macOS, mod `kanban-view`): shows the realtime kanban page of the 3-pillars Claude Code plugin over the whole Herdr window. It starts the page's server when none runs. Exit, Esc, Cmd-W or quitting Herdr ends the view and the server, so nothing runs while the page is closed. Herdr has no web view, so the page shows in macOS's own, in a window over Herdr's; that took about a quarter of the memory of a hidden browser.
- **keeper** mod: records which session runs where, so they can be offered again after a reboot.
- Rendering changes so a long list of agents stays responsive.

## License

MIT for the patches and scripts. Over9k is MIT, by its authors (see `LICENSE.over9k`); bc-herdr-subagents is MIT, by Lesther Ruiz (its LICENSE is installed with the mod). Both are stored here as pinned tags of their own commits.

## Herdr's own mods

`mods/changes-light` and `mods/files-light` are copies of Herdr's `changes` and `files` (Apache License 2.0, see `LICENSE.herdr`), used by the Over9k layout. Their `main.js` was modified here: they do no work while their panel is not on screen, and redraw only when something changed.
