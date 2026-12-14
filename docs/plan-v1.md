# bc-herdr-subagents: v1 plan

Status: **approved 2026-12-13**. Written the same day against Herdr app 0.1.21 and Claude Code 2.1.346 on macOS.

## Goal

A panel beside the terminal that shows, for the Claude Code session in the current tab, which subagents are running, who called whom, and how many tokens each model has used.

### In v1

- Org chart: one box per agent with initials, name, task, status and time, and lines from caller to callee.
- Rows of up to 3 agents when they don't fit side by side, and an indented tree when not even 2 columns fit.
- The current tool of each working agent.
- Click a box for its caller, model, tokens and current tool.
- Model usage: output tokens per model, split by agent.
- A shortcut and a command palette entry that open the panel.

### Not in v1

Avatars, opening a transcript, other panels (timeline, files touched, context, plan limits), a view of all sessions, costs in dollars, remote machines, other agents such as Codex, and publishing to the Herdr gallery.

## What we know

Measured on this machine, not assumed:

| Fact | Evidence |
|---|---|
| A Claude session can be matched to its Herdr terminal | 3 of 3 sessions in Herdr matched. A fourth, which Herdr doesn't list, correctly had no terminal |
| It survives `/clear` | Same process, new session ID in the registry |
| Subagents show up while running | Seen within 4 s, including a nested one with its `parentAgentId` |
| Almost all subagents are direct children of the main session | 3 nested out of about 1,000 |
| Sessions can be huge | The largest has 685 MB of subagent transcripts. Another has 157 subagents |
| Filtering in the shell is fast and exact | `grep` and `awk` read those 685 MB in 0.6 s, with the same totals as a full JSON parse |
| Some subagents never get marked finished | 7 of about 1,100 |

**Proven in task 1 (2026-12-13):** all of this works from inside a Herdr mod. See [Task 1 results](#task-1-results).

## How it works

```
~/.claude/sessions/<pid>.json ──► process <pid> ──► HC_TERMINAL_ID ──► Herdr terminal in this tab
        │ sessionId
        ▼
~/.claude/projects/*/<sessionId>.jsonl                          main session
~/.claude/projects/*/<sessionId>/subagents/agent-*.meta.json    name, task, parent, finished
~/.claude/projects/*/<sessionId>/subagents/agent-*.jsonl        model, tokens, current tool, times
```

Every 2 seconds, while the panel is visible, the mod runs one read-only shell script through Herdr's `exec`. The script returns small rows of text, and the mod redraws only if something changed. Transcripts are read again only when their size or modification time changes. One over 20 MB that is still growing is read at most every 10 seconds.

### Design decisions

1. **No Claude Code hooks.** The files already say everything v1 needs, so your `settings.json` stays untouched.
2. **Match by terminal ID, never by folder.** Herdr reported this session's terminal under another project's folder.
3. **Only the terminal ID leaves the process environment.** The shell compares `HC_TERMINAL_ID` with the terminal in this tab, ignoring the process's arguments. The rest, which may contain secrets, never reaches the mod and is never logged.
4. **Files are filtered in the shell.** From a transcript, only model names, token counts, times and tool names reach the mod, plus the file name for Read, Edit and Write. Bash shows as `Bash`, without its command, because commands can contain secrets. From the registry and `meta.json`, only the fields the panel uses: no folders, titles or sockets.
5. **Tokens are counted once per message ID.** Claude Code writes the same message on several lines, so a plain sum would be too high.
6. **The panel says when it can't read something.** If Claude Code changes its files, it shows "Can't read this session", not zeros. A failed run keeps the last good result, and the message appears after 3 in a row. A session that only has prompts so far is not an error.
7. **No layout clone.** Unlike the file viewer, this mod only needs its own folder and a shortcut.

### Differences from the mockup

- **Lines don't move.** Herdr can't animate dashes without redrawing the whole window, which drains the battery. Working agents get a dashed line and a pulsing status dot, which Herdr animates natively.
- **Narrow panes get rows, not an indented tree.** Agents go in rows of 3, or 2, under their caller. One that called others gets its own row, with its agents right below. The tree stays only for when 2 columns of 176 px don't fit, also inside a nested group.
- **Finished agents fold.** Each caller shows its working agents and up to 3 that finished in the last 5 minutes. The rest go into a "✓ 12 done" box that opens on click. The number includes the agents below them. A finished agent also stays visible while anything below it is still running.

### Statuses

Colours come from the user's Herdr theme, so they match the sidebar (the user's choice, 2026-12-13).

