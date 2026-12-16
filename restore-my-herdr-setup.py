#!/usr/bin/env python3
"""Install, restore or update the Herdr setup saved in this repository.

Installs what is missing (Herdr, git, jq, node, a suitable python3), installs the
original Over9k at the pinned commit, then applies the saved patches, mods, keys,
themes and avatars on top. Safe to run again.

  python3 restore-my-herdr-setup.py [--home <herdr-home>] [--yes] [--no-claude]

  --home       Herdr's home (default: $HERDR_APP_HOME, else ~/.config/herdr-app)
  --yes        don't ask before installing things
  --no-claude  leave Claude Code's settings alone (otherwise Over9k's installer
               offers its to-do rule, command and hook, and --yes accepts them)
"""
import argparse
import io
import json
import os
import shutil
import subprocess
import sys
import tarfile
import tempfile
import time
import urllib.request
from pathlib import Path

REPO = Path(__file__).resolve().parent
USER_HOME = Path.home()
DATA = Path(os.environ.get("XDG_DATA_HOME", USER_HOME / ".local/share"))
# Files in an installed mod folder that belong to the person, not to the mod. Over9k's
# installer deletes whatever upstream doesn't have, which would take these with it.
KEEP = (".git", ".gitignore")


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


def upstream_checkout():
    conf = dict(line.split("=", 1) for line in (REPO / "upstream.env").read_text().splitlines()
                if "=" in line and not line.startswith("#"))
    url, commit = conf["UPSTREAM_URL"].strip(), conf["UPSTREAM_COMMIT"].strip()
    up = DATA / "emasoft-herdr-setup/upstream"
    if not (up / ".git").is_dir():
        print("Downloading Over9k...")
        up.parent.mkdir(parents=True, exist_ok=True)
        run("git", "clone", "-q", url, up)
    if not works("git", "-C", str(up), "cat-file", "-e", commit + "^{commit}"):
        run("git", "-C", up, "fetch", "-q", "origin")
    run("git", "-C", up, "checkout", "-q", "--detach", commit)
    return up, commit


def build_patched(up, commit, work):
    """Patched copies of the changed Over9k mods, in `work`. Fails before anything is installed."""
    patched = {}
    for patch in sorted((REPO / "patches").glob("*.patch")):
        name = patch.stem
        where = f"over9k/mods/{name}"
        tar = run("git", "-C", up, "archive", commit, where, capture_output=True).stdout
        stock = []
        root = Path(work).resolve()
        with tarfile.open(fileobj=io.BytesIO(tar)) as t:
            # Regular files only, each checked to stay inside the scratch folder.
            for member in t.getmembers():
                if not member.isfile():
                    continue
                dest = (root / member.name).resolve()
                if root not in dest.parents:
                    sys.exit(f"Unexpected path in the Over9k archive: {member.name}")
                dest.parent.mkdir(parents=True, exist_ok=True)
                dest.write_bytes(t.extractfile(member).read())
                dest.chmod(member.mode & 0o755)
                stock.append(member.name)
        env = {**os.environ, "GIT_CEILING_DIRECTORIES": str(Path(work).resolve().parent)}
        if subprocess.run(["git", "apply", str(patch)], cwd=work, env=env, check=False).returncode != 0:
            sys.exit(f"{patch.name} does not apply to Over9k {commit}. Nothing was installed.")
        removed = [p for p in stock if not (Path(work) / p).exists()]
        patched[name] = (Path(work) / where, [Path(p).relative_to(where) for p in removed])
    return patched


def backup(home):
    if not (home / "mods").is_dir():
        return
    dest = home / "backups" / time.strftime("setup-%Y%m%d-%H%M%S")
    ours = [p for p in (home / "mods").iterdir()
            if p.is_dir() and (p.name.startswith("over9k") or (REPO / "mods" / p.name).is_dir())]
    if not ours and not (home / "keys.json").exists():
        return
    for folder in ours:
        shutil.copytree(folder, dest / "mods" / folder.name, symlinks=True)
    if (home / "keys.json").exists():
        dest.mkdir(parents=True, exist_ok=True)
        shutil.copy2(home / "keys.json", dest / "keys.json")
    print(f"Your current mods and keys are saved in {dest}")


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


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--home", type=Path, default=Path(os.environ.get("HERDR_APP_HOME", USER_HOME / ".config/herdr-app")))
    ap.add_argument("--yes", "-y", action="store_true")
    ap.add_argument("--no-claude", action="store_true")
    args = ap.parse_args()

    prerequisites(args.yes)
    up, commit = upstream_checkout()
    with tempfile.TemporaryDirectory() as work:
        patched = build_patched(up, commit, work)
        backup(args.home)
        (args.home / "mods").mkdir(parents=True, exist_ok=True)
        install_over9k(up, args.home, args.yes, args.no_claude)
        print("Applying your patches, mods and settings...")
        apply_saved(args.home, patched)
    print("\nDone. Open or restart Herdr, then pick Settings > Layout > Over9k.")


if __name__ == "__main__":
    main()
