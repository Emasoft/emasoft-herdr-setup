// Draws the real panel with stand-ins for Herdr's modules, which this file exports itself. They only remember what was
// called on each element, so this checks what is drawn and what a click does, not how it looks.
import assert from "node:assert/strict";
import module from "node:module";
import { before, beforeEach, describe, mock, test } from "node:test";
import { FILE, INSTALL } from "../mods/subagents/limits.js";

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
let saved, zoom, claude, now, limitsFile, reads, visible, tabInFront;
const open = new Set(); // The panels on screen.
const redrawAll = () => { for (const panel of open) panel.dirty = true; };
export const checking = () => false, closeOverlay = () => {}, run = () => {}, home = () => "/home/me", props = () => ({ tab: "s1" });
export const exec = () => assert.fail("nothing runs a command here");
export const focused = () => ({ tab: tabInFront }), window = () => ({ visible }), settings = () => ({ zoom });
export const panes = () => (claude ? [{ tab: "s1", app: "claude-code", terminal: "t1", title: "✳ Add export", focused: true }] : []);
export const theme = () => new Proxy({}, { get: (_, color) => color });
export const shared = (key) => saved[key];
/** Like Herdr's: null without a file, and it rejects one it can't read. */
export const readTextFile = async (path) => { reads.push(path); if (limitsFile instanceof Error) throw limitsFile; return limitsFile; };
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
    Object.assign(this, { width, height, above, below, data: session(), timers: [], later: [], copied: [], jobs: [], collects: 0, told: {}, wholes: [], dirty: true });
    this.cx = { notify: () => { this.dirty = true; }, spawn: (job) => this.jobs.push(job), write_to_clipboard: (text) => this.copied.push(text),
      timer: { every: (_ms, job) => this.timers.push(job), after: (_ms, job) => this.later.push(job) } };
    this.view = new Subagents();
    this.view.init({}, this.cx);
    if (claude) this.view.session.collector = { collect: async () => { this.collects++; return this.data; } };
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
  async read(ms = 2500) {
    now += ms;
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
    [saved, zoom, claude, now, limitsFile, reads, visible, tabInFront] = [{}, 1, true, START, null, [], true, "s1"];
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

  const MINUTE = 60e3, HOUR = 60 * MINUTE;
  const reading = (used = 62) => JSON.stringify({ v: 1, readAt: START - 100e3, fiveHour: { usedPct: used, resetsAt: START + 2 * HOUR }, sevenDay: { usedPct: 41, resetsAt: START + 50 * HOUR } });
  const has = (one, words) => text(one.root).includes(words);

  test("the plan limits follow their file, with or without a session", async () => {
    for (claude of [true, false]) {
      limitsFile = null;
      const one = await panel();
      const next = async (value) => { limitsFile = value; (await one.read()).draw(); };
      assert.ok(has(one, "Run this in a terminal"));
      assert.deepEqual([...new Set(reads)], [`/home/me/${FILE}`]);
      await next(reading());
      assert.ok(has(one, "62% used") && has(one, "Resets in 2d 2h") && !has(one, "Run this"));
      await next(reading(95));
      assert.ok(has(one, "95% used") && has(one, "Nearly used up, 5% remaining"));
      await next(new Error("too large"));
      assert.ok(has(one, "Can't read the plan limits") && !has(one, "% used"));
      await next(null);
      assert.ok(has(one, "Run this in a terminal"), "after an uninstall");
    }
  });

  test("the plan limits are read only while they can be seen", async () => {
    const one = await panel();
    const readsIn = async () => { reads = []; await one.read(); return reads.length; };
    assert.equal(await readsIn(), 1);
    visible = false;
    assert.equal(await readsIn(), 0, "a hidden window");
    [visible, tabInFront] = [true, "s2"];
    assert.equal(await readsIn(), 0, "another tab");
    tabInFront = "s1";
    one.click("settings");
    one.click("switch-limits");
    assert.equal(await readsIn(), 0, "switched off");
    one.click("switch-limits");
    assert.equal(await readsIn(), 1);
  });

  test("the files are read every 2 seconds, also after the clock goes back", async () => {
    const one = await panel();
    const readsIn = async (seconds) => { [reads, one.collects] = [[], 0]; for (let i = 0; i < seconds * 2; i++) await one.read(500); return [reads.length, one.collects]; };
    await readsIn(2);
    assert.deepEqual(await readsIn(10), [5, 5]);
    now -= HOUR;
    assert.deepEqual(await readsIn(10), [5, 5]);
  });

  test("a slow read of the plan limits is the only one", async () => {
    const one = await panel();
    let answer;
    [reads, limitsFile] = [[], new Promise((done) => { answer = done; })];
    const slow = [];
    for (let i = 0; i < 5; i++) {
      slow.push(one.read());
      await new Promise((done) => setImmediate(done));
    }
    assert.equal(reads.length, 1);
    answer(reading());
    await Promise.all(slow);
    one.draw();
    assert.ok(has(one, "62% used"));
    [limitsFile, reads] = [new Error("too large"), []];
    for (let i = 0; i < 2; i++) await one.read();
    assert.equal(reads.length, 2, "one that fails doesn't stop the next");
  });

  test("while Claude is idle, the plan limits redraw once a minute", async () => {
    limitsFile = reading();
    for (claude of [true, false]) {
      now = START;
      const one = await panel();
      one.data = { state: "empty", session: { id: "s", startedAt: START - 100e3, status: "idle" }, main: about, agents: [] };
      (await one.read()).draw();
      const start = now;
      let redraws = 0;
      while (now < start + 10 * MINUTE) {
        await one.read(500);
        if (one.dirty) redraws++;
        one.draw();
      }
      assert.equal(redraws, 10);
      assert.ok(has(one, "Updated 11m ago") && has(one, "Resets in 1h 50m"));
    }
  });

  test("Copy puts the install command on the clipboard", async () => {
    for (const width of [280, 900]) {
      const one = await panel({ width });
      one.click("copy-install");
      assert.deepEqual(one.copied, [INSTALL]);
      assert.equal(text(find(one.root, "copy-install")), "Copied");
      for (const job of one.later) job(one.cx);
      one.draw();
      assert.equal(text(find(one.root, "copy-install")), "Copy");
    }
  });

  test("a second click on Copy keeps Copied for its own time", async () => {
    const one = await panel(), label = () => text(find(one.draw().root, "copy-install"));
    one.click("copy-install");
    one.click("copy-install");
    const [first, second] = one.later;
    first(one.cx);
    assert.equal(label(), "Copied");
    second(one.cx);
    assert.equal(label(), "Copy");
  });

  test("a window that has reset shows no percentage, on screen or to a screen reader", async () => {
    const CHECK = "If this doesn't change, check that the plugin is on.", bar = (one, name) => find(one.root, `limit-${name}`);
    limitsFile = JSON.stringify({ v: 1, readAt: START - 5 * HOUR, fiveHour: { usedPct: 80, resetsAt: START - 20 * MINUTE }, sevenDay: { usedPct: 41, resetsAt: START + 50 * HOUR } });
    const one = await panel(), said = "Reset 20m ago. New numbers after Claude's next reply.";
    assert.equal(bar(one, "5-hour window").calls.accessibility_label[0], `5-hour window: ${said}`);
    assert.deepEqual(bar(one, "5-hour window").kids, [], "an empty bar");
    assert.ok(has(one, said) && has(one, "41% used") && !has(one, CHECK));
    assert.equal(text(one.root).match(/% used/g).length, 1);
    assert.ok(!/null|undefined|NaN/.test(text(one.root)));
    limitsFile = JSON.stringify({ v: 1, readAt: START - 9 * 24 * HOUR, fiveHour: null, sevenDay: { usedPct: 41, resetsAt: START - 50 * HOUR } });
    (await one.read()).draw();
    assert.ok(has(one, CHECK), "with a bar");
    limitsFile = JSON.stringify({ v: 1, readAt: START - 9 * 24 * HOUR, fiveHour: null, sevenDay: { usedPct: 41, resetsAt: null } });
    (await one.read()).draw();
    assert.ok(has(one, CHECK) && !bar(one, "Weekly"), "without any");
  });

  test("in a narrow panel, the plan limits use its full width", async () => {
    const parent = (one, child) => all(one.root).find(({ kids }) => kids.includes(child));
    // The Copy button goes below the command.
    for (const [width, beside] of [[280, false], [339, false], [340, true], [900, true]]) {
      const one = await panel({ width }), button = find(one.root, "copy-install"), box = parent(one, button), [command] = box.kids;
      assert.deepEqual(["items_start" in box.calls, "flex_1" in command.calls, "w_full" in command.calls], [beside, beside, !beside], `Copy at ${width}`);
    }
    // The line below a bar starts where the bar does only if it fits there.
    limitsFile = reading();
    for (const [width, inset] of [[280, false], [503, false], [504, true], [900, true]]) {
      const one = await panel({ width }), [, line] = parent(one, parent(one, find(one.root, "limit-Weekly"))).kids;
      assert.match(text(line), /^59% remaining/);
      assert.deepEqual(["pl" in line.calls, "pr" in line.calls], [inset, inset], `the line at ${width}`);
    }
  });

  test("the height of the plan limits counts for what scrolls, wherever they are", async () => {
    for (limitsFile of [null, reading()]) for (const order of ORDERS) {
      saved["subagents.sections"] = order.map((id) => ({ id, on: true }));
      const one = await panel(), part = order.indexOf("limits") < order.indexOf("agents") ? "above" : "below";
      assert.ok(find(find(one.root, part), limitsFile ? "limit-Weekly" : "copy-install"), `${part} in ${order}`);
    }
  });

  test("a bar says its percentage to a screen reader, and warns in another color", async () => {
    limitsFile = reading(94);
    const one = await panel(), seen = (id) => { const { calls, kids } = find(one.root, id); return [calls.role[0], calls.accessibility_label[0], kids[0].calls.w[0], kids[0].calls.bg[0]]; };
    assert.deepEqual(seen("limit-5-hour window"), ["meter", "5-hour window: 94% used", "94%", "blocked"]);
    assert.deepEqual(seen("limit-Weekly"), ["meter", "Weekly: 41% used", "41%", "muted"]);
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
