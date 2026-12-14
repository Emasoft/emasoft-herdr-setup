// The subagents of the Claude Code session in one tab. A pane gets props {tab}; opened as an overlay (mod.open), it
// only opens or closes that pane.
import { View, div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { checking, closeOverlay, exec, focused, home, panes, props, run, settings, theme, window } from "herdr";
import { usageBars } from "./bars.js";
import { chart, details } from "./chart.js";
import { Collector } from "./collect.js";
import { agentName, branchOf, initials, modelLabel, replyFacts, replyText, statusText, tokens, toolText } from "./labels.js";
import { buildTree, foldTree, usageByModel } from "./model.js";
import { Sessions } from "./session.js";
import { findClaude, findTab, toggleSteps } from "./tabs.js";
import { usage } from "./usage.js";

const REFRESH_MS = 2000;
const SHORT = 520; // Below this height everything scrolls together: the details and usage would leave the chart no room.

const flat = (node) => [node, ...node.children.flatMap(flat)];
const modelOf = (id) => (id ? modelLabel(id) : { name: "Model not known yet", family: null });

export default class Subagents extends View {
  init(_props, cx) {
    const { tab, overlay } = props() ?? {}; // init's own argument doesn't carry them.
    this.overlay = overlay;
    if (overlay) {
      for (const [command, args] of toggleSteps(focused(), panes())) run(command, args);
      closeOverlay(overlay);
      return;
    }
    this.tab = tab;
    this.sessions = new Sessions(() => new Collector({ exec, home: home() }));
    this.terminal = null; // Nothing looked up yet. Without a Claude it becomes undefined.
    this.session = { message: "Loading…" };
    if (checking()) return;
    this.refresh(cx);
    // Looks for another Claude more often than it reads files.
    cx.timer.every(500, (cx) => this.refresh(cx));
  }

  refresh(cx) {
    const all = panes(), tab = findTab(this.tab, all);
    if (window()?.visible === false || (tab && focused()?.tab !== tab)) return;
    // With the keyboard on this panel, it's still the last Claude shown.
    const pane = findClaude(tab, all, this.terminal), terminal = pane?.terminal;
    // Claude puts its task in the terminal's title, after a spinner.
    this.title = pane?.title.replace(/^[^\p{L}\p{N}]+/u, "") ?? "";
    this.sessions.prune(all);
    if (terminal !== this.terminal) {
      this.terminal = terminal;
      this.session = this.sessions.get(terminal);
      this.update(cx);
    }
    const { session } = this;
    if (!session.collector || Date.now() - session.readAt < REFRESH_MS) return;
    session.readAt = Date.now();
    cx.spawn(async (cx) => {
      const result = await session.collector.collect(terminal);
      if (!result) return; // Nothing new.
      session.take(result);
      if (session === this.session) this.update(cx);
    });
  }

  /** Redraws only when something on screen changes, because it redraws the whole window. */
  update(cx) {
    const { data, message } = this.session;
    const view = data && this.size ? this.describe(data) : null;
    const key = JSON.stringify([message, view, this.size]);
    if (key === this.key) return;
    this.key = key;
    this.view = view;
    cx.notify();
  }

  /** Everything the panel draws, with numbers as the text or whole pixels they become. */
  describe(data) {
    const now = Date.now(), root = buildTree(data, now), all = flat(root), byId = new Map(all.map((node) => [node.id, node]));
    root.task = this.title;
    const box = (node) => {
      const name = agentName(node.type);
      return { name, initials: initials(name), family: modelOf(node.model).family, task: node.task, status: node.status, text: statusText(node),
        reply: replyText(node), branch: branchOf(node) };
    };
    const draw = (node) => ({ id: node.id, caller: node.caller, folded: node.folded, ...(node.folded ? {} : box(node)), children: node.children.map(draw) });

    const node = byId.get(this.session.selected) ?? root;
    const spent = Object.values((node === root ? data.main : data.agents.find((agent) => agent.id === node.id)).models);
    const sum = (...kinds) => tokens(spent.reduce((total, model) => total + kinds.reduce((part, kind) => part + model[kind], 0), 0));
    const count = (status) => all.filter((each) => each !== root && each.status === status).length;
    return {
      tree: draw(foldTree(root, now, this.session.open)),
      counts: ["working", "quiet", "done", "stopped"].filter(count).map((status) => `${count(status)} ${status}`).join(", "),
      selected: {
        id: node.id, name: agentName(node.type), task: node.task,
        facts: [
          node === root ? "Main session" : `Called by ${agentName(byId.get(node.caller).type)}`,
          modelOf(node.model).name,
          ...replyFacts(node),
          `${sum("output")} tokens out`, `${sum("input")} in`, `${sum("cacheRead", "cacheWrite")} cache`,
          statusText({ ...node, tool: null }),
          node.tool && (node.status === "working" || node.status === "quiet") && `Now: ${toolText(node.tool)}`,
        ].filter(Boolean),
      },
      usage: usageBars(usageByModel(data).map(({ model, output, agents }) => ({
        ...modelLabel(model), output, agents: agents.map((agent) => ({ id: agent.id, name: agentName(agent.type), output: agent.output })),
      })), this.size.width),
    };
  }

  click(node, cx) {
    if (node.folded) this.session.open.add(node.caller);
    else this.session.selected = node.id;
    this.update(cx);
  }

  foldDone(cx) {
    this.session.open.clear();
    this.update(cx);
  }

  render() {
    if (this.overlay) return div();
    const t = theme(), { view, size } = this, short = size?.height < SHORT;
    const root = v_flex().id("subagents").size_full().min_h(0).overflow_hidden().bg(t.surface).text_color(t.foreground).text_size(13)
      .on_size_change(({ width, height }, cx) => {
        const { zoom } = settings(); // Sizes are in window pixels.
        this.size = { width: width / zoom, height: height / zoom };
        this.update(cx);
      });
    if (!view) return root.child(div().p(16).text_color(t.dim).child(this.session.message ?? ""));
    return root
      .child(h_flex().h(36).flex_none().px(12).gap(12).items_center()
        .child(div().flex_none().font_medium().child("Agents"))
        .child(div().flex_1().min_w(0).truncate().text_right().text_size(12).text_color(t.muted).child(view.counts || "No subagents yet"))
        .when(this.session.open.size > 0, (el) => el.child(div().id("fold-done").flex_none().px(8).py(2).rounded(5).text_size(12).cursor_pointer().bg(t.selected).hover((s) => s.bg(t.hover))
          .on_click((_event, cx) => this.foldDone(cx)).child("Fold done"))))
      .child(v_flex().id("subagents-body").flex_1().min_h(0).when(short, (el) => el.overflow_y_scrollbar())
        .child(chart(view, size.width, t, !short, (node, cx) => this.click(node, cx)))
        .child(details(view.selected, t))
        .child(usage(view.usage, t)));
  }
}
