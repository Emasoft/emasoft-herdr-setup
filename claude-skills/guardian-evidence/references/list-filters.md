# Filters for `list --filter -`

`list --filter -` reads a filter as JSON from standard input:

```bash
H=~/.config/herdr-app/mods/over9k/guardian/evidence.py
echo '{"min_sev":"warn","origin":{"folder":"~/Code/app"}}' | python3 -I $H list --filter - --since 12h
```

| key | what it matches |
|---|---|
| `min_sev` | that severity and above |
| `any`, `all`, `none` | keywords |
| `regex`, `not_regex` | a Python regex on the description |
| `tags`, `source`, `kind` | key phrases, source, class of the event |
| `origin` | one or more of the keys below |

Keys of `origin`: `folder`, `process` (name, pid or a parent's name), `device`, `claude` (session id or name; `self` and `others` with `--session ID`), `resource` (cpu, memory, swap, disk space, disk writes, processes, ports, network, permissions, power), `app`, `network`.

Keys are joined with AND, the values of one key with OR. A list of up to 8 filters is joined with OR.

`--fields id,time,sev,source,title,summary,tags,origin` picks the columns. It works only with `--filter -`.
