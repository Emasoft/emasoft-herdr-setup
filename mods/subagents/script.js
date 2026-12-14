// The shell side of the collector, as text. All knowledge of how Claude Code lays out its files is here and
// in collect.js. Both scripts only read, and take every value as a positional argument.

const $ = "$"; // ${$}{x} writes a shell ${x} inside a template literal.

// The system's own tools only: GNU versions installed by the user take other options.
const SETUP = String.raw`PATH=/usr/bin:/bin:/usr/sbin:/sbin LC_ALL=C
export PATH LC_ALL
cd "$1/.claude" || exit 3
`;

/** Arguments: home, terminal id, and the session id seen last time, or "". Prints:
 *    S <tab> registry file            for each Claude process in that terminal
 *    A <tab> path <tab> meta.json     for each subagent of the session
 *    F size:mtime:inode path          for the session's files */
export const LIST = SETUP + String.raw`
cd sessions || exit 3
for f in *.json; do
  pid=${$}{f%.json}
  case $pid in *[!0-9]*) continue;; esac
  # The environment can hold secrets, so nothing but a well-formed terminal id gets past sed.
  t=$(ps eww -o command= -p "$pid" 2>/dev/null | tr ' ' '\n' | sed -n 's/^HC_TERMINAL_ID=\(t[0-9a-z][0-9a-z]*\)$/\1/p' | tail -n 1)
  [ "$t" = "$2" ] || continue
  printf 'S\t'; tr -d '\n\r\t' < "$f"; echo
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
  awk 'FNR == 1 { printf "%sA\t%s\t", (NR > 1 ? "\n" : ""), FILENAME } { gsub(/[\r\t]/, ""); printf "%s", $0 } END { print "" }' "$@"
  files "$d"/agent-*
  for m; do
    name=${$}{m##*/}; name=${$}{name%.meta.json}.jsonl
    [ -f "$d/$name" ] && continue
    # After /clear, the transcript of a running subagent stays in the former session's folder.
    for other in "${$}{d%/*/subagents}"/*/subagents/"$name"; do
      [ -f "$other" ] && files "$other" && break
    done
  done
done
exit 0`;

// Splitting on quotes, once escapes are out of the way, tells structure (odd parts) from strings (even parts).
// So text that looks like a token count, and fields nested in a tool's input or result, can't be taken for usage.
const FILTER = String.raw`
function flush(  id, m, n, list) {
  if (path == "") return
  printf "T\t%s\t%s\t%s\t%d\t%s\t%s\n", path, first, last, bad, tool, file
  for (id in model) {
    m = model[id]
    if (!(m in out)) list[++n] = m
    out[m] += o[id]; in_[m] += i_[id]; read[m] += r[id]; made[m] += c[id]
  }
  for (id = 1; id <= n; id++) { m = list[id]; printf "U\t%s\t%s\t%.0f\t%.0f\t%.0f\t%.0f\n", path, m, out[m], in_[m], read[m], made[m] }
  split("", model); split("", o); split("", i_); split("", r); split("", c)
  split("", out); split("", in_); split("", read); split("", made)
}
/^@\t/ { flush(); path = substr($0, 3); first = last = tool = file = ""; bad = 0; next }
/^[{]/ {
  gsub(/\\\\/, "\002"); gsub(/\\"/, "\001")
  n = split($0, part, "\"")
  split("", top); split("", msg); split("", use)
  depth = 0; key = lastTool = lastFile = ""
  for (p = 1; p <= n; p += 2) {
    s = part[p]
    if (s != ":" && s != ",") {
      if (depth == 3 && where[3] == "usage" && where[2] == "message" && match(s, /^:[0-9]+/)) use[key] = substr(s, 2, RLENGTH - 1)
      len = length(s)
      for (q = 1; q <= len; q++) {
        ch = substr(s, q, 1)
        if (ch == "{" || ch == "[") {
          where[++depth] = key; key = ""
          if (depth == 4) kind = name = target = ""
        } else if (ch == "}" || ch == "]") {
          if (depth == 4 && kind == "tool_use") { lastTool = name; lastFile = target }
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
  if (depth != 0 || n % 2 == 0) next # Claude Code is still writing this line.
  t = top["timestamp"]
  if (t ~ /^[0-9][0-9:.TZ-]+$/) { if (first == "" || t < first) first = t; if (t > last) last = t }
  if (top["type"] != "assistant") next
  if (lastTool ~ /^[A-Za-z0-9_.:-]+$/) {
    tool = lastTool; file = ""
    if (tool ~ /^(Read|Edit|Write|NotebookEdit)$/) { file = lastFile; sub(/^.*\//, "", file) }
  }
  id = msg["id"]; m = msg["model"]
  if (m == "<synthetic>") next
  if (id == "" || m !~ /^[A-Za-z0-9][^ \t]*$/ || use["output_tokens"] == "") { bad++; next }
  # One message spans several lines. The last one has its final count.
  model[id] = m; o[id] = use["output_tokens"]; i_[id] = use["input_tokens"]
  r[id] = use["cache_read_input_tokens"]; c[id] = use["cache_creation_input_tokens"]
}
END { flush() }`;

/** Arguments: home, then transcript paths as LIST printed them. Prints for each:
 *    T <tab> path, first and last timestamp, lines without readable usage, current tool, its file
 *    U <tab> path, model, output, input, cache read and cache creation tokens */
export const READ = SETUP + String.raw`
cd projects || exit 3
shift
for f; do
  [ -f "$f" ] || continue
  printf '@\t%s\n' "$f"
  # The ends give the times. In between, only assistant lines matter. awk alone would take twice as long.
  grep -a -m 1 -F '"timestamp":"' "$f"
  grep -a -F '"type":"assistant"' "$f"
  tail -n 5 "$f"; echo
done | awk '` + FILTER + `'`;
