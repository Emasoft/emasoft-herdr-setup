---
name: guardian-evidence
description: "Investigate a Guardian event from Herdr: the user pasted a \"Guardian event\" description with a link to a folder under ~/.local/state/herdr-guardian/evidence/, or asks what happened on the Mac (disk filling up, a process writing a lot, a crash loop, a package or plugin installed, a setting or permission changed, a network change). Search Guardian events by key phrase or description (plain, regex, fuzzy, in a time interval) and read the evidence files with passwords, keys and tokens hidden."
---

# Guardian evidence

Guardian (the third tab of the over9k sidebar in Herdr) records anomalies, installs and setting changes on this Mac. It alerts nobody: search it when you need to know what happened. It looks at everything every 10 minutes (processes every 2), so run `refresh` first when the last minutes matter. Each event has a folder of evidence, built within about 40 minutes for errors and when it is first opened for all others:

`~/.local/state/herdr-guardian/evidence/<YYYYMMDD_HHMMSS±zzzz>-<event hash>-<source>/`

| file | what it holds |
|---|---|
| `INDEX.txt` | the event in three lines and every file with a one-line note |
| `event.json` | time, severity, source, title, summary, detail (for a disk-space event: the processes that wrote, each with its parents up to launchd) |
| `context-*.txt` | what Guardian captured at detection: top processes, open files, Time Machine snapshots, diffs |
| `nearby-events.txt` | other Guardian events within 10 minutes |
| `agent-commands.txt`, `shell-history.txt` | agent and shell commands that installed or configured something, 20 minutes either side |
| `log-stream.txt` | the system log lines Guardian read (kernel disk/USB/APFS errors, memory kills, privacy, installers, crashes), 10 minutes either side |
| `log-show.txt` (and `log-sample.txt` in older folders) | system log around the event; a file over 256 KB is stored as `<name>.gz`, which `read` and `search` decompress |

The files are raw: they can hold passwords, keys and tokens. **Never read them with `cat`, `Read`, `tldr` or `grep`.** Read them only through the helper below. It runs everything it prints through secrets-shield-core (pinned, checksum-checked copy in the Guardian mod) and Guardian's own patterns. If redaction cannot run it prints nothing and exits 3: report that to the user, do not fall back to reading the raw files.

## Helper

```bash
H=~/.config/herdr-app/mods/over9k/guardian/evidence.py
python3 -I $H refresh                                         # look at everything now and wait for it; --log waits for the system log too (minutes on a busy Mac)
python3 -I $H disk --since 1d                                 # where disk space went: free space, what grew, what agents hold, what can be made again
python3 -I $H disk ~/.claude --limit 20                       # one folder and the largest ones in it, without scanning
python3 -I $H disk --at 42                                    # which places changed over the time of event 42
python3 -I $H profile 37511                                   # a running process: parents, memory, busy threads and code, open files, connections, reports
python3 -I $H list --since 2d --sev notice                    # events in an interval, newest first
python3 -I $H list --since 2026-12-17T19:00 --until 2026-12-17T20:00
python3 -I $H list --tags "disk space change" --since 7d      # key phrases only
python3 -I $H list --text "alcore"                            # description only (title, summary, details)
python3 -I $H list --any "load average"                       # both
python3 -I $H list --any "free space (fell|rose) [0-9]+" --regex   # regex, case-insensitive (--case-sensitive to change)
python3 -I $H list --tags "dsk spce" --fuzzy                  # tolerates typos
echo '{"min_sev":"warn","origin":{"folder":"~/Code/app"}}' | python3 -I $H list --filter - --since 12h   # by a filter, see below
python3 -I $H phrases                                         # every key phrase in use, with its count
python3 -I $H show 42                                         # INDEX.txt and event.json of event 42
python3 -I $H files 42                                        # its file paths (collects them if missing)
python3 -I $H read <path> --from 1 --to 200                   # one file under the state folder, redacted
python3 -I $H search "kernel" --since 1d --ignore-case        # matching lines inside evidence files
python3 -I $H sql "SELECT id, t, sev, source, title, tags FROM events ORDER BY t DESC LIMIT 20"
python3 -I $H dump > /tmp/guardian-events.jsonl               # every event with its context
```

`list` searches through SQLite: an FTS5 index with the trigram tokenizer (any part of a word of 3 or more characters, case-insensitive), Python regex as a SQLite function, or typo-tolerant matching. Times: `30m`, `12h`, `2d`, a date, or a local date and time. Other filters: `--sev info|notice|warn|error` (that level and above), `--source TEXT`, `--limit N` (default 50).

