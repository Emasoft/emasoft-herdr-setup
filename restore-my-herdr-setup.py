#!/usr/bin/env python3
"""Install, restore or update the Herdr setup saved in this repository.

Installs what is missing (Herdr, git, jq, node, a suitable python3), installs the
pinned Over9k stored in vendor/ (never the latest) and the other people's mods pinned in
third-party.json (from their tag in this repo, never from upstream), then applies the saved
patches, our own mods, layouts, keys, themes and avatars on top, and installs the pinned
Claude Code plugins the mods need. Safe to run again.

  python3 restore-my-herdr-setup.py [--home <herdr-home>] [--yes] [--no-claude]

  --home       Herdr's home (default: $HERDR_APP_HOME, else ~/.config/herdr-app)
  --yes        don't ask before installing things
  --no-claude  leave Claude Code alone: no plugins, and Over9k's installer does not
               offer its to-do rule, command and hook (otherwise --yes accepts them)
"""
import argparse
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.request
from pathlib import Path

import third_party as TP

REPO = Path(__file__).resolve().parent
USER_HOME = Path.home()
DATA = Path(os.environ.get("XDG_DATA_HOME", USER_HOME / ".local/share"))
# Files in an installed mod folder that belong to the person, not to the mod. Over9k's
# installer deletes whatever upstream doesn't have, which would take these with it.
KEEP = (".git", ".gitignore")


def ensure_vendor():
    """vendor/over9k is unpacked from the pinned-over9k-<commit> tag of this repo. Never fetched from upstream."""
    dest = REPO / "vendor/over9k"
    env = (REPO / "upstream.env").read_text()
    commit = next(x.split("=", 1)[1].strip() for x in env.splitlines() if x.startswith("UPSTREAM_COMMIT="))
    marker = dest / ".pinned-commit"
    if marker.is_file() and marker.read_text() == commit:
        return
    if dest.exists():  # unpacked from another pin: a pull or a rollback changed upstream.env
        shutil.rmtree(dest)
    tag = "pinned-over9k-" + commit[:12]
    git = ["git", "-C", str(REPO)]
    if subprocess.run([*git, "rev-parse", "-q", "--verify", f"refs/tags/{tag}"], capture_output=True, check=False).returncode:
        subprocess.run([*git, "fetch", "-q", "origin", "tag", tag], check=True)  # ubs:ignore argv list, no shell
    data = subprocess.run([*git, "archive", tag, "install.sh", "LICENSE", "VERSION", "over9k"], check=True, capture_output=True).stdout  # ubs:ignore argv list, no shell
    dest.mkdir(parents=True, exist_ok=True)
    subprocess.run(["tar", "-x", "-C", str(dest)], input=data, check=True)  # ubs:ignore argv list, no shell
    marker.write_text(commit)


def run(*cmd, **kw):
    return subprocess.run([str(c) for c in cmd], check=True, **kw)  # ubs:ignore argv list, no shell


def works(*cmd):
    try:
        return subprocess.run(cmd, capture_output=True, timeout=30, check=False).returncode == 0  # ubs:ignore argv list, no shell
    except (OSError, subprocess.TimeoutExpired):
        return False


def ask(question, yes):
    if yes:
        return True
    if not sys.stdin.isatty():
        return False
    return input(f"{question} [Y/n] ").strip().lower() not in ("n", "no")


def run_remote_script(url, shell):
    with tempfile.NamedTemporaryFile(suffix=".sh") as f:
        with urllib.request.urlopen(url, timeout=60) as r:
            f.write(r.read())
        f.flush()
        run(shell, f.name)


def missing_packages():
    need = [name for name in ("git", "jq", "node") if not works(name, "--version")]
    trigram = "import sqlite3; sqlite3.connect(':memory:').execute(\"create virtual table t using fts5(x, tokenize='trigram')\")"
    if not works("python3", "-c", trigram):
        need.append("python")
    return need


def add_brew_to_path():
    for folder in ("/opt/homebrew/bin", "/usr/local/bin"):
        if (Path(folder) / "brew").exists():
            os.environ["PATH"] = folder + os.pathsep + os.environ["PATH"]
            return


def prerequisites(yes):
    add_brew_to_path()
    need = missing_packages()
    if need:
        wanted = " ".join(need)
        if sys.platform != "darwin":
            sys.exit(f"Missing: {wanted}. Install them with your package manager, then run this again.")
        if not shutil.which("brew"):
            if not ask(f"Missing: {wanted}. Homebrew is needed to install them. Install Homebrew now?", yes):
                sys.exit(f"Install {wanted}, then run this again.")
            run_remote_script("https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh", "/bin/bash")
            add_brew_to_path()
        if not ask(f"Missing: {wanted}. Install with Homebrew now?", yes):
            sys.exit(f"Install {wanted}, then run this again.")
        run("brew", "install", *need)
        still = missing_packages()
        if still:
            sys.exit(f"Still missing after brew install: {' '.join(still)}")
    if not works("cc", "--version"):
        print("Note: no C compiler, which Over9k's chat view uses. On a Mac: xcode-select --install")

    has_herdr = (shutil.which("herdr-app") or Path("/Applications/Herdr.app").exists()
                 or (USER_HOME / ".local/bin/herdr-app").exists())
    if not has_herdr:
        if ask("Herdr is not installed. Install it now from herdr.dev?", yes):
            run_remote_script("https://releases.herdr.dev/app/install.sh", "/bin/sh")
        else:
            print("Continuing without Herdr: the mods will be ready when you install it (https://herdr.dev).")


