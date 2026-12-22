#!/usr/bin/env python3
"""Hibernate, resume and restart the coding agents running in Herdr terminals.

  keeper.py list                  what is running, hibernated or resumable (JSON); records sessions
  keeper.py hibernate <t> [...]   quit the agent in terminal t, keep its session id
  keeper.py resume <session> [...] start the recorded session again
  keeper.py restart <t> [...]     hibernate, then resume in the same terminal
  keeper.py forget <session>      drop a record (the agent's own history is untouched)

An agent that is working or waiting on a question is refused unless --force is given.
"""
import fcntl
import glob
import json
import os
import re
import shlex
import subprocess
import sys
import time
from contextlib import contextmanager

HOME = os.path.expanduser("~")
DIR = os.environ.get("KEEPER_DIR") or os.path.join(HOME, ".config/herdr-app/data/keeper")
STORE = os.path.join(DIR, "records.json")
UUID = re.compile(r"[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}")
SHELLS = {"zsh", "bash", "fish", "sh", "-zsh", "-bash"}
DAY = 86400
STALE_AFTER = 14 * DAY  # a "running" record whose terminal is gone is dropped after this long
# Launch flags carried over to the resumed agent: an allowlist. Prompts must not be sent twice, and
# nothing that can loosen permissions is kept. For Claude that excludes --settings; for Codex, the
# sandbox and approval flags and also -c and -p, which can set both.
VALUE_FLAGS = {
    "claude": {"--model", "--add-dir", "--plugin-dir", "--mcp-config", "--effort", "--agent"},
    "codex": {"-m", "--model"},
}
PLAIN_FLAGS = {"claude": {"--chrome", "--no-chrome", "--ide"}, "codex": {"--oss", "--no-alt-screen"}}


def agent_of(argv):
    for word in (argv or [])[:2]:
        name = os.path.basename(word)
        if name in ("claude", "codex"):
            return name
    return None


def parse_flags(agent, argv):
    out, i = [], 1
    while i < len(argv):
        word = argv[i]
        key, eq, _ = word.partition("=")
        if key in VALUE_FLAGS[agent]:
            if eq:
                out.append(word)
            elif i + 1 < len(argv):
                out += [word, argv[i + 1]]
                i += 1
        elif word in PLAIN_FLAGS[agent]:
            out.append(word)
        i += 1
    return out


def resume_line(rec):
    agent, session = rec["agent"], rec["session"]
    if agent not in VALUE_FLAGS or not UUID.fullmatch(session):
        raise ValueError("not a resumable record")
    cwd = rec["cwd"]
    if not cwd.startswith("/") or re.search(r"[\x00-\x1f\x7f]", cwd):
        raise ValueError("unsafe folder in record")
    flags = parse_flags(agent, [agent, *rec.get("flags", [])])
    if any(re.search(r"[\x00-\x1f\x7f]", f) for f in flags):
        raise ValueError("unsafe flag in record")
    words = [agent, *flags, "--resume", session] if agent == "claude" else [agent, "resume", *flags, session]
    return "cd " + shlex.quote(cwd) + " && " + shlex.join(words)


def hc(*args, timeout=10):
    env = {k: v for k, v in os.environ.items() if k != "HC_TERMINAL_ID"}  # no <hc from> tag on what we type
    r = subprocess.run(["hc", *args], capture_output=True, text=True, timeout=timeout, env=env)
    if r.returncode != 0:
        raise RuntimeError((r.stderr or r.stdout).strip() or "hc " + args[0] + " failed")
    return r.stdout


def terminal(address):
    try:
        t = json.loads(hc("get", address, "--json", timeout=5))
    except (RuntimeError, ValueError, subprocess.TimeoutExpired):
        return None
    return t if t.get("state") == "live" else None


def codex_session(pid, argv):
    for word in argv:
        if UUID.fullmatch(word):
            return word
    r = subprocess.run(["lsof", "-p", str(pid), "-Fn"], capture_output=True, text=True, timeout=5)
    for line in r.stdout.splitlines():
        m = re.search(r"/rollout-.*-(" + UUID.pattern + r")\.jsonl$", line)
        if m:
            return m.group(1)
    return None


