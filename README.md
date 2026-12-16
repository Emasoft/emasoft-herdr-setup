# emasoft-herdr-setup

A set of changes on top of [Over9k for Herdr](https://github.com/herunan/herdr-over9k), with a script that installs both on a new computer.

This repository does not contain Over9k. The installer downloads the original at a pinned commit, installs it with its own installer, then applies the patches in `patches/`.

## Install

On a new Mac, the script installs what is missing: Herdr itself (from herdr.dev), and `git`, `jq` and `python3` through Homebrew (offering to install Homebrew too). It asks first; `--yes` skips the questions. On Linux it tells you what to install.

You end up with all 22 Over9k mods, patched, next to the mods that ship with Herdr.

```sh
git clone https://github.com/Emasoft/emasoft-herdr-setup.git
sh emasoft-herdr-setup/install.sh
```

Then open or restart Herdr and pick **Settings > Layout > Over9k**.

If Over9k mods are already installed, they are copied to `<herdr-home>/backups/modpack-<date>/` first.

## What it changes

**Sidebar (`over9k`)**

- Two tabs at the top: **Sessions** (the tree) and **Prompts**.
- **Prompts** is a searchable archive of every prompt you typed into Claude Code or Codex, read from their local history files into SQLite (FTS5). Keywords match independently, `"quoted text"` matches as a phrase. Sort by time or title, star favourites, filter to favourites, add your own prompts with `+`. Shell commands (`!...`) are not archived.
- Agent rows show the project folder name in bold, an avatar, model, effort, token counts, cache state, context use and permissions.
- Rendering changes so a long list of agents stays responsive.

**Usage (`over9k-usage`)**

- A row with the OpenRouter credits left, in dollars, refreshed every 30 seconds. It reads `OPENROUTER_API_KEY` from your login shell (`zsh -lc`) and is hidden when the key is not set.

**Assets**

- Default avatars for Claude, Codex and Gemini agents, copied to `~/agent_avatars/`. A project can set its own with `<project>/.claude/avatar/avatar_thumb.png`.
- The `atom-one-dark` terminal theme.

Existing avatar and theme files with the same names are never overwritten.

## Your data

No data is in this repository. The prompt archive is built on your computer from your own history files and stays in `~/.config/herdr-app/data/over9k-prompts-archive/`.

## Updating

Over9k's built-in Update button would install stock Over9k over the patches, so the installer turns it off. To reinstall or pick up changes to this pack:

```sh
git -C emasoft-herdr-setup pull
sh emasoft-herdr-setup/install.sh
```

## Backing up new changes

After editing the installed `over9k` or `over9k-usage` mods:

```sh
sh backup.sh      # rewrites patches/ from the installed mods
git diff          # review, then commit and push
```

To move to a newer Over9k, change `UPSTREAM_COMMIT` in `upstream.env` and rebase the patches onto it.

## License

MIT for the patches and scripts. Over9k is MIT, by its authors, and is downloaded from its own repository.
