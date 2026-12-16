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

1. Install the new Over9k from a git clone of it, with its own `install.sh`.
2. Fix any incompatibilities and check that Herdr works.
3. Run `python3 save-my-herdr-setup.py`. It tags the version you installed as the new pin and regenerates the patches against it.
4. Review, commit, and push with the tag: `git push origin main --tags`.
5. Run `python3 restore-my-herdr-setup.py` once, so later saves keep this pin.

Herdr itself and the mods built into it come with the Herdr app and are not stored here. `DEPENDENCIES.md` records the Herdr version this was saved with.

## What is different from stock Over9k

- **Prompts tab** above the sidebar tree: a searchable SQLite archive of the prompts you typed into Claude Code and Codex, with sorting, favourites and your own saved prompts. The archive is built locally from your history files and is never stored in this repo.
- **Agent rows** with project folder, avatar, model, effort, tokens, cache state, context use and permissions.
- **OpenRouter credits** in the usage area, shown when `OPENROUTER_API_KEY` is set in your login shell.
- Rendering changes so a long list of agents stays responsive.

## License

MIT for the patches and scripts. Over9k is MIT, by its authors (see `LICENSE.over9k`), and is downloaded from its own repository.
