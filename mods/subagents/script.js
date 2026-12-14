// The shell side of the collector, as text. All knowledge of how Claude Code lays out its files is here and
// in collect.js. Both scripts only read, and take every value as a positional argument.

const $ = "$"; // ${$}{x} writes a shell ${x} inside a template literal.

// The system's own tools only: GNU versions installed by the user take other options.
const SETUP = String.raw`PATH=/usr/bin:/bin:/usr/sbin:/sbin LC_ALL=C
export PATH LC_ALL
cd "$1/.claude" || exit 3
`;

// Reads one JSON object into the fields the scripts use, and returns 0 if it isn't complete.
// Splitting on quotes, once escapes are out of the way, tells structure (odd parts) from strings (even parts).
// So text that looks like a token count, fields nested in a tool's input or result, and former sessions
// nested in the registry can't be taken for the real ones.
//   top, plain: strings, and numbers or true/false, of the object itself
//   msg, use: strings of its "message", and numbers of that message's "usage"
//   lastTool, lastFile, results: the message's last tool call, its file, and whether it holds tool results
//   spaced: there is space around the structure, which Claude Code doesn't write today
const SCAN = String.raw`
function scan(text,  part, where, n, p, q, s, v, ch, len, depth, key, kind, name, target) {
  split("", top); split("", plain); split("", msg); split("", use)
  lastTool = lastFile = key = ""; results = spaced = depth = 0
  gsub(/\\\\/, "\002", text); gsub(/\\"/, "\001", text)
  n = split(text, part, "\"")
  for (p = 1; p <= n; p += 2) {
    s = part[p]
    if (s != ":" && s != ",") {
      if (s ~ /[ \t\r]/) { gsub(/[ \t\r]/, "", s); spaced = 1 }
      if (match(s, /^:[0-9a-z.]+/)) {
        v = substr(s, 2, RLENGTH - 1)
        if (depth == 1) plain[key] = v
        else if (depth == 3 && where[3] == "usage" && where[2] == "message") use[key] = v
      }
      len = length(s)
      for (q = 1; q <= len; q++) {
        ch = substr(s, q, 1)
        if (ch == "{" || ch == "[") {
          where[++depth] = key; key = ""
          if (depth == 4) kind = name = target = ""
        } else if (ch == "}" || ch == "]") {
          if (depth == 4 && kind == "tool_use") { lastTool = name; lastFile = target }
          if (depth == 4 && kind == "tool_result") results = 1
          depth--
        }
      }
    }
    if (p == n) break
    v = part[p + 1]
    if (substr(s, length(s)) != ":") { key = v; continue }
    if (depth == 1) top[key] = v
    else if (where[2] != "message") continue
    else if (depth == 2) msg[key] = v
    else if (where[3] != "content") continue
    else if (depth == 4 && key == "type") kind = v
    else if (depth == 4 && key == "name") name = v
    else if (depth == 5 && where[5] == "input" && (key == "file_path" || key == "notebook_path")) target = v
  }
  return depth == 0 && n % 2 == 1 && text ~ /^[ \t\r]*[{]/
}`;

// Only the fields the mod uses. The registry also holds folders, a socket and titles.
const REGISTRY = SCAN + String.raw`
{ text = text $0 }
END {
  if (scan(text)) printf "S\t%s\t%s\t%s\t%s\n", top["sessionId"], plain["startedAt"], top["entrypoint"], top["status"]
  else print "S"
}`;

const METAS = SCAN + String.raw`
function flush() {
  if (path != "" && scan(text))
    printf "A\t%s\t%s\t%s\t%s\t%s\t%s\t%s\n", path, top["agentType"], top["description"], top["model"], top["parentAgentId"], plain["finished"], plain["stoppedByUser"]
  text = ""
}
FNR == 1 { flush(); path = FILENAME }
{ text = text $0 }
END { flush() }`;

/** Arguments: home, terminal id, and the session id seen last time, or "". Prints:
 *    S <tab> session id, start, entrypoint, status    for each Claude process in that terminal. Only "S" if its file is incomplete
 *    A <tab> path, type, task, model, parent, finished, stopped    for each complete meta.json of the session
 *    F size:mtime:inode path                          for the session's files */
