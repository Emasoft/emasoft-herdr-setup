// The subagents of the Claude Code session in one tab. A pane gets props {tab}; opened as an overlay (mod.open), it
// only opens or closes that pane.
import { View, div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { checking, closeOverlay, exec, focused, home, panes, props, settings, theme, window } from "herdr";
import { chart, details } from "./chart.js";
import { Collector } from "./collect.js";
import { agentName, initials, modelLabel, statusText, tabKey, tokens, toolText } from "./labels.js";
import { buildTree, foldTree, usageByModel } from "./model.js";
import { togglePanel } from "./open.js";
import { usage } from "./usage.js";

const REFRESH_MS = 2000;
const SHORT = 520; // Below this height everything scrolls together: the details and usage would leave the chart no room.
const NO_CLAUDE = "No Claude Code session in this tab.";

const flat = (node) => [node, ...node.children.flatMap(flat)];
const modelOf = (id) => (id ? modelLabel(id) : { name: "Model not known yet", family: null });

export default class Subagents extends View {
  init(_props, cx) {
    const { tab, overlay } = props() ?? {}; // init's own argument doesn't carry them.
    this.overlay = overlay;
    if (overlay) {
      togglePanel();
      closeOverlay(overlay);
      return;
    }
    this.tab = tabKey(tab);
    this.selected = "main";
    this.open = new Set(); // Callers whose "done" box is open.
    this.terminal = null; // Nothing looked up yet. Without a Claude it becomes undefined.
    this.message = "Loading…";
    if (checking()) return;
    this.refresh(cx);
    // Looks for another Claude more often than it reads files.
    cx.timer.every(500, (cx) => this.refresh(cx));
  }

  /** The Claude to show. With the keyboard on this panel, it's still the last one. */
  pickPane() {
    const claudes = panes().filter((each) => tabKey(each.tab) === this.tab && each.app === "claude-code");
    return claudes.find((each) => each.focused) ?? claudes.find((each) => each.terminal === this.terminal) ?? claudes[0];
  }

  refresh(cx) {
    if (window()?.visible === false || tabKey(focused()?.tab) !== this.tab) return;
    const pane = this.pickPane(), terminal = pane?.terminal;
    // Claude puts its task in the terminal's title, after a spinner.
    this.title = pane?.title.replace(/^[^\p{L}\p{N}]+/u, "") ?? "";
    if (terminal !== this.terminal) {
      this.terminal = terminal;
      this.collector = this.data = null;
      this.readAt = 0;
      const remote = terminal?.includes("/");
      if (terminal && !remote) this.collector = new Collector({ exec, home: home() });
      this.message = remote ? "This Claude runs on another machine, which isn't supported yet." : terminal ? "Loading…" : NO_CLAUDE;
      this.update(cx);
    }
    if (!this.collector || Date.now() - this.readAt < REFRESH_MS) return;
    this.readAt = Date.now();
    const { collector } = this;
    cx.spawn(async (cx) => {
      const data = await collector.collect(terminal);
      if (!data || collector !== this.collector) return; // Nothing new, or another Claude took over.
      if (data.session && data.session.id !== this.data?.session.id) {
        this.selected = "main";
        this.open.clear();
      }
      this.data = data.session ? data : null;
      this.message = data.state === "unreadable" ? "Can't read this session." : data.state === "none" ? NO_CLAUDE : null;
      this.update(cx);
    });
  }

  /** Redraws only when something on screen changes, because it redraws the whole window. */
  update(cx) {
    const view = this.data && this.describe(this.data);
    const key = JSON.stringify([this.message, view]);
    if (key === this.key) return;
    this.key = key;
    this.view = view;
    cx.notify();
  }

  /** Everything the panel writes, as text. */
  describe(data) {
    const root = buildTree(data, Date.now()), all = flat(root), byId = new Map(all.map((node) => [node.id, node]));
    root.task = this.title;
    const box = (node) => {
      const name = agentName(node.type);
      return { name, initials: initials(name), family: modelOf(node.model).family, task: node.task, status: node.status, text: statusText(node) };
    };
    const draw = (node) => ({ id: node.id, caller: node.caller, folded: node.folded, ...(node.folded ? {} : box(node)), children: node.children.map(draw) });

    const node = byId.get(this.selected) ?? root;
    const spent = Object.values((node === root ? data.main : data.agents.find((agent) => agent.id === node.id)).models);
    const sum = (...kinds) => tokens(spent.reduce((total, model) => total + kinds.reduce((part, kind) => part + model[kind], 0), 0));
    const count = (status) => all.filter((each) => each !== root && each.status === status).length;
    return {
      tree: draw(foldTree(root, this.open)),
      counts: ["working", "quiet", "done", "stopped"].filter(count).map((status) => `${count(status)} ${status}`).join(", "),
      selected: {
        id: node.id, name: agentName(node.type), task: node.task,
        facts: [
          node === root ? "Main session" : `Called by ${agentName(byId.get(node.caller).type)}`,
          modelOf(node.model).name,
          `${sum("output")} tokens out`, `${sum("input")} in`, `${sum("cacheRead", "cacheWrite")} cache`,
          statusText({ ...node, tool: null }),
          node.tool && (node.status === "working" || node.status === "quiet") && `Now: ${toolText(node.tool)}`,
        ].filter(Boolean),
      },
      usage: usageByModel(data).map(({ model, output, agents }) => ({
        ...modelLabel(model), output, agents: agents.map((agent) => ({ id: agent.id, name: agentName(agent.type), output: agent.output })),
      })),
    };
  }

  click(node, cx) {
    if (node.folded) this.open.add(node.caller);
    else this.selected = node.id;
    this.update(cx);
  }

  foldDone(cx) {
    this.open.clear();
    this.update(cx);
  }

  render() {
    if (this.overlay) return div();
    const t = theme(), { view, size } = this, short = size?.height < SHORT;
    const root = v_flex().id("subagents").size_full().min_h(0).overflow_hidden().bg(t.surface).text_color(t.foreground).text_size(13)
      .on_size_change(({ width, height }, cx) => {
        const { zoom } = settings(); // Sizes are in window pixels.
        this.size = { width: width / zoom, height: height / zoom };
        cx.notify();
      });
    if (!view || !size) return root.child(div().p(16).text_color(t.dim).child(this.message ?? ""));
    return root
      .child(h_flex().h(36).flex_none().px(12).gap(12).items_center()
        .child(div().flex_none().font_medium().child("Agents"))
        .child(div().flex_1().min_w(0).truncate().text_right().text_size(12).text_color(t.muted).child(view.counts || "No subagents yet"))
        .when(this.open.size > 0, (el) => el.child(div().id("fold-done").flex_none().px(8).py(2).rounded(5).text_size(12).cursor_pointer().bg(t.selected).hover((s) => s.bg(t.hover))
          .on_click((_event, cx) => this.foldDone(cx)).child("Fold done"))))
      .child(v_flex().id("subagents-body").flex_1().min_h(0).when(short, (el) => el.overflow_y_scrollbar())
        .child(chart(view, size.width, t, !short, (node, cx) => this.click(node, cx)))
        .child(details(view.selected, t))
        .child(usage(view.usage, size.width, t)));
  }
}