def describe(t):
    """The agent session in front of a terminal, or None."""
    fg = t.get("foreground") or {}
    argv, pid = fg.get("argv") or [], fg.get("pid")
    agent = agent_of(argv)
    if not agent or not pid:
        return None
    session, name, status, cwd = None, "", t.get("status") or "", fg.get("cwd") or t.get("cwd") or ""
    if agent == "claude":
        try:
            with open(os.path.join(HOME, ".claude/sessions", f"{pid}.json")) as f:
                d = json.load(f)
            session, name, cwd = d.get("sessionId"), d.get("name") or "", d.get("cwd") or cwd
            status = d.get("status") or status
        except (OSError, ValueError):
            return None
    else:
        session = codex_session(pid, argv)
    if not session or not UUID.fullmatch(session):
        return None
    if t.get("status") in ("working", "blocked"):
        status = t["status"]
    return {"agent": agent, "session": session, "name": name, "cwd": cwd, "status": status,
            "flags": parse_flags(agent, argv), "terminal": t["address"]}


def running(got=None):
    out = {}
    found = json.loads(hc("ls", "--json"))
    if isinstance(found, dict):
        found = found.get("terminals") or found.get("result") or []
    for row in found:
        if row.get("state") != "live" or "/" in row.get("address", "/"):
            continue
        t = terminal(row["address"])
        if got is not None:
            got[row["address"]] = t
        d = t and describe(t)
        if d:
            out[d["session"]] = d
    return out


def live_claude_sessions():
    """Session ids held by a live claude process anywhere, not only in Herdr."""
    out = set()
    for file in glob.glob(os.path.join(HOME, ".claude/sessions", "*.json")):
        pid = os.path.basename(file)[:-5]
        if not pid.isdigit():
            continue
        try:
            os.kill(int(pid), 0)
            with open(file) as f:
                session = json.load(f).get("sessionId")
        except (OSError, ValueError):
            continue
        if is_claude(pid):
            out.add(session)
    return out


def is_claude(pid):
    """A pid from a session file can belong to something else by now, above all after a reboot."""
    r = subprocess.run(["ps", "-p", str(pid), "-o", "command="], capture_output=True, text=True, timeout=5)
    return agent_of(r.stdout.split()) == "claude" or "/claude/versions/" in r.stdout


def last_seen(session):
    """When the session's transcript was last written, or None: the age of a record saved before `seen`."""
    if not UUID.fullmatch(session):
        return None
    files = glob.glob(os.path.join(HOME, ".claude/projects", "*", session + ".jsonl"))
    files += glob.glob(os.path.join(HOME, ".codex/sessions", "*", "*", "*", "rollout-*-" + session + ".jsonl"))
    return max((os.path.getmtime(file) for file in files if os.path.exists(file)), default=None)


@contextmanager
def records():
    os.umask(0o077)
    os.makedirs(DIR, exist_ok=True)
    with open(STORE + ".lock", "w") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        try:
            with open(STORE) as f:
                data = json.load(f)
        except FileNotFoundError:
            data = {}
        before = json.dumps(data, sort_keys=True)
        yield data
        if json.dumps(data, sort_keys=True) != before:
            with open(STORE + ".tmp", "w") as f:
                json.dump(data, f, indent=1)
            os.replace(STORE + ".tmp", STORE)


def listing():
    got = {}  # local live terminal -> what `hc get` said
    now = running(got)
    clock = int(time.time())
    with records() as data:
        for session, d in now.items():
            # `seen` moves in day steps, so the store is still rewritten only when something changed.
            seen = data.get(session, {}).get("seen", 0)
            data[session] = {**{k: d[k] for k in ("agent", "session", "name", "cwd", "flags", "terminal")},
                             "state": "running", "seen": seen if clock - seen < DAY else clock}
        elsewhere = live_claude_sessions()
        out = {"running": sorted(now.values(), key=lambda d: d["cwd"]), "hibernated": [], "resumable": []}
        for session, rec in list(data.items()):
            if session in now or session in elsewhere:
                continue
            if rec.get("state") == "hibernated":
                out["hibernated"].append(rec)
                continue
            # Recorded as running and no longer is. If its terminal is back at a shell, the terminal
            # was recovered without it (reboot, core restart); if the user quit it, they can Forget it.
            address = rec.get("terminal") or "-"
            if address in got:  # already asked above: no second `hc get`
                t = got[address]
            elif "/" in address:  # on another machine: `hc ls` here does not list it
                t = terminal(address)
            else:
                # The terminal is gone, so the list cannot offer this one: after 14 days, drop it.
                if rec.get("state") == "running":
                    if "seen" not in rec:
                        rec["seen"] = int(last_seen(session) or clock)
                    if clock - rec["seen"] > STALE_AFTER:
                        del data[session]
                continue
            if t and os.path.basename((t.get("foreground") or {}).get("name") or "") in SHELLS:
                out["resumable"].append(rec)
    return out


