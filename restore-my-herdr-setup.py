#!/usr/bin/env python3
"""Install, restore or update the Herdr setup saved in this repository.

Installs what is missing (Herdr at the saved version, git, jq, node, a suitable python3), installs the
pinned Over9k stored in vendor/ (never the latest) and the other people's mods pinned in
third-party.json (from their tag in this repo, never from upstream), then applies the saved
patches, our own mods, layouts, keys, themes and avatars on top, and installs the Claude Code
skills and pinned plugins the mods need. Safe to run again.

  python3 restore-my-herdr-setup.py [--home <herdr-home>] [--yes] [--no-claude]

  --home       Herdr's home (default: $HERDR_APP_HOME, else ~/.config/herdr-app)
  --yes        don't ask before installing things
  --no-claude  leave Claude Code alone: no skills or plugins, and Over9k's installer does not
               offer its to-do rule, command and hook (otherwise --yes accepts them)
"""
import argparse
import filecmp
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

import third_party as TP

REPO = Path(__file__).resolve().parent
USER_HOME = Path.home()
DATA = Path(os.environ.get("XDG_DATA_HOME", USER_HOME / ".local/share"))
# Files in an installed mod folder that belong to the person, not to the mod: their git history, and
# the task cards, recoverable deletions and logs their agents keep there. Over9k's installer deletes
# whatever upstream doesn't have, which would take these with it.
KEEP = (".git", ".gitignore", ".claude", ".trashcan", ".janitor")
HERDR_RELEASES = "https://releases.herdr.dev"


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


def run_remote_script(url, shell, **env):
    with tempfile.NamedTemporaryFile(suffix=".sh") as f:
        f.write(TP.download(url))
        f.flush()
        run(shell, f.name, env={**os.environ, **env})


def install_herdr():
    """Herdr's own installers, held to the versions in config/herdr.json (the latest when there is no pin).

    The core goes first: its installer takes HC_VERSION, and the app's installer leaves an existing core
    alone. The app's installer only reads a "latest" manifest, so it gets a local one naming the saved
    version with the checksums recorded when it was saved; the download still comes from Herdr."""
    saved = REPO / "config/herdr.json"
    if not saved.is_file():
        run_remote_script(f"{HERDR_RELEASES}/app/install.sh", "/bin/sh")
        return
    pin = json.loads(saved.read_text())
    if not shutil.which("herdr-core") and not (USER_HOME / ".local/bin/herdr-core").exists():
        run_remote_script(f"{HERDR_RELEASES}/core/install.sh", "/bin/sh", HC_VERSION=pin["core"])
    with tempfile.TemporaryDirectory() as mirror:
        manifest = Path(mirror) / "app/latest.json"
        manifest.parent.mkdir()
        manifest.write_text(json.dumps(pin["app"]))
        run_remote_script(f"{HERDR_RELEASES}/app/install.sh", "/bin/sh", HERDR_RELEASES_URL=Path(mirror).as_uri())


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
                 or (USER_HOME / "Applications/Herdr.app").exists()
                 or (USER_HOME / ".local/bin/herdr-app").exists())
    if not has_herdr:
        if ask("Herdr is not installed. Install it now from herdr.dev?", yes):
            install_herdr()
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


def chat_pictures(mods):
    """The chat view keeps the pictures of recent chats in this mod's folder, next to the files of the mod."""
    folder = mods / "over9k-chat-media"
    return [f for f in folder.iterdir() if f.is_file() and f.suffix not in (".js", ".json", ".ts")
            and f.name not in KEEP] if folder.is_dir() else []


def copy_changed(src, dst):
    """copy2, but a file that is the same already is not written: Herdr rescans all mods and reloads one for each write."""
    if not (os.path.isfile(dst) and filecmp.cmp(src, dst, shallow=False)):
        shutil.copy2(src, dst)
    return dst


def mod_content(folder):
    """The files of a mod without those the installer leaves alone, caches, and what belongs to the person (KEEP)."""
    aside = {*KEEP, "__pycache__", ".ruff_cache", ".DS_Store", "gpui-kit.d.ts", "herdr.d.ts", "jsconfig.json"}
    return {rel for f in folder.rglob("*") if f.is_file() and f.suffix != ".error"
            and not aside.intersection((rel := f.relative_to(folder)).parts)}


def set_aside_unchanged(ours, installed, aside):
    """Move the mods that are installed already, file for file, out of `ours`, so that the installer leaves them alone.
    One always stays: the installer cannot work with an empty folder."""
    aside.mkdir()
    sizes = {folder.name: mod_content(folder) for folder in ours.iterdir() if folder.is_dir()}
    same = [name for name, files in sizes.items() if (installed / name).is_dir() and files == mod_content(installed / name)
            and all(filecmp.cmp(ours / name / rel, installed / name / rel, shallow=False) for rel in files)]
    if len(same) == len(sizes):
        same.remove(min(same, key=lambda name: len(sizes[name])))
    for name in same:
        (ours / name).rename(aside / name)


def install_over9k(up, home, yes, no_claude):
    with tempfile.TemporaryDirectory() as held:
        kept = []
        for folder in (home / "mods").glob("over9k*"):
            if not (up / "over9k/mods" / folder.name).is_dir():
                continue  # the installer does not touch it
            pictures = [f.name for f in chat_pictures(home / "mods") if f.parent == folder]
            for name in (*KEEP, *pictures):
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


def lay_over(mods, patched):
    """Put the patched mods over the copies in `mods`, and take out the files the patches removed."""
    for name, (folder, removed) in patched.items():
        shutil.copytree(folder, mods / name, dirs_exist_ok=True, copy_function=copy_changed)
        for rel in removed:
            (mods / name / rel).unlink(missing_ok=True)


