# emasoft-herdr-setup

This repo saves and restores a Herdr setup: Over9k (someone else's mods) plus our patches and mods.

## Rule: other people's mods are pinned

- The pinned copy of Over9k is the git tag `pinned-over9k-<commit>` of this repo; `upstream.env` records the commit. The scripts unpack it into `vendor/over9k/` (gitignored).
- Every other third-party mod or Claude Code plugin is declared in `third-party.json` (source URL + full commit). Its pinned copy is the tag `pinned-<source>-<commit12>` of this repo, made by the save script; our changes to it are `patches/third-party/<mod>.patch`. Shared code: `third_party.py`.
- Restoring installs **only** the pinned copies. Never download or install the latest Over9k or third-party source, and never make `restore-my-herdr-setup.py` fetch from upstream: it only reads tags from this repo or its origin. Only `save-my-herdr-setup.py` may fetch upstream, and only the exact commit in `third-party.json`.
- Never edit `vendor/over9k/` or `patches/` by hand. `save-my-herdr-setup.py` writes both.
- Herdr is pinned by version and checksum, herdr-core by version only, in `config/herdr.json`, written by the save script; restore passes them to Herdr's own installers (the core's checks its download against the release server's checksum). Restore never changes a Herdr that is already installed, and the app may update itself later.
- Claude Code skills the mods use are listed in `CLAUDE_SKILLS` in `save-my-herdr-setup.py` and stored in `claude-skills/`.

## How to update a pinned mod to a newer version

Only when the owner asks for it.

**Over9k's `install.sh` overwrites your changes to its mods, its layout and its key bindings, and deletes the files it doesn't know, including what is inside `.git` in those mod folders. Over9k's own Update button runs the same installer: don't click it.** Do the steps in order.

1. Save what works now: `python3 save-my-herdr-setup.py`, commit, push. Then make a full copy in a new folder, which also keeps the local git history: `B=~/herdr-app-before-update-$(date +%Y%m%d-%H%M%S); cp -Rp ~/.config/herdr-app "$B"; echo "$B"`
2. Install the new Over9k from a git clone of it: `sh install.sh`
3. Put your changes back on top of it, from the folder `~/.config/herdr-app/mods`: `for p in <this-repo>/patches/*.patch; do git apply -p3 --reject "$p"; done` (one patch at a time: given several at once, git stops at the first that conflicts). A change that no longer fits is left in a `.rej` file next to its file: apply it by hand, then delete the `.rej`. Save refuses while a `.rej` is left, but it cannot tell whether you really applied it.
4. Put your layout and key bindings back from the copy made in step 1: `cp -p "$B/layouts/over9k.json" ~/.config/herdr-app/layouts/` and `cp -p "$B/keys.json" ~/.config/herdr-app/`. Copy back any `.git` you want from `$B/mods/`. Check that Herdr works.
5. Run `python3 save-my-herdr-setup.py`. It tags the version you installed as the new pin and regenerates the patches against it.
6. Review `git diff patches config`, commit, and push with the tag: `git push origin main --tags`. Never delete old pin tags.
7. Run `python3 restore-my-herdr-setup.py` once, so later saves keep this pin and the Update button goes away.

To go back to an older pin: check out the older commit of this repo and run `python3 restore-my-herdr-setup.py`.

## Scripts

- `save-my-herdr-setup.py`: installed Herdr setup into this repo. Redacts secrets with secrets-shield-core first and saves nothing if the scanner is unavailable. Never commits or pushes.
- `restore-my-herdr-setup.py`: this repo onto the installed Herdr. Backs up first, keeps `.git` in installed mod folders.

This repo is public: no personal data, no secrets, no prompt history.