def build_third_party(work):
    """Other people's mods (third-party.json) at their pinned commit, our patches applied, in `work`.

    Same shape as build_patched: {name: (folder, files the patch removed)}. Fails before anything is installed."""
    wanted = TP.load()
    built = {}
    for name, spec in sorted(wanted.get("mods", {}).items()):
        tag = TP.ensure_pin(spec["source"], wanted["sources"][spec["source"]])
        root = Path(work) / "third-party" / name
        TP.unpack(tag, root, spec["path"])
        stock = root / spec["path"]
        before = [f.relative_to(stock) for f in stock.rglob("*") if f.is_file()]
        patch = TP.PATCHES / f"{name}.patch"
        if patch.is_file():
            env = {**os.environ, "GIT_CEILING_DIRECTORIES": str(root.resolve().parent)}
            if subprocess.run(["git", "apply", str(patch)], cwd=root, env=env, check=False).returncode != 0:  # ubs:ignore argv list, no shell
                sys.exit(f"{patch.name} does not apply to the pinned {spec['source']}. Nothing was installed.")
        built[name] = (stock, [rel for rel in before if not (stock / rel).exists()])
    return built


def build_patched(work):
    """Patched copies of the changed Over9k mods, in `work`. Fails before anything is installed."""
    patched = {}
    for patch in sorted((REPO / "patches").glob("*.patch")):
        name = patch.stem
        where = f"over9k/mods/{name}"
        stock = REPO / "vendor/over9k" / where
        shutil.copytree(stock, Path(work) / where)
        env = {**os.environ, "GIT_CEILING_DIRECTORIES": str(Path(work).resolve().parent)}
        if subprocess.run(["git", "apply", str(patch)], cwd=work, env=env, check=False).returncode != 0:
            sys.exit(f"{patch.name} does not apply to the pinned Over9k. Nothing was installed.")
        removed = [f.relative_to(stock) for f in stock.rglob("*")
                   if f.is_file() and not (Path(work) / where / f.relative_to(stock)).exists()]
        patched[name] = (Path(work) / where, removed)
    return patched


def backup(home):
    if not (home / "mods").is_dir():
        return
    dest = home / "backups" / time.strftime("setup-%Y%m%d-%H%M%S")
    dest.mkdir(parents=True, exist_ok=True)
    pinned = TP.load().get("mods", {})
    for folder in (home / "mods").iterdir():
        ours = folder.name.startswith("over9k") or (REPO / "mods" / folder.name).is_dir() or folder.name in pinned
        if folder.is_dir() and ours:
            shutil.copytree(folder, dest / "mods" / folder.name, symlinks=True, dirs_exist_ok=True)
    for name in ("keys.json", "settings.json"):
        if (home / name).is_file():
            shutil.copy2(home / name, dest / name)
    if (home / "layouts").is_dir():
        shutil.copytree(home / "layouts", dest / "layouts", dirs_exist_ok=True)
    print(f"Your current mods and settings are saved in {dest}")


def install_over9k(up, home, yes, no_claude):
    with tempfile.TemporaryDirectory() as held:
        kept = []
        for folder in (home / "mods").glob("over9k*"):
            for name in KEEP:
                src = folder / name
                if not src.exists():
                    continue
                safe = Path(held) / folder.name / name
                safe.parent.mkdir(parents=True, exist_ok=True)
                if src.is_dir():
                    shutil.copytree(src, safe, symlinks=True)
                else:
                    shutil.copy2(src, safe)
                kept.append((safe, src))
        cmd = ["sh", str(up / "install.sh"), "--home", str(home)]
        cmd += ["--yes"] if yes else []
        cmd += ["--no-claude"] if no_claude else []
        try:
            run(*cmd)
        finally:  # also when the installer fails halfway
            for safe, src in kept:
                if safe.is_dir():
                    shutil.rmtree(src, ignore_errors=True)
                    shutil.copytree(safe, src, symlinks=True)
                else:
                    shutil.copy2(safe, src)