| Status | When | Look |
|---|---|---|
| Working | Not marked finished, with recent activity | Herdr's working colour (gold by default), pulsing dot |
| Quiet | Not marked finished, no activity for 5 minutes | Gray, "quiet 7m" |
| Done | Marked finished | Herdr's done colour (blue by default), total time |
| Stopped | Marked as stopped by the user, or not finished and last active before the session's current process started | Gray, dashed line |

"Quiet" is deliberate: a long build and a dead agent look the same in the files, so the panel reports what it knows.

## Files

| Path | What it does |
|---|---|
| `mods/subagents/mod.json` | Title, overlay and palette entry |
| `mods/subagents/main.js` | Entry point: opens the panel, or is the panel |
| `mods/subagents/tabs.js` | Finds the panel's tab and its Claude, and opens or closes the panel. No Herdr imports |
| `mods/subagents/session.js` | Remembers each terminal's data, selection and open boxes. No Herdr imports |
| `mods/subagents/collect.js` | Runs the script, parses its rows and keeps the cache |
| `mods/subagents/script.js` | The shell script, as text |
| `mods/subagents/model.js` | Builds the tree, statuses, folding and usage totals. No Herdr imports |
| `mods/subagents/place.js` | Positions boxes and lines for a given width. No Herdr imports |
| `mods/subagents/labels.js` | Writes names, times and token counts. No Herdr imports |
| `mods/subagents/chart.js` | Draws boxes, lines and the details strip |
| `mods/subagents/bars.js` | Measures the usage bars for a given width. No Herdr imports |
| `mods/subagents/usage.js` | Draws the usage bars |
| `scripts/install.mjs` | Copies the mod and adds the shortcut |
| `scripts/keys.mjs` | Adds the shortcut to the contents of `keys.json`, if the key is free |
| `test/` | Node tests with made-up session files |

## Tasks

Points are in brackets. Total: 21.

### 1. Prove the data path inside Herdr [2]

A throwaway mod that runs the matching and prints the result in a pane.

- [x] The mod finds the right session for its tab through `exec`.
- [x] With two Claude tabs open, each panel shows its own session.
- [x] It picks the main session when Claude runs `claude -p` inside the same terminal. Both processes carry the same terminal ID and both say `interactive`, so keep those whose `entrypoint` is `cli` and take the oldest.
- [x] Record what the files show when a subagent is interrupted with Esc, resumed, or still running during `/clear`. Adjust the status table if needed.

**If this fails, stop and discuss.** The fallback is a `SubagentStart`/`SubagentStop` hook that writes a small file, which does change Claude settings.

#### Task 1 results

| Case | What happens | What the mod must do |
|---|---|---|
| `/clear` | The registry keeps former sessions nested inside the same file | Follow the JSON structure of the registry and `meta.json`. Text matching picked the old session |
| `/clear` with a subagent running | Its `meta.json` is copied to the new session at once, but its transcript stays in the old folder until it ends | If the transcript is missing, look for the same agent ID in the project's other sessions |
| The old copy of that `meta.json` | Never gets marked finished | Read only the current session's copy |
| Resuming a finished subagent | It goes back to unfinished, then finished again | Never treat "finished" as final |
| Esc in the main prompt | Background subagents keep running | Nothing |
| Closing Claude with a subagent running | It stays unfinished forever | Covered by the "Stopped" status |
| `claude -p` in the same terminal | Same terminal ID, and also `interactive` | Filter by `entrypoint` |
| Terminal IDs | Can contain letters (`t1c`) | Accept letters and digits |
| Project folders start with `-` | Tools read the path as an option | Prefix paths with `./` |
| GNU tools installed | `stat` takes different options | Set `PATH` to the system folders inside the script |

