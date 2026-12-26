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
fail() { printf '{"v":1,"state":"failed","message":"%s"}\n' "$1"; exit 1; }

case "$1" in
  open)
    [ -x "$launcher" ] || fail "The 3-pillars plugin with the realtime kanban page is not installed."
    answer=$("$launcher" --json 2>/dev/null)
    state=$(field state "$answer") || fail "The kanban launcher gave no answer."
    if [ "$state" = yours ]; then
      # The address goes over a pipe, never on a command line, where every program can read it.
      field url "$answer" | nohup sh "$0" view "$(field id "$answer")" "${2:-light}" >/dev/null 2>&1 &
      echo '{"v":1,"state":"yours"}'
    else
      printf '%s\n' "$answer"
    fi ;;
  view)
    osascript -l JavaScript "$dir/view.js" "$3"
    "$launcher" --stop --json --id "$2" ;;
  *) echo "usage: kanban.sh open [dark|light]" >&2; exit 2 ;;
esac