def apply_saved(home, patched):
    lay_over(home / "mods", patched)
    if (REPO / "mods").is_dir():
        shutil.copytree(REPO / "mods", home / "mods", dirs_exist_ok=True, copy_function=copy_changed)

    saved_keys = REPO / "config/keys.json"
    if saved_keys.is_file():
        target = home / "keys.json"
        keys = json.loads(target.read_text()) if target.is_file() else {}
        for section, bindings in json.loads(saved_keys.read_text()).items():
            keys.setdefault(section, {}).update(bindings)
        target.write_text(json.dumps(keys, indent=2, ensure_ascii=False) + "\n")

    if (REPO / "config/layouts").is_dir():
        shutil.copytree(REPO / "config/layouts", home / "layouts", dirs_exist_ok=True, copy_function=copy_changed)
    if (REPO / "config/settings.json").is_file():
        copy_changed(REPO / "config/settings.json", home / "settings.json")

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


def skill_files(folder):
    """{relative path: bytes} of a skill, without the Finder's own files."""
    return {f.relative_to(folder): f.read_bytes() for f in folder.rglob("*") if f.is_file() and f.name != ".DS_Store"}


def install_claude_skills(home, skip):
    """Claude Code skills the mods tell agents to use, in the user's skills folder. They replace the copy
    already there, which is first saved in Herdr's backups."""
    saved = REPO / "claude-skills"
    if not saved.is_dir():
        return
    target = Path(os.environ.get("CLAUDE_CONFIG_DIR", USER_HOME / ".claude")) / "skills"
    for skill in sorted(p for p in saved.iterdir() if p.is_dir()):
        if skip:
            print(f"Skipping the Claude Code skill {skill.name} ({skip}).")
            continue
        dest = target / skill.name
        if skill_files(dest) == skill_files(skill):
            continue
        if dest.is_dir():
            kept = home / "backups" / time.strftime(f"skill-{skill.name}-%Y%m%d-%H%M%S")
            shutil.copytree(dest, kept)
            print(f"Your current {skill.name} skill is saved in {kept}")
            # Replaced whole: a file that only the old version had would still be read by agents.
            if dest.is_symlink():
                dest.unlink()
            else:
                shutil.rmtree(dest)
        shutil.copytree(skill, dest)
        print(f"Claude Code skill {skill.name}: installed.")


def install_claude_plugins(yes, skip):
    """Claude Code plugins the mods need (third-party.json), from their pinned commit.

    The pinned source is unpacked to a folder this script owns and installed as a local
    marketplace, so Claude Code never pulls a newer version from upstream."""
    wanted = TP.load()
    plugins = wanted.get("claude_plugins", [])
    if not plugins:
        return
    names = ", ".join(f"{p['name']}@{p['marketplace']}" for p in plugins)
    skip = skip or ("" if shutil.which("claude") else "Claude Code (claude) is not installed")
    if skip:
        print(f"Skipping the Claude Code plugins the mods need: {names} ({skip}). Run this again to install them.")
        return
    try:
        listed = subprocess.run(["claude", "plugin", "list"], capture_output=True, text=True, timeout=120, check=False).stdout  # ubs:ignore argv list, no shell
    except subprocess.TimeoutExpired:
        print(f"Skipping the Claude Code plugins the mods need: {names} (`claude plugin list` did not answer). Run this again.")
        return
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
        # The mods work without it, so a failure (say, a marketplace of that name from elsewhere) must not stop the restore.
        cmd = ["claude", "plugin", "install", p["name"], "--marketplace", str(market), "-y"]
        if subprocess.run(cmd, check=False).returncode:  # ubs:ignore argv list, no shell
            print(f"{ident} was not installed (see above). Everything else is in place; run this again to retry.")


def check_herdr_version():
    """Herdr updates itself, and one already installed is left alone: say when it differs from the saved one."""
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
    skip = "--no-claude was given" if args.no_claude else ""
    if not skip and not args.yes and not sys.stdin.isatty():
        skip = "there is no terminal to ask in; use --yes"
    with tempfile.TemporaryDirectory() as work:
        patched = build_patched(work)
        patched.update(build_third_party(work))  # also before anything is installed
        backup(args.home)
        (args.home / "mods").mkdir(parents=True, exist_ok=True)
        # The installer deletes what its own copy does not have, so it gets one with our patches in it. With the stock
        # copy, files of ours (the whole Guardian) were gone for seconds under the running programs that use them.
        tree = Path(work) / "vendor"
        shutil.copytree(up, tree)
        lay_over(tree / "over9k/mods", {name: mod for name, mod in patched.items() if (tree / "over9k/mods" / name).is_dir()})
        for picture in chat_pictures(args.home / "mods"):
            shutil.copy2(picture, tree / "over9k/mods/over9k-chat-media" / picture.name)
        for layout in (REPO / "config/layouts").glob("over9k.*"):  # else the stock layout shows until ours is copied
            shutil.copy2(layout, tree / "over9k/layouts" / layout.name)
        set_aside_unchanged(tree / "over9k/mods", args.home / "mods", Path(work) / "unchanged")
        install_over9k(tree, args.home, args.yes, bool(skip))
        print("Applying your patches, mods and settings...")
        apply_saved(args.home, patched)
    install_claude_skills(args.home, skip)
    install_claude_plugins(args.yes, skip)
    check_herdr_version()
    print("\nDone. Open or restart Herdr, then pick Settings > Layout > Over9k.")


if __name__ == "__main__":
    main()