def hibernate(address, force=False):
    t = terminal(address)
    d = t and describe(t)
    if not d:
        raise RuntimeError(f"{address}: no Claude Code or Codex session is running there")
    if d["status"] == "shell" and not force:
        raise RuntimeError(f"{address}: the agent has background commands running, which quitting would end. Stop them first, or use force")
    if d["status"] in ("working", "blocked", "busy", "waiting") and not force:
        raise RuntimeError(f"{address}: the agent is {d['status']}. Wait for it, or use force")
    with records() as data:
        data[d["session"]] = {**{k: d[k] for k in ("agent", "session", "name", "cwd", "flags", "terminal")}, "state": "hibernated", "seen": int(time.time())}
    pid = t["foreground"]["pid"]
    hc("keys", address, "esc")
    time.sleep(0.6)
    deadline = time.time() + 18
    while time.time() < deadline:
        hc("keys", address, "ctrl+c")
        time.sleep(0.45)
        now = terminal(address)
        if not now or (now.get("foreground") or {}).get("pid") != pid:
            return {"ok": True, "session": d["session"], "terminal": address}
    with records() as data:
        data[d["session"]]["state"] = "running"
    raise RuntimeError(f"{address}: the agent did not quit. Nothing was killed")


def resume(session):
    with records() as data:
        rec = data.get(session)
    if not rec:
        raise RuntimeError("no record of that session")
    if session in live_claude_sessions() or session in running():
        raise RuntimeError("that session is already running")
    line = resume_line(rec)
    t = terminal(rec.get("terminal") or "-")
    if t and os.path.basename((t.get("foreground") or {}).get("name") or "") in SHELLS:
        hc("send", t["address"], line, timeout=15)
        where = t["address"]
    else:
        argv = ["/bin/zsh", "-ilc", line + "; exec /bin/zsh -il"]
        r = subprocess.run(["herdr-app", "do", "tab.new", json.dumps({"folder": rec["cwd"], "argv": argv, "focus": False})],
                           capture_output=True, text=True, timeout=15)
        if r.returncode != 0:
            raise RuntimeError((r.stderr or r.stdout).strip() or "could not open a tab")
        where = "a new tab"
    with records() as data:
        if session in data:
            data[session]["state"] = "running"
            data[session]["seen"] = int(time.time())  # just asked for: not one to prune yet
    return {"ok": True, "session": session, "in": where, "typed": line}


def restart(address, force=False):
    done = hibernate(address, force)
    deadline = time.time() + 6
    while time.time() < deadline:  # the shell needs a moment to draw its prompt
        time.sleep(0.8)
        if done["session"] not in live_claude_sessions():
            break
    return resume(done["session"])


def main(argv):
    force = "--force" in argv
    args = [a for a in argv if a != "--force"]
    cmd, rest = (args[0], args[1:]) if args else ("", [])
    if cmd == "list" and not rest:
        print(json.dumps(listing()))
        return 0
    if cmd == "forget" and len(rest) == 1:
        with records() as data:
            data.pop(rest[0], None)
        print(json.dumps({"ok": True}))
        return 0
    actions = {"hibernate": lambda x: hibernate(x, force), "resume": resume, "restart": lambda x: restart(x, force)}
    if cmd not in actions or not rest:
        sys.exit(__doc__)
    results = []
    for target in rest:
        try:
            results.append(actions[cmd](target))
        except (RuntimeError, ValueError, OSError, subprocess.TimeoutExpired) as e:
            results.append({"ok": False, "target": target, "error": str(e)})
    print(json.dumps(results))
    return 0 if all(r["ok"] for r in results) else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
