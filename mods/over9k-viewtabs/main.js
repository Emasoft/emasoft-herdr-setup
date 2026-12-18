// The tab bar of the central pane: Terminal | Subagents, the children of the "main" stack in the over9k layout.
// Herdr has no built-in strip for a stack header (its parser wants a header object with a mod), so this draws one.
// The views follow the agent tabs above: both show the focused tab.

import { View, div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { layout, run, theme } from "herdr";

const STACK = "main";
const VIEWS = [["terminal", "Terminal"], ["subagents", "Subagents"]];

function find(node, id) {
  if (!node || typeof node !== "object") return null;
  if (node.id === id) return node;
  for (const child of node.children ?? []) {
    const hit = find(child, id);
    if (hit) return hit;
  }
  return null;
}

function activeView() {
  let stack = null;
  try { stack = find(layout(), STACK); } catch { /* No layout during a check. */ }
  return stack?.active ?? stack?.children?.[0]?.id ?? VIEWS[0][0];
}

export default class ViewTabs extends View {
  init(_props, cx) {
    this.shown = activeView();
    // layout.select from other mods (the preview) does not re-render this header, so look twice a second.
    cx.timer.every(500, (cx) => {
      const now = activeView();
      if (now !== this.shown) { this.shown = now; cx.notify(); }
    });
  }

  render() {
    const t = theme(), shown = activeView();
    this.shown = shown;
    return h_flex().id("over9k-viewtabs").size_full().items_center().gap(4).px(8).bg(t.background)
      .children(VIEWS.map(([id, label]) => {
        const on = id === shown;
        return div().id(`view-${id}`).h(24).px(12).flex().items_center().rounded(6).text_size(12)
          .bg(on ? t.selected : t.background).text_color(on ? t.foreground : t.muted)
          .hover((s) => s.bg(t.hover))
          .on_click(() => { if (!on) run("layout.select", { stack: STACK, child: id }); })
          .child(label);
      }));
  }
}
