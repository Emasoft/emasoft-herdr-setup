// Opens the panel of the current tab, or closes it when it's there.
import { focused, panes, run } from "herdr";
import { tabKey } from "./labels.js";

const PANEL = "subagents";

export function togglePanel() {
  const at = focused(), mine = panes().filter((each) => each.tab === at?.tab);
  const panel = mine.find((each) => each.mod === PANEL);
  // Beside the terminal in use, or with the keyboard on another mod, beside Claude.
  const terminals = mine.filter((each) => each.terminal);
  const terminal = terminals.find((each) => each.pane === at.pane) ?? terminals.find((each) => each.app === "claude-code") ?? terminals[0];
  if (panel) run("pane.close", { pane: panel.pane });
  else if (mine.length) run("pane.split", { direction: "right", pane: (terminal ?? mine[0]).pane, mod: PANEL, props: { tab: tabKey(at.tab) } });
  // The panel has no use for the keyboard: it goes back to where it was, or to the terminal if that was the panel.
  const pane = at?.pane && at.pane !== panel?.pane ? at.pane : terminal?.pane;
  if (pane) run("pane.focus", { pane });
}
