#!/bin/sh
# Installs Over9k for Herdr (the original, at the commit in upstream.env), then
# applies this pack's patches and assets on top. Safe to run again.
#
#   sh install.sh                install or reinstall
# Options:
#   --home <dir>   Herdr's home (default: $HERDR_APP_HOME, else ~/.config/herdr-app)
#   --no-claude    leave Claude Code's settings alone
#   --yes          don't ask
set -eu

here=$(cd "$(dirname "$0")" && pwd)
. "$here/upstream.env"

home_dir=${HERDR_APP_HOME:-$HOME/.config/herdr-app}
yes="" claude=""
while [ $# -gt 0 ]; do
  case "$1" in
    --home) home_dir=${2:?--home needs a folder}; shift ;;
    --no-claude) claude=--no-claude ;;
    --yes|-y) yes=--yes ;;
    *) echo "Usage: sh install.sh [--home <dir>] [--no-claude] [--yes]" >&2; exit 2 ;;
  esac
  shift
done

# ---- prerequisites: Homebrew, git, jq, python3 with FTS5, and Herdr itself ----
has() { command -v "$1" >/dev/null 2>&1; }
ask() { # ask "question" -> 0 for yes
  [ -n "$yes" ] && return 0
  [ -t 0 ] || return 1
  printf '%s [Y/n] ' "$1"; read -r a || a=""
  case "$a" in n|N|no|No) return 1 ;; *) return 0 ;; esac
}
python_ok() {
  python3 -c 'import sqlite3; sqlite3.connect(":memory:").execute("create virtual table t using fts5(x, tokenize=\"trigram\")")' >/dev/null 2>&1
}
missing() {
  m=""
  git --version >/dev/null 2>&1 || m="$m git"
  jq --version >/dev/null 2>&1 || m="$m jq"
  python_ok || m="$m python"
  printf '%s' "$m"
}

need=$(missing)
if [ -n "$need" ]; then
  echo "Missing:$need"
  [ "$(uname -s)" = Darwin ] || { echo "Install them with your package manager, then run this again." >&2; exit 1; }
  for b in /opt/homebrew/bin/brew /usr/local/bin/brew; do
    has brew && break
    if [ -x "$b" ]; then PATH="$(dirname "$b"):$PATH"; export PATH; fi
  done
  if ! has brew; then
    ask "Homebrew is needed to install them. Install Homebrew now?" || { echo "Install$need, then run this again." >&2; exit 1; }
    t=$(mktemp)
    curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh -o "$t"
    /bin/bash "$t"
    rm -f "$t"
    for b in /opt/homebrew/bin/brew /usr/local/bin/brew; do
    if [ -x "$b" ]; then PATH="$(dirname "$b"):$PATH"; export PATH; fi
    done
  fi
  # shellcheck disable=SC2086 # one word per package
  brew install $need
  PATH="$(brew --prefix)/bin:$PATH"; export PATH
  still=$(missing)
  [ -z "$still" ] || { echo "Still missing after brew install:$still" >&2; exit 1; }
fi

app=${HERDR_APP_BUNDLE:-/Applications/Herdr.app}
if ! has herdr-app && [ ! -d "$app" ] && [ ! -x "$HOME/.local/bin/herdr-app" ]; then
  if ask "Herdr is not installed. Install it now from herdr.dev?"; then
    t=$(mktemp)
    curl -fsSL https://releases.herdr.dev/app/install.sh -o "$t"
    sh "$t"
    rm -f "$t"
  else
    echo "Continuing without Herdr: the mods will be ready when you install it (https://herdr.dev)."
  fi
fi

data=${XDG_DATA_HOME:-$HOME/.local/share}
up=$data/emasoft-herdr-setup/upstream
if [ ! -d "$up/.git" ]; then
  echo "Downloading Over9k..."
  mkdir -p "$(dirname "$up")"
  git clone -q "$UPSTREAM_URL" "$up"
fi
git -C "$up" cat-file -e "$UPSTREAM_COMMIT^{commit}" 2>/dev/null || git -C "$up" fetch -q origin
git -C "$up" checkout -q --detach "$UPSTREAM_COMMIT"

# Patch in a scratch folder first: if a patch doesn't apply, nothing installed has been touched.
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
for m in $PATCHED_MODS; do
  git -C "$up" archive "$UPSTREAM_COMMIT" "over9k/mods/$m" | tar -x -C "$work"
done
for m in $PATCHED_MODS; do
  (cd "$work" && GIT_CEILING_DIRECTORIES=$(dirname "$work") git apply "$here/patches/$m.patch") ||
    { echo "patches/$m.patch does not apply to Over9k $UPSTREAM_COMMIT. Nothing was installed." >&2; exit 1; }
done

# Over9k's installer replaces its mods, so keep a copy of what is there now.
if [ -d "$home_dir/mods/over9k" ]; then
  backup=$home_dir/backups/modpack-$(date +%Y%m%d-%H%M%S)
  mkdir -p "$backup"
  cp -R "$home_dir"/mods/over9k* "$backup"/
  [ -f "$home_dir/keys.json" ] && cp "$home_dir/keys.json" "$backup"/
  echo "Your current Over9k mods are saved in $backup"
fi

# shellcheck disable=SC2086 # $yes and $claude are single flags or empty
sh "$up/install.sh" --home "$home_dir" $yes $claude

echo "Applying the modpack patches..."
for m in $PATCHED_MODS; do
  cp -R "$work/over9k/mods/$m/." "$home_dir/mods/$m/"
done

# Over9k's own Update button installs stock Over9k over the patches. It only
# appears when this file exists.
rm -f "$data/over9k/source.json"

mkdir -p "$HOME/agent_avatars" "$home_dir/themes"
for f in "$here"/assets/avatars/*.png; do
  [ -e "$HOME/agent_avatars/$(basename "$f")" ] || cp "$f" "$HOME/agent_avatars/"
done
for f in "$here"/assets/themes/*.json; do
  [ -e "$home_dir/themes/$(basename "$f")" ] || cp "$f" "$home_dir/themes/"
done

echo
echo "Done. Open or restart Herdr, then pick Settings > Layout > Over9k."
