---
name: guardian-evidence
description: "Search what Guardian recorded on this Mac and read the anomalies of a time interval. Use when asked what went wrong between two times, last night or in the last hour; why the Mac was slow, overloaded or short of memory; who killed or crashed a process or an agent; what filled the disk; which package, plugin, setting, permission or network changed. Use it also when the user pastes a \"Guardian event\" or a link to a folder under ~/.local/state/herdr-guardian/evidence/. Searches by time, severity, key phrase, text, regex or fuzzy, and reads the evidence files with passwords, keys and tokens hidden."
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

## Anomalies in a time interval

```bash
H=~/.config/herdr-app/mods/over9k/guardian/evidence.py
python3 -I $H refresh                                                              # only when the interval reaches the last 10 minutes
python3 -I $H list --since 2026-12-17T19:00 --until 2026-12-17T20:00 --sev warn --limit 200   # what went wrong
python3 -I $H show 42                                                              # one of them in full
```

1. Times are local: `30m`, `12h`, `2d` (that long ago), `2026-12-17` (its 00:00, so a whole day is `--since 2026-12-17 --until 2026-12-18`), `2026-12-17T19:00`.
2. Begin with `--sev warn`; `--sev notice` adds installs, changes, ports and ended sessions, no `--sev` adds everything.
3. Read the lines on stderr. "there are more" means the list was cut at `--limit` (50 unless given): do not report it as the whole interval. "muted events are left out" counts known noise; `--muted` shows it.
4. "no events" means that Guardian recorded nothing, not that nothing happened: check that it was running (`list --since` a little earlier) before you say so.
5. The same cause often gives several events: group them (`sql`, below), name the first one, then `show` it for processes, parents and Claude sessions.

## Search with SQL

`sql` runs one `SELECT` in plain standard SQL, the kind that every database runs, on these tables (read-only, redacted; `-` instead of the query reads it from standard input):

- `events(id, happened_at, severity, severity_level, kind, source, title, summary, detail, context, muted, evidence_folder, resource_type, folder, app_name, device, process_id, process_name, process_parents, session_id, session_name, session_folder)`: `happened_at` is local time as text, `2026-12-25 08:00:00`; `severity_level` is 0 info, 1 notice, 2 warn, 3 error; `muted` is 1 for known noise; `detail` and `context` are the full text of what was captured; `session_...` is the Claude session.
- What happened is in `source` (`memory`, `load`, `processes`, `crash or hang report`, `disk space`...) and in the key phrases; `kind` is only the class (`anomaly`, `lifecycle`, `package`...). `detail` and `context` can be very long and print a line break as `\n`: select them for a few events only.
- `event_phrases(event_id, phrase)`: one row for each key phrase of an event.
- `processes(process_id, started_at, kind, name, command, launched_by, end_cause)`: Claude sessions, terminals, harnesses and the like that Guardian followed.

```bash
# an interval at a glance: what happened, how often, first and last time
python3 -I $H sql "SELECT severity, source, COUNT(*) AS n, MIN(happened_at) AS first_time, MAX(happened_at) AS last_time FROM events WHERE happened_at >= '2026-12-25 08:00:00' AND happened_at < '2026-12-25 09:00:00' AND severity_level >= 1 AND muted = 0 GROUP BY severity, source ORDER BY n DESC"
# by key phrase
python3 -I $H sql "SELECT e.id, e.happened_at, e.title FROM events e JOIN event_phrases p ON p.event_id = e.id WHERE p.phrase = 'system overload' ORDER BY e.happened_at DESC" --limit 20
# a word anywhere in what was captured
python3 -I $H sql "SELECT id, happened_at, title FROM events WHERE LOWER(title) LIKE '%lokii%' OR LOWER(detail) LIKE '%lokii%' OR LOWER(context) LIKE '%lokii%' ORDER BY happened_at DESC" --limit 20
# which project had most warnings since a time; only events about one session have a session_folder: memory and process swarms name the projects in summary
python3 -I $H sql "SELECT session_folder, COUNT(*) AS n FROM events WHERE severity_level >= 2 AND session_folder IS NOT NULL AND muted = 0 AND happened_at >= '2026-12-25 00:00:00' GROUP BY session_folder HAVING COUNT(*) > 1 ORDER BY n DESC"
```