export const LIST = SETUP + String.raw`
cd sessions || exit 3
for f in *.json; do
  pid=${$}{f%.json}
  case $pid in *[!0-9]*) continue;; esac
  # The environment can hold secrets: it stays in this variable, and only the comparison's result is used.
  # ps puts the arguments first, and those can mention any terminal.
  args=$(ps -ww -o command= -p "$pid" 2>/dev/null)
  env=$(ps eww -o command= -p "$pid" 2>/dev/null)
  printf '%s\n' "${$}{env#"$args"}" | tr ' ' '\n' | grep -q -x -F "HC_TERMINAL_ID=$2" || continue
  awk '` + REGISTRY + String.raw`' "$f"
done
[ -n "$3" ] || exit 0
cd ../projects || exit 3
# GNU stat is only there for CI on Linux.
if stat -c %i . >/dev/null 2>&1; then
  files() { stat -c 'F %s:%Y:%i %n' "$@" 2>/dev/null; }
else
  files() { stat -f 'F %z:%m:%i %N' "$@" 2>/dev/null; }
fi
# Project folders start with "-", so every path keeps its "./".
files ./*/"$3".jsonl
for d in ./*/"$3"/subagents; do
  set -- "$d"/agent-*.meta.json
  [ -f "$1" ] || continue
  awk '` + METAS + String.raw`' "$@"
  files "$d"/agent-*
  for m; do
    name=${$}{m##*/}; name=${$}{name%.meta.json}.jsonl
    [ -f "$d/$name" ] && continue
    # After /clear, the transcript of a running subagent stays in the former session's folder.
    for other in "${$}{d%/*/subagents}"/*/subagents/"$name"; do
      [ -f "$other" ] && files "$other"
    done
  done
done
exit 0`;

const FILTER = SCAN + String.raw`
function flush(  id, m, n, list, odd) {
  for (id in model) {
    m = model[id]
    if (!(m in out)) list[++n] = m
    out[m] += o[id]; in_[m] += i_[id]; read[m] += r[id]; made[m] += c[id]
  }
  # Claude Code changed its format if no line has a type, messages have no time, answers have no usage, or
  # there are signs of an answer but no assistant line. Prompts alone are fine: they may have been interrupted.
  odd = (lines && !typed) || (talk && first == "") || (bad && !n) || (answered && !assistant) || loose
  printf "T\t%s\t%s\t%s\t%d\t%s\t%s\n", path, first, last, odd, tool, file
  for (id = 1; id <= n; id++) { m = list[id]; printf "U\t%s\t%s\t%.0f\t%.0f\t%.0f\t%.0f\n", path, m, out[m], in_[m], read[m], made[m] }
}
/^@\t/ {
  path = substr($0, 3)
  first = last = tool = toolId = file = ""
  lines = typed = talk = bad = answered = assistant = loose = 0
  split("", model); split("", o); split("", i_); split("", r); split("", c)
  split("", out); split("", in_); split("", read); split("", made)
  next
}
$0 == "@end" { flush(); next }
$0 == "@failed" { printf "E\t%s\n", path; next }
/^[{]/ {
  if (!scan($0)) next # Claude Code is still writing this line.
  lines++
  type = top["type"]
  if (type != "") typed++
  if (spaced) loose = 1
  t = top["timestamp"]
  if (t ~ /^[0-9][0-9:.TZ-]+$/) { if (first == "" || t < first) first = t; if (t > last) last = t }
  if (type == "user" || type == "assistant") talk++
  if ((type == "user" && results) || (msg["role"] == "assistant" && use["output_tokens"] != "")) answered = 1
  if (type != "assistant") next
  assistant++
  id = msg["id"]; m = msg["model"]
  # A message has one line per block, so only another message without a tool call means the tool is over.
  if (lastTool ~ /^[A-Za-z0-9_.:-]+$/) {
    tool = lastTool; toolId = id; file = ""
    if (tool ~ /^(Read|Edit|Write|NotebookEdit)$/) { file = lastFile; sub(/^.*\//, "", file) }
  } else if (id != toolId) tool = file = ""
  if (m == "<synthetic>") next
  if (id == "" || m !~ /^[A-Za-z0-9][^ \t]*$/ || use["output_tokens"] == "") { bad++; next }
  # The last line of a message has its final count.
  model[id] = m; o[id] = use["output_tokens"]; i_[id] = use["input_tokens"]
  r[id] = use["cache_read_input_tokens"]; c[id] = use["cache_creation_input_tokens"]
}`;

/** Arguments: home, then transcript paths as LIST printed them. Prints for each:
 *    T <tab> path, first and last timestamp, 1 if its format is not understood, current tool, its file
 *    U <tab> path, model, output, input, cache read and cache creation tokens
 *    E <tab> path    instead, if it couldn't be read to the end */
export const READ = SETUP + String.raw`
cd projects || exit 3
shift
# grep says 1 when nothing matched, and more when it couldn't read.
pick() { grep -a "$@"; [ $? -lt 2 ]; }
# The ends give the times. In between, only assistant lines matter. awk alone would take twice as long.
# Without any, look for signs that their type has another name.
transcript() {
  pick -m 1 -F '"timestamp":"' "$1" || return 1
  grep -a -F '"type":"assistant"' "$1"
  case $? in
    0) ;;
    1) pick -F -e '"role":"assistant"' -e '"type":"tool_result"' "$1" || return 1;;
    *) return 1;;
  esac
  tail -n 5 "$1" || return 1
}
for f; do
  [ -f "$f" ] || continue
  printf '@\t%s\n' "$f"
  if transcript "$f" 2>/dev/null; then printf '\n@end\n'; else printf '\n@failed\n'; fi
done | awk '` + FILTER + `'`;
