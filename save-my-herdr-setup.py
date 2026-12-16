#!/usr/bin/env python3
"""Save this computer's Herdr setup into this repository.

Copies what differs from a stock install, scans it for secrets and redacts them,
then rewrites patches/, mods/, config/, assets/ and DEPENDENCIES.md. It never
commits or pushes: review with `git diff`, then do that yourself.

  python3 save-my-herdr-setup.py [--home <herdr-home>]
"""
import argparse
import getpass
import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

REPO = Path(__file__).resolve().parent
USER_HOME = Path.home()
SCANNER = Path(os.environ.get("SECRETS_SHIELD_CORE", USER_HOME / "Code/secrets-shield-core"))

# Not part of a mod: Herdr's generated typings, caches, local git files.
SKIP_DIRS = {".git", "__pycache__", ".ruff_cache", ".janitor", "node_modules"}
SKIP_FILES = {".gitignore", ".DS_Store", "gpui-kit.d.ts", "herdr.d.ts", "jsconfig.json"}
SKIP_SUFFIXES = (".pyc", ".error", ".log")


def upstream():
    conf = {}
    for line in (REPO / "upstream.env").read_text().splitlines():
        if "=" in line and not line.startswith("#"):
            key, value = line.split("=", 1)
            conf[key] = value.strip().strip('"')
    return conf["UPSTREAM_URL"], conf["UPSTREAM_COMMIT"]


def run(*cmd, **kw):
    return subprocess.run([str(c) for c in cmd], check=True, **kw)


def mod_files(folder):
    for root, dirs, files in os.walk(folder):
        dirs[:] = sorted(d for d in dirs if d not in SKIP_DIRS)
        for name in sorted(files):
            path = Path(root) / name
            if name in SKIP_FILES or name.endswith(SKIP_SUFFIXES) or path.is_symlink():
                continue
            yield path.relative_to(folder)


def copy_mod(src, dst):
    for rel in mod_files(src):
        (dst / rel).parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(src / rel, dst / rel)


def builtin_is_modified(folder, installed_at):
    return any((folder / rel).stat().st_mtime > installed_at for rel in mod_files(folder))


def redact(folder):
    """Replace every secret the shield finds in `folder`. Stops the save if it can't."""
    scan = SCANNER / "scan/scan.ts"
    if not scan.is_file() or not shutil.which("bun"):
        sys.exit(
            "Nothing saved: the secret scanner is not available.\n"
            "  brew install oven-sh/bun/bun\n"
            "  git clone https://github.com/Emasoft/secrets-shield-core.git ~/Code/secrets-shield-core\n"
            "(or point SECRETS_SHIELD_CORE at your clone)"
        )
    run("git", "init", "-q", folder)
    version = json.loads((SCANNER / "package.json").read_text())["version"]
    with tempfile.TemporaryDirectory() as out:
        report = Path(out) / "findings.jsonl"
        code = subprocess.run(
            ["bun", str(scan), str(folder), "--all", "--redact", "--min-age-minutes", "0", "--out", str(report)],
            env={**os.environ, "SHIELD_SCAN_VERSION": version},
            stdout=subprocess.DEVNULL,
            check=False,
        ).returncode
        findings = []
        if report.is_file():
            for line in report.read_text().splitlines():
                record = json.loads(line)
                if record.get("type") == "finding":
                    findings.append(record)
    if code != 0:
        sys.exit(f"Nothing saved: the secret scan did not finish clean (exit {code}).")
    for f in findings:
        print(f"  REDACTED {f.get('kind')} in {f.get('path')}:{f.get('line')}")
    print(f"Secret scan: {len(findings)} finding(s), all redacted." if findings else "Secret scan: clean.")
    shutil.rmtree(folder / ".git")

    needles = {str(USER_HOME), getpass.getuser()}
    leaks = []
    for path in sorted(folder.rglob("*")):
        if path.is_file() and path.suffix != ".png":
            text = path.read_text(errors="replace")
            if any(n in text for n in needles):
                leaks.append(str(path.relative_to(folder)))
    if leaks:
        sys.exit("Nothing saved: your username or home path appears in:\n  " + "\n  ".join(leaks))