def apply_saved(home, patched):
    for name, (folder, removed) in patched.items():
        shutil.copytree(folder, home / "mods" / name, dirs_exist_ok=True)
        for rel in removed:
            (home / "mods" / name / rel).unlink(missing_ok=True)
    if (REPO / "mods").is_dir():
        shutil.copytree(REPO / "mods", home / "mods", dirs_exist_ok=True)

    saved_keys = REPO / "config/keys.json"
    if saved_keys.is_file():
        target = home / "keys.json"
        keys = json.loads(target.read_text()) if target.is_file() else {}
        for section, bindings in json.loads(saved_keys.read_text()).items():
            keys.setdefault(section, {}).update(bindings)
        target.write_text(json.dumps(keys, indent=2, ensure_ascii=False) + "\n")

    if (REPO / "config/layouts").is_dir():
        shutil.copytree(REPO / "config/layouts", home / "layouts", dirs_exist_ok=True)
    if (REPO / "config/settings.json").is_file():
        shutil.copy2(REPO / "config/settings.json", home / "settings.json")

    for src, dest in ((REPO / "config/themes", home / "themes"),
                      (REPO / "assets/avatars", USER_HOME / "agent_avatars")):
        if not src.is_dir():
            continue
        dest.mkdir(parents=True, exist_ok=True)
        for f in src.iterdir():
            if not (dest / f.name).exists():
                shutil.copy2(f, dest / f.name)

    # Over9k's own Update button would install stock Over9k over the patches.
    # It only appears when this file exists.
    (DATA / "over9k/source.json").unlink(missing_ok=True)


def install_claude_plugins(yes, no_claude):
    """Claude Code plugins the mods need (third-party.json), from their pinned commit.

    The pinned source is unpacked to a folder this script owns and installed as a local
    marketplace, so Claude Code never pulls a newer version from upstream."""
    wanted = TP.load()
    plugins = wanted.get("claude_plugins", [])
    if not plugins:
        return
    if no_claude or not shutil.which("claude"):
        why = "--no-claude was given" if no_claude else "Claude Code (claude) is not installed"
        print(f"Skipping the Claude Code plugins the mods need ({why}). Run this again later without --no-claude"
              " to install them from their pinned commit: " + ", ".join(f"{p['name']}@{p['marketplace']}" for p in plugins))
        return
    listed = subprocess.run(["claude", "plugin", "list"], capture_output=True, text=True, check=False).stdout  # ubs:ignore argv list, no shell
    for p in plugins:
        ident = f"{p['name']}@{p['marketplace']}"
        if ident in listed:
            print(f"Claude Code plugin {ident}: already installed.")
            continue
        tag = TP.ensure_pin(p["source"], wanted["sources"][p["source"]])
        market = DATA / "emasoft-herdr-setup/marketplaces" / tag
        if not (market / ".claude-plugin/marketplace.json").is_file():
            TP.unpack(tag, market)
        if not ask(f"Install the Claude Code plugin {ident} (pinned {tag})?", yes):
            print(f"Skipped {ident}.")
            continue
        run("claude", "plugin", "install", p["name"], "--marketplace", market, "-y")


def check_herdr_version():
    """Herdr installs its latest release and updates itself, so it cannot be pinned: say when it differs."""
    saved = next((line.split(":", 1)[1].strip() for line in (REPO / "DEPENDENCIES.md").read_text().splitlines()
                  if line.startswith("- Herdr:")), "")
    try:
        now = subprocess.run(["herdr-app", "--version"], capture_output=True, text=True, timeout=10,
                             check=False).stdout.strip()  # ubs:ignore argv list, no shell
    except (OSError, subprocess.TimeoutExpired):
        now = ""
    if saved and now and now != saved:
        print(f"Note: the setup was saved with {saved}, this computer has {now}. "
              "Herdr's built-in mods follow its version; if a custom mod misbehaves, this is the first thing to check.")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--home", type=Path, default=Path(os.environ.get("HERDR_APP_HOME", USER_HOME / ".config/herdr-app")))
    ap.add_argument("--yes", "-y", action="store_true")
    ap.add_argument("--no-claude", action="store_true")
    args = ap.parse_args()

    prerequisites(args.yes)
    ensure_vendor()
    up = REPO / "vendor/over9k"
    # Over9k's installer says yes to its Claude Code setup when there is no terminal.
    args.no_claude = args.no_claude or (not args.yes and not sys.stdin.isatty())
    with tempfile.TemporaryDirectory() as work:
        patched = build_patched(work)
        patched.update(build_third_party(work))  # also before anything is installed
        backup(args.home)
        (args.home / "mods").mkdir(parents=True, exist_ok=True)
        install_over9k(up, args.home, args.yes, args.no_claude)
        print("Applying your patches, mods and settings...")
        apply_saved(args.home, patched)
    install_claude_plugins(args.yes, args.no_claude)
    check_herdr_version()
    print("\nDone. Open or restart Herdr, then pick Settings > Layout > Over9k.")


if __name__ == "__main__":
    main()
