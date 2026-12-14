// Draws the real panel with stand-ins for Herdr's modules, which this file exports itself. They only remember what was
// called on each element, so this checks what is drawn and what a click does, not how it looks.
import assert from "node:assert/strict";
import module from "node:module";
import { before, beforeEach, describe, mock, test } from "node:test";

const HERDR = ["gpui-kit", "gpui-base", "herdr"];
module.registerHooks?.({ resolve: (name, context, next) => (HERDR.includes(name) ? { url: import.meta.url, shortCircuit: true } : next(name, context)) });

// gpui-kit and gpui-base. An element keeps the last arguments of every call.
function element(path) {
  const node = { path, calls: {}, kids: [] };
  const add = (kids) => { for (const kid of kids) { assert.ok(kid != null, "nothing empty is drawn"); node.kids.push(kid.node ?? kid); } };
  const self = new Proxy({}, { get: (_, name) => {
    if (name === "node") return node;
    return (...args) => {
      if (name === "when") { if (args[0]) args[1](self); }
      else if (name === "child") add(args);
      else if (name === "children") add(args[0]);
      else node.calls[name] = args;
      return self;
    };
  } });
  return self;
}
export class View {}
export const div = () => element(), h_flex = div, v_flex = div, svg = element;
export const PathBuilder = { stroke: div };
globalThis.window = { paint_path: div };

// herdr
let saved, zoom, claude, now;
const open = new Set(); // The panels on screen.
const redrawAll = () => { for (const panel of open) panel.dirty = true; };
export const checking = () => false, closeOverlay = () => {}, run = () => {}, home = () => "/home/me", props = () => ({ tab: "s1" });
export const exec = () => assert.fail("nothing runs a command here");
export const focused = () => ({ tab: "s1" }), window = () => ({ visible: true }), settings = () => ({ zoom });
export const panes = () => (claude ? [{ tab: "s1", app: "claude-code", terminal: "t1", title: "✳ Add export", focused: true }] : []);
export const theme = () => new Proxy({}, { get: (_, color) => color });
export const shared = (key) => saved[key];
export const setShared = (key, value) => { saved[key] = JSON.parse(JSON.stringify(value)); redrawAll(); };
const setZoom = (value) => { zoom = value; redrawAll(); };

const START = Date.parse("2026-01-01T10:00:00Z");
const BRANCH = "feat/a-branch-name-much-longer-than-a-box-is-wide";
const reply = { model: "claude-opus-5-5", effort: "high", context: 129000 };
const about = { first: START - 90e3, last: START, models: { "claude-opus-5-5": { input: 1, output: 5000, cacheRead: 1, cacheWrite: 1 } }, tool: null, reply, compacted: false, branch: "main" };
const agent = (id) => ({ ...about, id, type: "general-purpose", task: "", parent: null, finished: false, stopped: false, worktree: null });
const session = () => ({ state: "ok", session: { id: "s", startedAt: START - 100e3, status: "busy" }, main: about,
  agents: [{ ...agent("a1"), branch: BRANCH, worktree: BRANCH }, agent("a2"), agent("a3")] });

const all = (node) => (node.kids ? [node, ...node.kids.flatMap(all)] : []);
const text = (node) => (node.kids ? node.kids.map(text).join("") : String(node));
const find = (node, id) => all(node).find((each) => each.calls.id?.[0] === id);

let Subagents;

/** A panel in a window of this size, in window pixels. `above` and `below` are the heights of what is around the chart, before zoom. */
class Panel {
  constructor({ width = 500, height = 900, above = 36, below = 90 } = {}) {
    Object.assign(this, { width, height, above, below, data: session(), timers: [], jobs: [], told: {}, wholes: [], dirty: true });
    this.cx = { notify: () => { this.dirty = true; }, spawn: (job) => this.jobs.push(job), timer: { every: (_ms, job) => this.timers.push(job) } };
    this.view = new Subagents();
    this.view.init({}, this.cx);
    if (claude) this.view.session.collector = { collect: async () => this.data };
    open.add(this);
  }

