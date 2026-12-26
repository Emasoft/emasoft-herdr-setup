#!/bin/sh
# The realtime kanban page of the 3-pillars plugin, shown over the Herdr window.
#   kanban.sh open [dark|light]   asks the plugin's launcher for the page (it starts the server when none runs) and
#                                 prints its one line of JSON; when the page is ours, opens the view and returns
#   kanban.sh view <id> <dark|light>   (internal; the address on standard input) the view, then the end of the server
# Nothing stays behind: this script outlives the view, so the server is stopped however the view ends: its Exit
# button, a crash, or Herdr quitting (view.js ends itself then). Nothing runs while the page is closed.
dir=$(cd "$(dirname "$0")" && pwd)
launcher=${KANBAN_LAUNCHER:-$HOME/.claude/plugins/data/3-pillars-tasks-management-emasoft-plugins/bin/realtime-kanban}
field() { printf '%s' "$2" | plutil -extract "$1" raw -o - - 2>/dev/null; }
tmp=${TMPDIR:-/tmp}; log=${tmp%/}/kanban-view.log  # what the last view said; written anew at each start
fail() { printf '{"v":1,"state":"failed","message":"%s"}\n' "$1"; exit 1; }

case "$1" in
  open)
    [ -x "$launcher" ] || fail "The realtime kanban page needs a newer version of the 3-pillars plugin."
    answer=$("$launcher" --json 2>/dev/null)
    state=$(field state "$answer") || fail "The kanban launcher gave no answer."
    if [ "$state" = yours ]; then
      : >"$log"  # else the last view's "shown" could be read below
      # The address goes over a pipe, never on a command line, where every program can read it.
      field url "$answer" | nohup sh "$0" view "$(field id "$answer")" "${2:-light}" >"$log" 2>&1 &
      # Success is said only once the view is on the screen; it needs well under a second.
      n=0
      while [ $n -lt 100 ]; do
        grep -q '^kanban-view: shown' "$log" && { echo '{"v":1,"state":"yours"}'; exit 0; }
        grep -q '^kanban-view: ended' "$log" && break
        sleep 0.1; n=$((n + 1))
      done
      fail "The kanban page could not be shown. The reason is in $log"
    else
      printf '%s\n' "$answer"
    fi ;;
  view)
    osascript -l JavaScript "$dir/view.js" "$3"
    echo "kanban-view: ended"
    # Again until it answers: once the launcher could not even start ("Interrupted system call", a fault of macOS
    # with this disk), and the server ran on. After the last try the server still ends by itself, 10 minutes later.
    for wait in 1 2 5 10 20 0; do
      answer=$("$launcher" --stop --json --id "$2"); echo "$answer"
      case $(field state "$answer") in stopped|none|open|coming) break ;; esac
      sleep "$wait"
    done ;;
  *) echo "usage: kanban.sh open [dark|light]" >&2; exit 2 ;;
esac