def version_of(*cmd):
    try:
        out = subprocess.run(cmd, capture_output=True, text=True, timeout=10, check=False)
        return (out.stdout or out.stderr).strip().splitlines()[0]
    except (OSError, IndexError, subprocess.TimeoutExpired):
        return "not found"


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--home", type=Path, default=Path(os.environ.get("HERDR_APP_HOME", USER_HOME / ".config/herdr-app")))
    home = ap.parse_args().home
    mods = home / "mods"
    if not mods.is_dir():
        sys.exit(f"No Herdr mods folder at {mods}")

    url, commit = upstream()
    installed = home / "installed.json"
    builtin = set(json.loads(installed.read_text())) if installed.is_file() else set()

    with tempfile.TemporaryDirectory() as tmp:
        tmp = Path(tmp)
        up = tmp / "up"
        run("git", "clone", "-q", url, up)
        run("git", "-C", up, "checkout", "-q", "--detach", commit)
        up_mods = up / "over9k/mods"

        # 1. Everything that might be published goes into one folder, and is scanned there.
        snap = tmp / "snap"
        origin = {}
        for folder in sorted(p for p in mods.iterdir() if p.is_dir()):
            name = folder.name
            if (up_mods / name).is_dir():
                origin[name] = "Over9k"
            elif name in builtin:
                if not builtin_is_modified(folder, installed.stat().st_mtime):
                    origin[name] = "Herdr built-in"
                    continue
                origin[name] = "Herdr built-in, modified (in mods/)"
            else:
                origin[name] = "custom (in mods/)"
            copy_mod(folder, snap / "mods" / name)
        (snap / "config/themes").mkdir(parents=True)
        if (home / "keys.json").is_file():
            shutil.copy2(home / "keys.json", snap / "config/keys.json")
        for theme in sorted((home / "themes").glob("*.json")):
            shutil.copy2(theme, snap / "config/themes" / theme.name)
        (snap / "assets/avatars").mkdir(parents=True)
        for avatar in sorted((USER_HOME / "agent_avatars").glob("robots_*_thumb.png")):
            if avatar.name in {"robots_38_thumb.png", "robots_49_thumb.png", "robots_54_thumb.png"}:
                shutil.copy2(avatar, snap / "assets/avatars" / avatar.name)
        redact(snap)

        # 2. Over9k mods are stored as patches against the pinned upstream, the rest whole.
        out = tmp / "out"
        (out / "patches").mkdir(parents=True)
        (out / "mods").mkdir()
        for folder in sorted((snap / "mods").iterdir()):
            name = folder.name
            if origin[name] != "Over9k":
                shutil.copytree(folder, out / "mods" / name)
                continue
            target = up_mods / name
            for rel in list(mod_files(target)):
                (target / rel).unlink()
            copy_mod(folder, target)
            where = f"over9k/mods/{name}"
            run("git", "-C", up, "add", "-A", "--", where)
            diff = run("git", "-C", up, "diff", "--cached", "--binary", "--", where, capture_output=True).stdout
            if diff:
                (out / "patches" / f"{name}.patch").write_bytes(diff)
                origin[name] = "Over9k + patch"

        # 3. Only now, with everything built and clean, replace what is in the repo.
        for name, src in (("patches", out / "patches"), ("mods", out / "mods"),
                          ("config", snap / "config"), ("assets", snap / "assets")):
            shutil.rmtree(REPO / name, ignore_errors=True)
            if any(src.iterdir()):
                shutil.copytree(src, REPO / name)

    lines = [
        "# Dependencies", "",
        "Written by `save-my-herdr-setup.py`. Versions are the ones on the computer the setup was saved from.", "",
        f"- Over9k: {url.removesuffix('.git')} at `{commit}`",
        f"- Herdr: {version_of('herdr-app', '--version')}",
        f"- git: {version_of('git', '--version')}",
        f"- jq: {version_of('jq', '--version')}",
        f"- python3: {version_of('python3', '--version')} (needs SQLite with FTS5 trigram)",
        f"- node: {version_of('node', '--version')} (Over9k's simulator and web preview)",
        f"- C compiler: {version_of('cc', '--version')} (Over9k's chat view)",
        "", "## Installed mods", "", "| Mod | Source |", "|---|---|",
    ] + [f"| `{name}` | {where} |" for name, where in sorted(origin.items())]
    (REPO / "DEPENDENCIES.md").write_text("\n".join(lines) + "\n")

    print(f"Saved {len(origin)} mods into {REPO}")
    for name, where in sorted(origin.items()):
        if where not in ("Over9k", "Herdr built-in"):
            print(f"  {name}: {where}")
    print("Review with `git status` and `git diff`, then commit and push.")


if __name__ == "__main__":
    main()