  /** Draws until nothing asks for more. Like Herdr, it reports a size when it changes in window pixels. */
  draw() {
    for (let frames = 0; this.dirty; frames++) {
      assert.ok(frames < 10, "it stops drawing");
      this.dirty = false;
      this.root = this.view.render(this.cx).node;
      const body = find(this.root, "subagents-body");
      if (body) this.wholes.push("overflow_y_scrollbar" in body.calls);
      for (const [id, height] of [["subagents", this.height], ["above", this.above * zoom], ["below", this.below * zoom]]) {
        const node = find(this.root, id);
        if (!node || this.told[id] === height) continue;
        this.told[id] = height;
        node.calls.on_size_change[0]({ width: this.width, height }, this.cx);
      }
    }
    return this;
  }

  /** Lets the panel read the session again. */
  async read() {
    now += 2500;
    for (const job of this.timers) job(this.cx);
    for (const job of this.jobs.splice(0)) await job(this.cx);
    return this;
  }

  click(id) {
    find(this.root, id).calls.on_click[0]({}, this.cx);
    for (const panel of open) panel.draw();
  }

  /** What is on screen, from top to bottom: headings, and the parts of the Agents section below its own. */
  get parts() {
    return all(this.root).flatMap((each) => {
      if (each.calls.font_medium) return [text(each)];
      if (each.calls.id?.[0] === "box-main") return ["chart"];
      return each.kids.includes("Main session") ? ["details"] : each.kids.filter((kid) => /^All sections are off/.test(kid));
    });
  }

  get whole() { return this.wholes.at(-1); }
}
const panel = async (options) => (await new Panel(options).draw().read()).draw();

const NAMES = { agents: "Agents", limits: "Plan limits", usage: "Model usage" };
const ORDERS = [["agents", "limits", "usage"], ["agents", "usage", "limits"], ["limits", "agents", "usage"], ["limits", "usage", "agents"], ["usage", "agents", "limits"], ["usage", "limits", "agents"]];
const savedOrder = () => saved["subagents.sections"].map(({ id }) => id);