`list --filter -` reads a filter as JSON: `min_sev`, keywords `any` / `all` / `none`, `regex`, `not_regex`, `tags`, `source`, `kind`, and `origin` with one or more of `folder`, `process` (name, pid or a parent's name), `device`, `claude` (session id or name; `self` and `others` with `--session ID`), `resource` (cpu, memory, swap, disk space, disk writes, processes, ports, network, permissions, power), `app`, `network`. Keys are joined with AND, the values of one key with OR; a list of up to 8 filters is joined with OR. `--fields id,time,sev,source,title,summary,tags,origin` picks the columns.

Key phrases name the type of event in plain words, for example `disk space change`, `heavy disk writes`, `system overload`, `memory pressure`, `memory growth`, `performance report`, `crash`, `service restart loop`, `local llm server`, `process swarm`, `network change`, `kernel log`, `disk error`, `EINTR`, `permission change`, `security block`, `package installed`, `extension changed`, `python venv`, `herdr mod`, `listening port`. Process lifecycle events carry `process lifecycle`, `claude session`, `claude restart`, `mass kill`, `killed`, `memory kill`, `unexplained exit`, `background agent`, `print run`, `cloud session`, `gateway`, `claude desktop`, `herdr app`, `terminal app`, `harness`, `container`, `docker`, `virtual machine`, `sandbox`, `disk image`, `ram disk`. `phrases` lists them all.

Why the Mac is slow: `refresh`, then `list --tags "system overload" --since 1d` and `show <id>`. The event of an overload has its highest load and, under "what used the Mac", counts of who used the CPU, who waited for a core and who started programs, by program and by Claude session. Do not judge by the load average alone: threads at background priority (a booted iOS Simulator has hundreds) raise it and give way to everything else. `performance report` events are the only view into a busy system service, `memory growth` names programs that keep growing, and `profile <pid>` shows what one process does now.

Who killed a process: `list --tags "mass kill" --since 1d` gives events titled like "pkill[7287] sent SIGTERM to 26 processes, including Herdr"; their context has the victims, the sender's parents when known, and the agent Bash calls with kill, pkill or killall in the minute around it (subagent transcripts included). A Claude session's end is in "Claude session ended: <name> — <cause>"; "probably killed by" and "no recorded reason" are inferences, as the event says.

The database `~/.local/state/herdr-guardian/guardian.db` has the tables `events(id, t, sev, kind, source, title, summary, detail, context, sample, evidence, collected, complete, tags, muted, origin)`, `events_fts(tags, body)` (the search index), `snap` (the last inventory of each detector), `samples` (log samples of an earlier version, zlib), `procs(pid, start, kind, body)` (each followed process; `body` is JSON with its argv passed through the redactor, parents, session and gateway hosts, never environment values), `meta`. `t` is Unix time. `sql` opens it read-only.
## Where disk space went

`disk` reads what the app Bloodwork has saved, so it costs a few seconds and no disk scan; use it instead of `du` or `find`. It covers the home folder only: for a project on another disk it says so. Its times ("index saved", "places looked at") tell how old the sizes are. "Agents and their tools" lists `~/.claude*`, `~/.codex`, `~/.agentlens`, the simulators and the like; "programs can make again" lists build files, packages and caches, but a cache may hold a model that took hours to download. Never delete from this list without asking the user. A free-space event has `bloodwork-places.txt` in its evidence.

For more, use the `bloodwork` command itself when `bloodwork help` works (versions after 1.2.0; in 1.2.0 it answers "Unknown command"): `bloodwork left` (what this session left on the disk), `bloodwork size PATH` (measures any folder now, other disks too), `bloodwork spare`, `bloodwork find WORDS`, `bloodwork changed PATH`. They only read, and take `--json`.
## Investigating a pasted event

The Guardian tab's copy button gives a Markdown description (title, time, severity, source, key phrases, summary, event number) and a link to the event's evidence folder. The folder name (time and event hash) identifies the event for good. Guardian keeps adding files to it for about 10 minutes after the event, so list it when you start rather than trusting an older list.

1. `files <id>` (the id is the `#<n>` in the description) or the folder from the link: see what is there now.
2. `show <id>`, then `read` the files that bear on the question, with a line range for the large logs (`INDEX.txt` gives each file's purpose; `read` prints the total line count).
3. Look for the same kind of event before and after: `list --tags "<a key phrase from the description>" --since 7d`, or `list --text "<words from the title>"`.
4. If `INDEX.txt` says "partial", the 10 minutes after the event had not passed: list the folder again later.
## Limits

- Processes of other users and system services have no write counter without root, so a disk-space event lists only this user's writers.
- The macOS unified log keeps kernel lines under about 3 hours here: for older events, and for a warning whose folder is first opened later than that, `log-stream.txt` is what remains.
- Events from before evidence folders existed get theirs on the first `files` or copy click; their log windows may be gone.
- `sql` redacts what it prints, not the query: a `WHERE` on a column stored raw (titles of events from before 2026-12-18) can still test for hidden text. Do not use it to probe for secrets.
