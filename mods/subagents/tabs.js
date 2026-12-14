// Which tab and which Claude a panel belongs to, and how it opens and closes. No Herdr imports, so Node can test it.
// Ids of other machines' tabs, panes and terminals start with the machine: `vps/t1` has nothing to do with `t1` here.

const PANEL = "subagents";

const isRemote = (id) => id.includes("/");
const short = (id) => id.split("/").pop();

/** The id a panel's tab has now, or undefined. Renaming a machine changes the prefix, so a remote tab that's gone can
 *  be the only other remote one with the same short id. */
export function findTab(tab, panes) {
  if (!tab || panes.some((each) => each.tab === tab)) return tab;
  if (!isRemote(tab)) return undefined;
  const renamed = new Set(panes.map((each) => each.tab).filter((each) => isRemote(each) && short(each) === short(tab)));
  return renamed.size === 1 ? [...renamed][0] : undefined;
}

/** The Claude to show in a tab: the one with the keyboard, else the `last` terminal shown, else the first. */
export function findClaude(tab, panes, last) {
  const claudes = tab ? panes.filter((each) => each.tab === tab && each.app === "claude-code") : [];
  return claudes.find((each) => each.focused) ?? claudes.find((each) => each.terminal === last) ?? claudes[0];
}

/** The commands that open the panel of the current tab, or close it when it's there. `at` is Herdr's focused(). */
export function toggleSteps(at, panes) {
  const mine = panes.filter((each) => each.tab === at?.tab);
  if (!mine.length) return [];
  const panel = mine.find((each) => each.mod === PANEL);
  // Beside the terminal in use, or with the keyboard on another mod, beside Claude.
  const terminals = mine.filter((each) => each.terminal);
  const terminal = terminals.find((each) => each.pane === at.pane) ?? terminals.find((each) => each.app === "claude-code") ?? terminals[0];
  // The panel has no use for the keyboard: it goes back to where it was, or to the terminal if that was the panel.
  const pane = at.pane && at.pane !== panel?.pane ? at.pane : terminal?.pane;
  return [
    panel ? ["pane.close", { pane: panel.pane }] : ["pane.split", { direction: "right", pane: (terminal ?? mine[0]).pane, mod: PANEL, props: { tab: at.tab } }],
    ...(pane ? [["pane.focus", { pane }]] : []),
  ];
}