describe("the panel", { skip: !module.registerHooks && "needs Node 22.15 or newer" }, () => {
  before(async () => {
    mock.method(Date, "now", () => now);
    Subagents = (await import("../mods/subagents/main.js")).default;
  });
  beforeEach(() => {
    [saved, zoom, claude, now] = [{}, 1, true, START];
    open.clear();
  });

  test("a setting is saved, and shows in every panel", async () => {
    const one = await panel(), two = await panel({ width: 900 });
    one.click("settings");
    one.click("switch-limits");
    assert.deepEqual(saved["subagents.sections"], [{ id: "agents", on: true }, { id: "limits", on: false }, { id: "usage", on: true }]);
    assert.deepEqual(one.parts, ["Sections", "Agents", "chart", "details", "Model usage"]);
    assert.deepEqual(two.parts, ["Agents", "chart", "details", "Model usage"], "its own settings stay closed");
    assert.deepEqual((await panel()).parts, two.parts, "a new panel");
    one.click("reset-sections");
    assert.deepEqual(two.parts, ["Agents", "chart", "details", "Plan limits", "Model usage"]);
  });

  test("the sections that are on, in order, and one settings button at the top", async () => {
    for (claude of [true, false]) for (const order of ORDERS) for (let on = 0; on < 8; on++) {
      saved["subagents.sections"] = order.map((id, i) => ({ id, on: Boolean(on & (1 << i)) }));
      const one = await panel(), shown = order.filter((_, i) => on & (1 << i));
      const expected = shown.flatMap((id) => [NAMES[id], ...(id === "agents" && claude ? ["chart", "details"] : [])]);
      const check = (parts) => {
        assert.deepEqual(one.parts, parts);
        assert.equal(all(one.root).filter((each) => each.calls.id?.[0] === "settings").length, 1);
        assert.ok(find(all(one.root).find((each) => each.calls.h?.[0] === 36), "settings"), "in the first line");
      };
      check(shown.length ? expected : ["All sections are off. Turn one on in settings."]);
      one.click("settings");
      check(["Sections", ...expected, ...(shown.length ? [] : ["All sections are off. Turn one on in settings."])]);
    }
  });

  test("the arrows move a section the way they point", async () => {
    const one = await panel();
    one.click("settings");
    assert.equal(find(one.root, "up-agents"), undefined, "already first");
    assert.equal(find(one.root, "down-usage"), undefined, "already last");
    one.click("down-agents");
    assert.deepEqual(savedOrder(), ["limits", "agents", "usage"]);
    one.click("up-usage");
    assert.deepEqual(savedOrder(), ["limits", "usage", "agents"]);
    for (const way of ["up", "down"]) {
      const { calls, kids } = find(one.root, `${way}-usage`);
      assert.deepEqual([calls.accessibility_label[0], kids[0].path], [`Move Model usage ${way}`, `mods/subagents/${way}.svg`]);
    }
  });

  test("redraws for news only", async () => {
    const one = await panel();
    one.data = session(); // The same again.
    await one.read();
    assert.equal(one.dirty, false);
    one.data.agents[1].tool = { name: "Bash", file: null };
    await one.read();
    assert.equal(one.dirty, true);
  });

  test("the whole panel scrolls when the chart has no room, and goes back once it has some to spare", async () => {
    const one = await panel({ height: 500, above: 100, below: 200 });
    const measure = (below) => {
      Object.assign(one, { below, dirty: true });
      one.draw();
      assert.equal(Boolean(find(one.root, "subagents-chart")), !one.whole, "only one of the two scrolls");
      return one.whole;
    };
    assert.equal(one.whole, false);
    assert.deepEqual([201, 182, 161, 160, 182, 200, 201].map(measure), [true, true, true, false, false, false, true]);
    one.click("settings");
    one.click("switch-agents");
    assert.equal(one.whole, true, "without a chart");
    assert.equal(measure(190), true);
    one.click("switch-agents");
    assert.equal(one.whole, false, "a chart that is back starts over");
  });

  test("a new zoom counts at once, in a window that keeps its size", async () => {
    const one = await panel({ width: 720, height: 720, above: 100, below: 200 });
    const right = () => Math.max(...all(one.root).filter((each) => each.calls.id?.[0].startsWith("box-")).map(({ calls }) => calls.left[0] + calls.w[0]));
    assert.equal(one.whole, false);
    assert.ok(right() > 480);
    for (const [value, width, whole] of [[1.5, 480, true], [1, 720, false], [1.3, 553, false]]) {
      one.wholes = [];
      setZoom(value);
      one.draw();
      assert.ok(right() <= width - 12, `${right()} at ${value}`);
      // 180 px are left for the chart at 1.5, 420 at 1 and 253 at 1.3.
      assert.deepEqual([...new Set(one.wholes)], [whole], "in every frame");
    }
  });

  test("a long branch is cut before its worktree mark, and a model before its context", async () => {
    const one = await panel();
    one.click("box-a1");
    const uncut = (end) => all(one.root).filter(({ kids }) => kids.length === 2 && text(kids[1]) === end).map(({ kids: [start, last] }) => {
      assert.ok(start.calls.truncate && start.calls.min_w?.[0] === 0, "the start gives way");
      assert.ok(last.calls.flex_none && !last.calls.truncate, "the end doesn't");
      return text(start);
    });
    assert.deepEqual(uncut(" · worktree"), [BRANCH, BRANCH], "in the box and in the details");
    assert.deepEqual(uncut(" · CTX 129k"), Array(4).fill("Opus 5.5 · high"));
  });

  test("a screen reader hears what the controls without text are", async () => {
    const one = await panel();
    one.click("settings");
    const heard = (id) => { const { calls } = find(one.root, id); return [calls.role?.[0], calls.accessibility_label[0]]; };
    assert.deepEqual(["settings", "down-agents", "switch-agents"].map(heard), [["button", "Panel settings"], ["button", "Move Agents down"], ["switch", "Agents: on"]]);
    one.click("switch-agents");
    assert.deepEqual(heard("switch-agents"), ["switch", "Agents: off"]);
  });
});
