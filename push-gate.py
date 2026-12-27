"""Check before a push of emasoft-herdr-setup (a PUBLIC repository): secrets-shield-core over every tracked or new file and
over all commits that GitHub does not have yet, then a search for the user name, home folder and disk name of this Mac.
Exit 0: clean. Exit 1: do not push. Prints kinds and places, never a value.  Usage: python3 -I push-gate.py"""
import getpass, json, os, pathlib, shutil, subprocess, sys, tempfile

REPO = str(pathlib.Path(__file__).resolve().parent)
SHIELD = os.environ.get("SECRETS_SHIELD_CORE") or os.path.expanduser("~/Code/secrets-shield-core")
URL = "https://github.com/Emasoft/emasoft-herdr-setup.git"


def git(*args):
    return subprocess.run(["git", "-C", REPO, *args], capture_output=True, check=True).stdout


def main():
    pushed = subprocess.run(["git", "ls-remote", URL, "refs/heads/main"], capture_output=True, text=True, check=True).stdout.split()[0]
    with tempfile.TemporaryDirectory() as tmp:
        tree = pathlib.Path(tmp) / "tree"
        files = git("ls-files", "-co", "--exclude-standard").decode().splitlines()
        for name in files:
            if os.path.isfile(f"{REPO}/{name}"):
                (tree / name).parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(f"{REPO}/{name}", tree / name)
        (tree / "unpushed-commits.txt").write_bytes(git("log", "-p", "--text", f"{pushed}..HEAD"))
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
        # not by ending, except the three known avatars.
        avatars = {f"assets/avatars/robots_{n}_thumb.png" for n in (38, 49, 54)}
        for name in [*files, "unpushed-commits.txt"]:
            if name in avatars or not (tree / name).is_file():
                continue
            data = (tree / name).read_bytes()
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
        for part in pathlib.Path(__file__).resolve().parts[2:3] if __file__.startswith("/Volumes/") else []:
            names[part] = "disk name"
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
