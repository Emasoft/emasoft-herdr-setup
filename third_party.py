"""Other people's Herdr mods and Claude Code plugins, pinned like Over9k.

third-party.json names each source (git URL + exact commit) and what we take from it.
Each pinned commit is stored in this repository as the tag pinned-<source>-<commit12>,
so a restore never downloads anything from the upstream project: only save may fetch
upstream, and only the exact commit written in third-party.json.
"""
import json
import subprocess
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parent
CONFIG = REPO / "third-party.json"
PATCHES = REPO / "patches/third-party"


def load():
    if not CONFIG.is_file():
        return {"sources": {}, "mods": {}, "claude_plugins": []}
    try:
        conf = json.loads(CONFIG.read_text())
    except json.JSONDecodeError as err:
        sys.exit(f"third-party.json is not valid JSON ({err}). Nothing was changed.")
    for name, src in conf.get("sources", {}).items():
        commit = str(src.get("commit", ""))
        # A full hash only: a short one or a branch name would not pin anything.
        if len(commit) != 40 or set(commit) - set("0123456789abcdef"):
            sys.exit(f"third-party.json: source {name} needs the full 40-character commit, not {commit!r}")
    return conf


def download(url):
    """Bytes of `url`, with curl: Herdr's release server answers Python's urllib with 403."""
    cmd = ["curl", "-fsSL", "--proto", "=https", "--max-time", "120", url]
    return subprocess.run(cmd, check=True, stdout=subprocess.PIPE).stdout  # ubs:ignore argv list, no shell


def tag_of(source, commit):
    return f"pinned-{source}-{commit[:12]}"


def ensure_pin(source, spec, fetch_upstream=False):
    """Return the local tag holding the pinned commit of `source`.

    Looks in this repo, then in its origin. With fetch_upstream (save only) it fetches
    the exact commit from the upstream URL and tags it; restore never does."""
    commit = spec["commit"]
    tag = tag_of(source, commit)
    git = ["git", "-C", str(REPO)]

    def tagged():
        out = subprocess.run([*git, "rev-parse", "-q", "--verify", f"refs/tags/{tag}^{{commit}}"],
                             capture_output=True, text=True, check=False)  # ubs:ignore argv list, no shell
        return out.stdout.strip()

    if not tagged():
        subprocess.run([*git, "fetch", "-q", "origin", "tag", tag], capture_output=True, check=False)  # ubs:ignore argv list, no shell
    if not tagged():
        if not fetch_upstream:
            sys.exit(f"The pinned {source} (tag {tag}) is neither in this repo nor in its origin. Nothing was installed.")
        subprocess.run([*git, "fetch", "-q", spec["url"], commit], check=True)  # ubs:ignore argv list; url and commit come from third-party.json
        subprocess.run([*git, "tag", tag, commit], check=True)  # ubs:ignore argv list, commit validated in load()
        print(f"New pin: tag {tag}. Push it with: git push origin main --tags")
    if tagged() != commit:
        sys.exit(f"Tag {tag} does not point at {commit}. Nothing was changed.")
    return tag


def unpack(tag, dest, *paths):
    """Extract `paths` (everything when none) of the tagged commit into `dest`."""
    dest.mkdir(parents=True, exist_ok=True)
    data = subprocess.run(["git", "-C", str(REPO), "archive", tag, *paths],
                          check=True, capture_output=True).stdout  # ubs:ignore argv list, no shell
    subprocess.run(["tar", "-x", "-C", str(dest)], input=data, check=True)  # ubs:ignore argv list, no shell