Give the number of rows with `--limit` (1000 unless given; stderr says when there are more), because databases do not agree on how to write it in SQL. Write times as text, and `LOWER(x) LIKE '%word%'` to ignore case. Also fine: `JOIN`, `IN`, `BETWEEN`, `CASE`, `CAST` to a number or text, `COALESCE`, `UNION`, subqueries, `WITH`, window functions. Refused with a reason: `FETCH FIRST`, `TIMESTAMP '...'`, `INTERVAL`, `EXTRACT`, `ANY`/`ALL`, and what SQLite would answer wrongly: `CAST(... AS TIMESTAMP)`, `CURRENT_TIMESTAMP` (it is UTC), `datetime('now')` (UTC too), and a time with a `T`, a zone or a missing zero (`8:00`). The day of an event is `SUBSTRING(happened_at, 1, 10)`.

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
python3 -I $H search "kernel" --since 2h --until 1h --limit 100   # matching lines inside the evidence files of a period (--ignore-case, --regex)
python3 -I $H sql "SELECT id, happened_at, severity, title FROM events ORDER BY happened_at DESC" --limit 20   # see "Search with SQL"
python3 -I $H dump --since 2h --until 1h > /tmp/guardian-events.jsonl   # every event of a period, muted ones too, with its context (the whole history takes minutes)
```

`list` searches through SQLite: an FTS5 index with the trigram tokenizer (any part of a word of 3 or more characters, case-insensitive), Python regex as a SQLite function, or typo-tolerant matching. Other filters: `--sev info|notice|warn|error` (that level and above), `--source TEXT`, `--limit N` (default 50).

`list --filter -` reads a filter as JSON: `min_sev`, keywords `any` / `all` / `none`, `regex`, `not_regex`, `tags`, `source`, `kind`, and `origin` with one or more of `folder`, `process` (name, pid or a parent's name), `device`, `claude` (session id or name; `self` and `others` with `--session ID`), `resource` (cpu, memory, swap, disk space, disk writes, processes, ports, network, permissions, power), `app`, `network`. Keys are joined with AND, the values of one key with OR; a list of up to 8 filters is joined with OR. `--fields id,time,sev,source,title,summary,tags,origin` picks the columns.

Key phrases name the type of event in plain words, for example `disk space change`, `heavy disk writes`, `system overload`, `memory pressure`, `memory growth`, `performance report`, `crash`, `service restart loop`, `local llm server`, `process swarm`, `network change`, `kernel log`, `disk error`, `EINTR`, `permission change`, `security block`, `package installed`, `extension changed`, `python venv`, `herdr mod`, `listening port`. Process lifecycle events carry `process lifecycle`, `claude session`, `claude restart`, `mass kill`, `killed`, `memory kill`, `unexplained exit`, `background agent`, `print run`, `cloud session`, `gateway`, `claude desktop`, `herdr app`, `terminal app`, `harness`, `container`, `docker`, `virtual machine`, `sandbox`, `disk image`, `ram disk`. `phrases` lists them all.

Why the Mac is slow: `refresh`, then `list --tags "system overload" --since 1d` and `show <id>`. The event of an overload has its highest load and, under "what used the Mac", counts of who used the CPU, who waited for a core and who started programs, by program and by Claude session. Do not judge by the load average alone: threads at background priority (a booted iOS Simulator has hundreds) raise it and give way to everything else. `performance report` events are the only view into a busy system service, `memory growth` names programs that keep growing, and `profile <pid>` shows what one process does now.

Who killed a process: `list --tags "mass kill" --since 1d` gives events titled like "pkill[7287] sent SIGTERM to 26 processes, including Herdr"; their context has the victims, the sender's parents when known, and the agent Bash calls with kill, pkill or killall in the minute around it (subagent transcripts included). A Claude session's end is in "Claude session ended: <name> — <cause>"; "probably killed by" and "no recorded reason" are inferences, as the event says.

`list` prints every column and has no grouping: for a summary of an interval, use `sql`. `--fields` works only with `--filter -`.

`search` reads only evidence that has been collected: errors, and any other event once it was opened with `files` or `show`. To search the logs of another event, open it first.

## Where disk space went

`disk` reads what the app Bloodwork has saved, so it needs no disk scan: 2.5 s of CPU and 530 MB of memory while it runs, up to a minute on an overloaded Mac; use it instead of `du` or `find`. It covers the home folder only: for a project on another disk it says so. Its times ("index saved", "places looked at") tell how old the sizes are. "Agents and their tools" lists `~/.claude*`, `~/.codex`, `~/.agentlens`, the simulators and the like; "programs can make again" lists build files, packages and caches, but a cache may hold a model that took hours to download. Never delete from this list without asking the user. A free-space event has `bloodwork-places.txt` in its evidence. Bloodwork looks only every 3 hours, so for a recent event the file says it has not looked yet: run `files <id>` again later, which fills it in, or `disk --at <id>`.

For more, use the `bloodwork` command itself when `bloodwork help` works (an old version answers "Unknown command"): `bloodwork left` (what this session left on the disk), `bloodwork size PATH` (measures any folder now, other disks too), `bloodwork spare`, `bloodwork find WORDS`, `bloodwork changed PATH`. They only read, and take `--json`.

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
- `sql` redacts what it prints, not the query: a `WHERE` can still test for hidden text. Do not use it to probe for secrets.
- Session events from before 2026-12-25 12:04 can hold `"session": <redacted>` in `detail`, which is no valid JSON, and too long a "ran for (s)" when the exit was seen late. Session events from before 22 December have empty `session_...` columns.
- A number after a folder name with "secret", "key", "token" or the like can be masked: `.../secrets-shield-core: <redacted> MB`.
- `show` and `files` build the evidence folder of an event that has none, which writes a few files under the state folder. `sql` on `detail` and `context` only reads.
- `read` without `--from` and `--to` redacts the whole file, which takes minutes for a system log: give a range, or `search` first.
