# emasoft-herdr-setup

This repo saves and restores a Herdr setup: Over9k (someone else's mods) plus our patches and mods.

## Rule: other people's mods are pinned

- The pinned copy of Over9k is the git tag `pinned-over9k-<commit>` of this repo; `upstream.env` records the commit. The scripts unpack it into `vendor/over9k/` (gitignored).
- Restoring installs **only** the pinned copy. Never download or install the latest Over9k, and never make `restore-my-herdr-setup.py` fetch it. A newer version may be incompatible with our patches.
- Never edit `vendor/over9k/` or `patches/` by hand. `save-my-herdr-setup.py` writes both.

## How to update a pinned mod to a newer version

Only when the owner asks for it:

1. The owner installs the new version on their Mac, from a git clone of the mod (`sh install.sh`). Over9k's installer records that clone and commit in `~/.local/share/over9k/source.json`.
2. Fix any incompatibilities in the installed mods, in `~/.config/herdr-app/mods/`, and check that Herdr works.
3. Run `python3 save-my-herdr-setup.py`. It sees `source.json`, tags that commit, updates `upstream.env`, and regenerates `patches/` against it.
4. Review `git status` and `git diff`, commit, and push with the tag (`git push origin main --tags`). Never delete old pin tags.
5. Run `python3 restore-my-herdr-setup.py` once on that Mac. It removes `source.json` (which also hides Over9k's Update button), so later saves keep this pin.

## Scripts

- `save-my-herdr-setup.py`: installed Herdr setup into this repo. Redacts secrets with secrets-shield-core first and saves nothing if the scanner is unavailable. Never commits or pushes.
- `restore-my-herdr-setup.py`: this repo onto the installed Herdr. Backs up first, keeps `.git` in installed mod folders.

This repo is public: no personal data, no secrets, no prompt history.
