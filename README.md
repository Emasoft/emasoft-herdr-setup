# emasoft-herdr-setup

My [Herdr](https://herdr.dev) setup: [Over9k](https://github.com/herunan/herdr-over9k) plus my changes to it, with a script to save it and a script to restore it.

## Restore or update Herdr from this repo

```sh
git clone https://github.com/Emasoft/emasoft-herdr-setup.git
python3 emasoft-herdr-setup/restore-my-herdr-setup.py
```

On a new Mac, if macOS asks to install the command line developer tools for `python3`, accept and run it again. The script then:

1. installs what is missing, asking first: Homebrew, `git`, `jq`, `node`, a `python3` with FTS5, and Herdr itself
2. saves a copy of your current mods and keys in `<herdr-home>/backups/`
3. installs the **pinned** copy of Over9k stored in this repo (tag `pinned-over9k-<commit>`) with its own installer (never the latest version)
4. applies the patches in `patches/`, the mods in `mods/`, layouts, `settings.json` and key bindings (themes and avatars are added only where no file with that name exists)
5. turns off Over9k's Update button, which would install stock Over9k over the patches

It is safe to run again, and it keeps `.git` and `.gitignore` in your mod folders. Over9k's installer also offers to set up Claude Code (a to-do rule, command and hook); `--yes` accepts that, `--no-claude` skips it.

To update later: `git -C emasoft-herdr-setup pull`, then run the restore script again.

## Save the current Herdr setup into this repo

```sh
python3 save-my-herdr-setup.py
git status        # review, then commit and push
```

It stores changed Over9k mods as patches, stores whole any mod that comes from neither Over9k nor Herdr, copies key bindings and themes, and rewrites `DEPENDENCIES.md` with the installed mods and tool versions.

Before anything is written here, the files are scanned with [secrets-shield-core](https://github.com/Emasoft/secrets-shield-core) and any secret is redacted. If the scanner is not available, nothing is saved. This needs `bun` and a clone of that repo in `~/Code/secrets-shield-core` (or `SECRETS_SHIELD_CORE=<path>`).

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

Herdr itself and the mods built into it come with the Herdr app and are not stored here. `DEPENDENCIES.md` records the Herdr version this was saved with.

## What is different from stock Over9k

- **Prompts tab** above the sidebar tree: a searchable SQLite archive of the prompts you typed into Claude Code and Codex, with sorting, favourites and your own saved prompts. The archive is built locally from your history files and is never stored in this repo.
- **Agent rows** with project folder, avatar, model, effort, tokens, cache state, context use and permissions.
- **OpenRouter credits** in the usage area, shown when `OPENROUTER_API_KEY` is set in your login shell.
- Rendering changes so a long list of agents stays responsive.

## License

MIT for the patches and scripts. Over9k is MIT, by its authors (see `LICENSE.over9k`), and is downloaded from its own repository.