The matching took about 50 ms per run inside Herdr. Not tested: a subagent stopped by hand from Claude's task list.

### 2. Repository [1]

- [x] Own git repo with license, CI, issue templates and `CONTRIBUTING.md`, based on `bc-herdr-fileviewer`.
- [x] `npm test` runs in CI.
- [x] Local only. The GitHub repo is created when you ask for it.

### 3. Collector [5]

- [x] The script returns the registry match, the agent list, and tokens, times and current tool for changed files only.
- [x] Session and agent IDs are validated before they are used in a path, and passed as arguments, never pasted into the script.
- [x] Runs don't overlap. A run that takes over 10 s is dropped and retried.
- [x] It pauses when the window or tab isn't visible.
- [x] Tests for every row in the task 1 results that the script handles.
- [x] Tests against made-up files: repeated message IDs, a half-written last line, a missing field, an empty folder, and text inside a message that imitates a token count.
- [x] A test proves that no other environment value, command or prompt appears in the output.
- [x] On the 685 MB session: first load under 3 s, and later refreshes under 0.3 s.

### 4. Model and positions [3]

- [x] Builds the tree from `parentAgentId`. An agent whose caller is missing hangs from the main session.
- [x] Applies the status table and the folding rule.
- [x] Positions the chart when every box fits at 176 px or more, rows when at least 2 columns do, and the indented tree otherwise. Boxes never overlap and square lines never cross one, tested at 280, 480, 720 and 1200 px.
- [x] Usage totals per model and per agent match the collector.

### 5. Chart panel [5]

- [x] Draws boxes, initials, lines and statuses with the user's theme colors, light and dark.
- [x] Clicking a box shows its details. Clicking the "done" box opens it.
- [x] Scrolls when it doesn't fit.
- [x] Clear messages for: no Claude in this tab, no subagents yet, remote terminal, and unreadable session.
- [x] Keeps the last session on screen when the panel itself has focus.

### 6. Model usage panel [2]

- [x] One bar per model below the chart, split by agent, with totals.
- [x] A model it doesn't know appears under its own name.

### 7. Open, install and document [2]

- [x] The shortcut opens the panel in the current tab and the keyboard stays on the terminal. Using it again closes it.
- [x] The palette entry does the same.
- [x] The installer is safe to run twice, backs up `keys.json`, and leaves the shortcut alone if it's taken. It ran twice for real: the first run added its one line to `keys.json`, and the second changed nothing there.
- [x] README with install, use, limits, privacy and uninstall.

### 8. Live check [1]

- [x] A real session with parallel subagents and one nested subagent, compared by hand with Claude's own output.
- [ ] Checked in light and dark, in wide and narrow panes, and with two sessions at once. Dark, wide and narrow are checked live. Light was checked with sample data only, and two sessions at once only with the task 1 prototype.
- [x] Left open for 30 minutes with no errors in `herdr-app status`.

## Order

Task 1 decides whether the rest goes ahead. Then 2, 3 and 4, then 5, then 6 and 7, then 8. Tasks 5 and 6 are checked with you in Herdr before moving on.

## Risks

| Risk | What we do |
|---|---|
| A Claude Code update changes its files | Decision 6, plus all file knowledge kept in `script.js` and `model.js` |
| Reading another process's environment stops working on macOS | Task 1 checks it, with the hook as fallback |
| A custom Claude config folder isn't found | Listed as a limit in v1 |
| Two interactive Claudes in one terminal, one started from the other | Known limit: the panel shows the older one |
| Linux | Reading a process's environment may differ there. v1 supports macOS only |

## Decided with the user

1. The shortcut is `Cmd+Shift+A`.
2. Finished agents fold: up to 3 per caller stay visible for 5 minutes, and the rest go into a "done" box. At first the last 3 stayed with no time limit; the user changed it after trying it.
3. When the chart doesn't fit side by side, it goes in rows instead of an indented tree (2026-12-13).
