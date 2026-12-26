#!/usr/bin/env python3
"""Save this computer's Herdr setup into this repository.

Copies what differs from a stock install, scans it for secrets and redacts them,
then rewrites patches/, mods/, config/, assets/, claude-skills/ and DEPENDENCIES.md.
It never commits or pushes: review with `git diff`, then do that yourself.

  python3 save-my-herdr-setup.py [--home <herdr-home>] [--drop <name>]

  --drop  a mod or skill you removed on purpose: stop keeping it here (repeatable)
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

import third_party as TP

REPO = Path(__file__).resolve().parent
USER_HOME = Path.home()
SCANNER = Path(os.environ.get("SECRETS_SHIELD_CORE", USER_HOME / "Code/secrets-shield-core"))

# Not part of a mod: Herdr's generated typings, caches, local git files, and the
# per-machine notes an agent keeps in .claude/ (task cards, local memory: personal).
SKIP_DIRS = {".git", "__pycache__", ".ruff_cache", ".janitor", "node_modules", ".claude", ".trashcan"}
SKIP_FILES = {".gitignore", ".DS_Store", "gpui-kit.d.ts", "herdr.d.ts", "jsconfig.json"}
SKIP_SUFFIXES = (".pyc", ".error", ".log")

# Claude Code skills the mods tell agents to use. They live outside Herdr's home.
CLAUDE_DIR = Path(os.environ.get("CLAUDE_CONFIG_DIR", USER_HOME / ".claude"))
CLAUDE_SKILLS = ("guardian-evidence",)
HERDR_RELEASES = "https://releases.herdr.dev"


def upstream():
    conf = {}
    for line in (REPO / "upstream.env").read_text().splitlines():
        if "=" in line and not line.startswith("#"):
            key, value = line.split("=", 1)
            conf[key] = value.strip().strip('"')
    return conf["UPSTREAM_URL"], conf["UPSTREAM_COMMIT"]


def newly_installed():
    """(clone path, commit) of the Over9k the owner installed by hand since the last restore.

    Over9k's installer writes source.json and our restore deletes it, so the file
    existing means a different Over9k was installed on purpose."""
    data = Path(os.environ.get("XDG_DATA_HOME", USER_HOME / ".local/share"))
    source = data / "over9k/source.json"
    if not source.is_file():
        return None
    info = json.loads(source.read_text())
    commit, clone = str(info.get("commit") or ""), Path(str(info.get("path") or "")).resolve()
    hex_ok = len(commit) == 40 and set(commit) <= set("0123456789abcdef")
    if not hex_ok or not info.get("path") or not (clone / ".git").exists():
        sys.exit(f"Nothing saved: {source} does not name a git clone and commit. Install the new Over9k from a git clone so it can be pinned.")
    return clone, commit


def stage_pinned(up, commit, new):
    """Put the pinned Over9k in `up` as a git repo to diff against. Returns its commit."""
    if new:
        clone, commit = new
        up.mkdir()
        tar = subprocess.run(["git", "-C", str(clone), "archive", commit, "install.sh", "LICENSE", "VERSION", "over9k"],
                             check=True, capture_output=True).stdout
        subprocess.run(["tar", "-x", "-C", str(up)], input=tar, check=True)
        print(f"Pinning Over9k to the version you installed: {commit}")
    else:
        ensure_vendor()
        shutil.copytree(REPO / "vendor/over9k", up)
    shutil.copytree(up, up.parent / "vendor")
    run("git", "init", "-q", up)
    run("git", "-C", up, "add", "-f", "--", "install.sh", "LICENSE", "VERSION", "over9k")
    run("git", "-C", up, "-c", "user.name=pin", "-c", "user.email=pin@localhost", "-c", "core.hooksPath=/dev/null", "commit", "-q", "-m", "pinned")
    return commit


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


def overlay(scanned, installed, target):
    """Make the pinned upstream copy in `target` match the installed mod, taking file contents from
    the scanned (redacted) copy.

    A file the person never changed (installed bytes == pinned bytes) keeps upstream's copy: it is
    public already, and taking the scanned one would turn a scanner false positive in upstream code
    (a .NET PublicKeyToken, say) into a patch that breaks that code on restore."""
    unchanged = set()
    for rel in list(mod_files(target)):
        mine = installed / rel
        if mine.is_file() and mine.read_bytes() == (target / rel).read_bytes():
            unchanged.add(rel)
        else:
            (target / rel).unlink()
    for rel in mod_files(scanned):
        if rel not in unchanged:
            (target / rel).parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(scanned / rel, target / rel)


def third_party_patch(name, spec, sources, scanned, installed, tmp):
    """Diff of the installed (scanned) third-party mod against its pinned upstream copy.

    The mod is stored as a patch, never whole: restore rebuilds it from the pin tag."""
    tag = TP.ensure_pin(spec["source"], sources[spec["source"]], fetch_upstream=True)
    work = tmp / f"third-party-{name}"
    TP.unpack(tag, work, spec["path"])
    run("git", "init", "-q", work)
    run("git", "-C", work, "add", "-f", "--", spec["path"])
    run("git", "-C", work, "-c", "user.name=pin", "-c", "user.email=pin@localhost", "-c", "core.hooksPath=/dev/null",
        "commit", "-q", "-m", "pinned")
    target = work / spec["path"]
    overlay(scanned, installed, target)
    run("git", "-C", work, "add", "-A", "-f", "--", spec["path"])
    return run("git", "-C", work, "diff", "--cached", "--binary", "--", spec["path"], capture_output=True).stdout


def not_installed(mods, tp_mods):
    """What this repo holds that is not on this computer. Saving would silently delete it here."""
    saved = {p.stem for p in (REPO / "patches").glob("*.patch")} | set(tp_mods)
    if (REPO / "mods").is_dir():
        saved |= {p.name for p in (REPO / "mods").iterdir() if p.is_dir()}
    gone = {name for name in saved if not (mods / name).is_dir()}
    return gone | {name for name in CLAUDE_SKILLS if not (CLAUDE_DIR / "skills" / name / "SKILL.md").is_file()}


def herdr_pin():
    """The installed Herdr (with the release's checksums) and herdr-core versions, for restore to install.

    When the release server has no such version (a development build) or cannot be reached, the pin
    already saved is kept: an older known version beats whatever is latest. None when there is none."""
    app, core = (version_of(*cmd).split()[-1] for cmd in (("herdr-app", "--version"), ("herdr-core", "--version")))
    old = None
    try:
        saved = json.loads((REPO / "config/herdr.json").read_text())
        if (saved["app"]["version"], saved["core"]) == (app, core):
            return saved
        old = saved
    except (OSError, ValueError, KeyError):
        pass
    fallback = (f"Restore will install the Herdr saved before: {old['app']['version']} / core {old['core']}." if old
                else "Restore will install the latest Herdr.")
    try:
        manifest = json.loads(TP.download(f"{HERDR_RELEASES}/app/{app}/manifest.json"))
        core_manifest = json.loads(TP.download(f"{HERDR_RELEASES}/core/{core}/manifest.json"))
    except (OSError, ValueError, subprocess.CalledProcessError) as err:
        print(f"Warning: Herdr {app} / core {core} is not pinned ({err}). {fallback}")
        return old
    if manifest.get("version") != app or core_manifest.get("version") != core:
        print(f"Warning: the release server does not describe Herdr {app} / core {core}. {fallback}")
        return old
    return {"core": core, "app": {"version": app, "targets": manifest["targets"]}}


def set_aside(mods, builtin):
    """Folders `<name>-edited`: a Herdr update puts its own copy of a built-in mod back and keeps the edited one there."""
    return {name for name in builtin if (mods / f"{name}-edited").is_dir()}


def undone_by_update(mods, aside):
    """Built-in mods changed here whose changes a Herdr update has put aside: saving would replace ours with Herdr's."""
    def contents(folder):
        return {rel: (folder / rel).read_bytes() for rel in mod_files(folder)}
    return sorted(name for name in aside if (REPO / "mods" / name).is_dir()
                  and contents(mods / name) != contents(REPO / "mods" / name))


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
    ap.add_argument("--drop", action="append", default=[], metavar="NAME")
    args = ap.parse_args()
    home = args.home
    mods = home / "mods"
    if not mods.is_dir():
        sys.exit(f"No Herdr mods folder at {mods}")

    url, commit = upstream()
    installed = home / "installed.json"
    builtin = set(json.loads(installed.read_text())) if installed.is_file() else set()
    tp = TP.load()
    tp_mods = tp.get("mods", {})
    gone = not_installed(mods, tp_mods)
    declared = sorted(gone & set(args.drop) & set(tp_mods))
    if declared:
        sys.exit(f"Nothing saved: remove {', '.join(declared)} from third-party.json first, or restore will install it again.")
    if gone - set(args.drop):
        names = sorted(gone - set(args.drop))
        sys.exit("Nothing saved: this repo has changes for these, but they are not installed here, so saving would lose them: "
                 + ", ".join(names) + "\nRun restore-my-herdr-setup.py to get them back, or, if you removed them on purpose, add "
                 + " ".join(f"--drop {n}" for n in names))
    skills = [name for name in CLAUDE_SKILLS if name not in gone]
    aside = set_aside(mods, builtin)
    undone = [name for name in undone_by_update(mods, aside) if name not in args.drop]
    if undone:
        sys.exit("Nothing saved: these mods of Herdr differ from the ones saved here, and an update of Herdr has put an edited copy aside as <name>-edited: "
                 + ", ".join(undone) + "\nRun restore-my-herdr-setup.py to get your versions back. If the installed ones are what you want, add "
                 + " ".join(f"--drop {n}" for n in undone))

    with tempfile.TemporaryDirectory() as tmp:
        tmp = Path(tmp)
        up = tmp / "up"
        new = newly_installed()
        commit = stage_pinned(up, commit, new)
        up_mods = up / "over9k/mods"

        # 1. Everything that might be published goes into one folder, and is scanned there.
        snap = tmp / "snap"
        origin = {}
        for folder in sorted(p for p in mods.iterdir() if p.is_dir()):
            name = folder.name
            if name.removesuffix("-edited") in aside and name.endswith("-edited"):
                continue  # Herdr's own safety copy of a mod that is saved under its real name
            if name in tp_mods:  # someone else's mod, pinned in third-party.json
                origin[name] = f"{tp_mods[name]['source']} (pinned)"
            elif (up_mods / name).is_dir():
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
        (snap / "config/layouts").mkdir()
        for layout in sorted((home / "layouts").glob("*")):
            if layout.is_file() and layout.suffix in (".json", ".svg"):
                shutil.copy2(layout, snap / "config/layouts" / layout.name)
        if (home / "settings.json").is_file():
            shutil.copy2(home / "settings.json", snap / "config/settings.json")
        pin = herdr_pin()
        if pin:
            (snap / "config/herdr.json").write_text(json.dumps(pin, indent=2) + "\n")
        (snap / "claude-skills").mkdir()
        for name in skills:
            copy_mod(CLAUDE_DIR / "skills" / name, snap / "claude-skills" / name)
        (snap / "assets/avatars").mkdir(parents=True)
        for avatar in sorted((USER_HOME / "agent_avatars").glob("robots_*_thumb.png")):
            if avatar.name in {"robots_38_thumb.png", "robots_49_thumb.png", "robots_54_thumb.png"}:
                shutil.copy2(avatar, snap / "assets/avatars" / avatar.name)
        redact(snap)

        # 2. Over9k and third-party mods are stored as patches against their pinned upstream, the rest whole.
        out = tmp / "out"
        (out / "patches").mkdir(parents=True)
        (out / "mods").mkdir()
        for folder in sorted((snap / "mods").iterdir()):
            name = folder.name
            if name in tp_mods:
                diff = third_party_patch(name, tp_mods[name], tp["sources"], folder, mods / name, tmp)
                if diff:
                    (out / "patches/third-party").mkdir(exist_ok=True)
                    (out / "patches/third-party" / f"{name}.patch").write_bytes(diff)
                    origin[name] += " + patch"
                continue
            if origin[name] != "Over9k":
                shutil.copytree(folder, out / "mods" / name)
                continue
            target = up_mods / name
            overlay(folder, mods / name, target)
            where = f"over9k/mods/{name}"
            run("git", "-C", up, "add", "-A", "--", where)
            diff = run("git", "-C", up, "diff", "--cached", "--binary", "--", where, capture_output=True).stdout
            if diff:
                (out / "patches" / f"{name}.patch").write_bytes(diff)
                origin[name] = "Over9k + patch"

        if new:
            rejected = sorted(str(p.relative_to(mods)) for p in mods.glob("over9k*/**/*.rej"))
            if rejected:
                sys.exit("Nothing saved: some of your changes did not fit the new Over9k. Apply each by hand, then delete its .rej file:\n  "
                         + "\n  ".join(rejected))
            lost = [p.stem for p in sorted((REPO / "patches").glob("*.patch")) if not (out / "patches" / p.name).exists()]
            if lost:
                sys.exit("Nothing saved: the new Over9k is installed but your changes to these mods are not in it: "
                         + ", ".join(lost) + "\nRe-apply them first (see 'Pinned versions' in README.md).")

        # 3. Only now, with everything built and clean, replace what is in the repo.
        for name, src in (("patches", out / "patches"), ("mods", out / "mods"),
                          ("config", snap / "config"), ("assets", snap / "assets"),
                          ("claude-skills", snap / "claude-skills")):
            shutil.rmtree(REPO / name, ignore_errors=True)
            if any(src.iterdir()):
                shutil.copytree(src, REPO / name)
        if new:
            shutil.rmtree(REPO / "vendor/over9k", ignore_errors=True)
            shutil.copytree(tmp / "vendor", REPO / "vendor/over9k")
            subprocess.run(["git", "-C", str(REPO), "fetch", "-q", str(new[0]), new[1]], check=True)  # ubs:ignore argv list; path and commit validated in newly_installed()
            subprocess.run(["git", "-C", str(REPO), "tag", "-f", "pinned-over9k-" + new[1][:12], new[1]], check=True)  # ubs:ignore argv list; commit validated in newly_installed()
            print(f"New pin: tag pinned-over9k-{new[1][:12]}. Push it with: git push origin main --tags")
            (REPO / "upstream.env").write_text(
                "# The pinned Over9k stored in vendor/over9k. Written by save-my-herdr-setup.py.\n"
                f"UPSTREAM_URL={url}\nUPSTREAM_COMMIT={commit}\n"
            )

    lines = [
        "# Dependencies", "",
        "Written by `save-my-herdr-setup.py`. Versions are the ones on the computer the setup was saved from.", "",
        f"- Over9k: {url.removesuffix('.git')} at `{commit}`",
        f"- Herdr: {version_of('herdr-app', '--version')}",
        f"- herdr-core: {version_of('herdr-core', '--version')}",
        f"- git: {version_of('git', '--version')}",
        f"- jq: {version_of('jq', '--version')}",
        f"- python3: {version_of('python3', '--version')} (needs SQLite with FTS5 trigram)",
        f"- node: {version_of('node', '--version')} (Over9k's simulator and web preview, Guardian's secret redaction)",
        f"- C compiler: {version_of('cc', '--version')} (Over9k's chat view)",
        "", "## Pinned third-party sources", "",
        "Restore takes each from its tag in this repo, never from upstream (see third-party.json).", "",
    ] + [f"- {name}: {src['url'].removesuffix('.git')} at `{src['commit']}` ({src.get('license', 'license not recorded')})"
         for name, src in sorted(tp.get("sources", {}).items())] + [
        "", "## Claude Code plugins", "",
    ] + [f"- `{p['name']}@{p['marketplace']}` from the pinned {p['source']}" for p in tp.get("claude_plugins", [])] + [
        "", "## Claude Code skills", "",
    ] + [f"- `{name}` (in claude-skills/)" for name in skills] + [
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
