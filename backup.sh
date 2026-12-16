#!/bin/sh
# Rewrites patches/ from the mods installed on this computer: whatever differs from
# Over9k at the commit in upstream.env. Then review with git diff, commit and push.
#
#   sh backup.sh [herdr-home]    (default: $HERDR_APP_HOME, else ~/.config/herdr-app)
set -eu

here=$(cd "$(dirname "$0")" && pwd)
. "$here/upstream.env"
home_dir=${1:-${HERDR_APP_HOME:-$HOME/.config/herdr-app}}

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
git clone -q "$UPSTREAM_URL" "$work/up"
git -C "$work/up" checkout -q --detach "$UPSTREAM_COMMIT"

mkdir -p "$here/patches"
for m in $PATCHED_MODS; do
  src=$home_dir/mods/$m dst=$work/up/over9k/mods/$m
  [ -d "$src" ] || { echo "Not installed: $src" >&2; exit 1; }
  # Herdr's generated typings, caches and local git files are not part of a mod.
  (cd "$src" && find . -type f ! -path './.git/*' ! -path './__pycache__/*' ! -path './.ruff_cache/*' \
    ! -name .gitignore ! -name .DS_Store ! -name '*.pyc' ! -name '*.error' \
    ! -name gpui-kit.d.ts ! -name herdr.d.ts ! -name jsconfig.json) | while read -r f; do
    mkdir -p "$dst/$(dirname "$f")"
    cp "$src/$f" "$dst/$f"
  done
  git -C "$work/up" add -- "over9k/mods/$m"
  git -C "$work/up" diff --cached --binary -- "over9k/mods/$m" > "$here/patches/$m.patch"
  echo "patches/$m.patch: $(git -C "$work/up" diff --cached --name-only -- "over9k/mods/$m" | tr '\n' ' ')"
done
