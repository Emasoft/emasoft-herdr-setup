# emasoft-herdr-setup

This repo saves and restores a Herdr setup: Over9k (someone else's mods) plus our patches and mods.

## Rule: other people's mods are pinned

- The pinned copy of Over9k is the git tag `pinned-over9k-<commit>` of this repo; `upstream.env` records the commit. The scripts unpack it into `vendor/over9k/` (gitignored).
- Restoring installs **only** the pinned copy. Never download or install the latest Over9k, and never make `restore-my-herdr-setup.py` fetch it. A newer version may be incompatible with our patches.
- Never edit `vendor/over9k/` or `patches/` by hand. `save-my-herdr-setup.py` writes both.

## How to update a pinned mod to a newer version

Only when the owner asks for it.

**Over9k's `install.sh` overwrites your changes to its mods and deletes the files it doesn't know, including `.git` in those mod folders.** Do the steps in order.

1. Save what works now: `python3 save-my-herdr-setup.py`, commit, push. Then make a full copy, which also keeps the local git history: `cp -Rp ~/.config/herdr-app ~/herdr-app-before-update`
2. Install the new Over9k from a git clone of it: `sh install.sh`
3. Put your changes back on top of it, from the folder `~/.config/herdr-app/mods`: `git apply -p3 --reject <this-repo>/patches/*.patch`. A change that no longer fits is left in a `.rej` file next to its file: apply it by hand.
4. Check that Herdr works. Copy back any `.git` you want from `~/herdr-app-before-update/mods/`.
5. Run `python3 save-my-herdr-setup.py`. It tags the version you installed as the new pin and regenerates the patches against it. It refuses if step 3 was skipped.
6. Review, commit, and push with the tag: `git push origin main --tags`. Never delete old pin tags.
7. Run `python3 restore-my-herdr-setup.py` once, so later saves keep this pin.

To go back to an older pin: check out the older commit of this repo and run `python3 restore-my-herdr-setup.py`.

## Scripts

- `save-my-herdr-setup.py`: installed Herdr setup into this repo. Redacts secrets with secrets-shield-core first and saves nothing if the scanner is unavailable. Never commits or pushes.
- `restore-my-herdr-setup.py`: this repo onto the installed Herdr. Backs up first, keeps `.git` in installed mod folders.

This repo is public: no personal data, no secrets, no prompt history.
