"""Check before a push of emasoft-herdr-setup (a PUBLIC repository): secrets-shield-core over every tracked or new file and
over all commits that GitHub does not have yet, then a search for the user name, home folder and disk name of this Mac.
Exit 0: clean. Exit 1: do not push. Prints kinds and places, never a value.  Usage: python3 -I push-gate.py"""
import getpass, hashlib, json, os, pathlib, shutil, subprocess, sys, tempfile

REPO = str(pathlib.Path(__file__).resolve().parent)
SHIELD = os.environ.get("SECRETS_SHIELD_CORE") or os.path.expanduser("~/Code/secrets-shield-core")
URL = "https://github.com/Emasoft/emasoft-herdr-setup.git"
AVATARS = {  # by content: another picture under one of their names is refused
    "eab2a7fa6aad5027b4922466199b737d69fea226e6bb821cb73cf945b0928657",
    "d5e13ae33b68bd774ec5aaab8f73bafe7aabd39960b2376237ebfa8a4cd0cb57",
    "968419e2b128409ef173d9e819a6fb47ef81c55d5d0fbaa9169119d38adf3e73",
    # The same three mirrored, for agents that another one started.
    "38c7ca645c18462869743c316bf2c010d9b1d1a87d66cdca97940540cbf00994",
    "efb22a7f36a5c36d2301590df8645ac014da8e238caf48cd7c8c18062a5c83b0",
    "023ff55739249c00a618dcecc8dbc03aa1e103a7d1bb95b57cbeabed06eb37da",
}


def git(*args):
    return subprocess.run(["git", "-C", REPO, *args], capture_output=True, check=True).stdout


def known_pictures(since):
    """Paths whose every version in the commits after `since` is a known avatar: their patches need not be text."""
    seen = {}
    for line in git("log", "-m", "--raw", "--no-abbrev", "--no-renames", "--format=", f"{since}..HEAD").decode().splitlines():
        meta, name = line.split("\t", 1)
        for blob in meta.split()[2:4]:
            if set(blob) != {"0"}:
                seen.setdefault(name, set()).add(hashlib.sha256(git("cat-file", "blob", blob)).hexdigest())
    return [name for name, versions in seen.items() if versions <= AVATARS]


def main():
    pushed = subprocess.run(["git", "ls-remote", URL, "refs/heads/main"], capture_output=True, text=True, check=True).stdout.split()[0]
    with tempfile.TemporaryDirectory() as tmp:
        tree = pathlib.Path(tmp) / "tree"
        files = git("ls-files", "-co", "--exclude-standard").decode().splitlines()
        for name in files:
            if os.path.isfile(f"{REPO}/{name}"):
                (tree / name).parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(f"{REPO}/{name}", tree / name)
        (tree / "unpushed-commits.txt").write_bytes(git("log", "-p", "--text", f"{pushed}..HEAD", "--", ".", *(f":(exclude,literal){name}" for name in known_pictures(pushed))))
        # Every message and author, by itself: the line above skips commits that touch nothing but known pictures.
        (tree / "unpushed-messages.txt").write_bytes(git("log", "--format=%an <%ae>%n%cn <%ce>%n%B", f"{pushed}..HEAD"))
        subprocess.run(["git", "init", "-q", str(tree)], check=True)
        out = pathlib.Path(tmp) / "findings.jsonl"
        with open(SHIELD + "/package.json") as f:
            version = json.load(f)["version"]
        scan = subprocess.run(["bun", SHIELD + "/scan/scan.ts", str(tree), "--all", "--min-age-minutes", "0", "--out", str(out)],
                              env={**os.environ, "SHIELD_SCAN_VERSION": version}, capture_output=True, check=False)
        if scan.returncode not in (0, 1) or not out.is_file():  # 1: it finished and found something
            sys.exit(f"DO NOT PUSH: the secret scan did not finish (exit {scan.returncode}).")
        records = [json.loads(line) for line in out.read_text().splitlines()]
        bad = [f"{r.get('kind')} in {r.get('path')}:{r.get('line')}" for r in records if r.get("type") == "finding"]
        # The scan reads only text, and a picture can show anything: nothing that is not text may go out, by content and
        # not by ending, except the known avatars.
        for name in [*files, "unpushed-commits.txt", "unpushed-messages.txt"]:
            if not (tree / name).is_file():
                continue
            data = (tree / name).read_bytes()
            if hashlib.sha256(data).hexdigest() in AVATARS:
                continue
            try:
                data.decode()
                plain = b"\0" not in data
            except UnicodeDecodeError:
                plain = False
            if not plain:
                bad.append(f"not text, so no scan can read it: {name}")
            if any(line.lstrip(b"+ ").startswith((b"GIT binary patch", b"Binary files ")) for line in data.splitlines()):
                bad.append(f"binary data in a patch or commit: {name}")
        names = {getpass.getuser(): "user name", os.path.expanduser("~"): "home folder"}
        here = pathlib.Path(REPO).parts  # resolved: a start through a link such as ~/Code must not switch this check off
        if here[1] == "Volumes":
            names[here[2]] = "disk name"
        for path in tree.rglob("*"):
            if path.is_file() and ".git" not in path.relative_to(tree).parts:
                data = path.read_bytes()
                bad += [f"{what} in {path.relative_to(tree)}" for word, what in names.items() if word.encode() in data]
        if scan.returncode and not bad:
            bad.append("the scan ended with 1 but named no finding")
        if bad:
            sys.exit("DO NOT PUSH:\n  " + "\n  ".join(bad))
        print(f"clean: {len(files)} files and the commits after {pushed[:7]}")


if __name__ == "__main__":
    main()
