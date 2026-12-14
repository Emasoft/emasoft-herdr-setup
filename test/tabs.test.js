import assert from "node:assert/strict";
import test from "node:test";
import { findClaude, findTab, toggleSteps } from "../mods/subagents/tabs.js";

const claude = (tab, terminal, fields) => ({ tab, terminal, pane: `p-${terminal}`, app: "claude-code", focused: false, ...fields });
const shell = (tab, terminal, fields) => claude(tab, terminal, { app: null, ...fields });
const mod = (tab, name, fields) => ({ tab, mod: name, terminal: null, pane: `p-${name}-${tab}`, focused: false, ...fields });

test("a tab is never taken for another machine's tab with the same short id", () => {
  const here = claude("t1", "t5"), there = claude("vps/t1", "vps/t5");
  for (const panes of [[here, there], [there, here]]) {
    assert.equal(findTab("t1", panes), "t1");
    assert.equal(findTab("vps/t1", panes), "vps/t1");
    assert.equal(findClaude("t1", panes), here);
    assert.equal(findClaude("vps/t1", panes), there);
  }
  assert.equal(findTab("t1", [there]), undefined, "a local tab doesn't become a remote one");
  assert.equal(findTab("vps/t1", [here]), undefined, "nor the reverse");
  assert.equal(findClaude(undefined, [here, there]), undefined);
  assert.equal(findTab(undefined, [here]), undefined);
});

test("a remote tab is found after its machine is renamed, unless two could be it", () => {
  assert.equal(findTab("vps/t1", [claude("server/t1", "server/t5"), claude("t1", "t5")]), "server/t1");
  assert.equal(findTab("vps/t1", [claude("server/t1", "server/t5"), claude("other/t1", "other/t5")]), undefined);
});

test("the Claude with the keyboard, then the last one shown, then the first", () => {
  const panes = (focused) => [claude("t1", "t5"), claude("t1", "t6"), shell("t1", "t7"), claude("t2", "t8", { focused: true }), mod("t1", "subagents")]
    .map((each) => (each.terminal === focused ? { ...each, focused: true } : each));
  const pick = (focused, last) => findClaude("t1", panes(focused), last)?.terminal;
  assert.equal(pick("t6", "t5"), "t6");
  assert.equal(pick("none", "t6"), "t6");
  assert.equal(pick("t7", undefined), "t5");
  assert.equal(pick("none", "vps/t6"), "t5");
});

test("the toggle opens beside the terminal and gives the keyboard back", () => {
  const panes = [shell("t1", "t4"), claude("t1", "t5"), mod("t1", "md-viewer"), mod("vps/t1", "subagents"), mod("t2", "subagents")];
  const split = (pane, tab = "t1") => ["pane.split", { direction: "right", pane, mod: "subagents", props: { tab } }];
  assert.deepEqual(toggleSteps({ tab: "t1", pane: "p-t4" }, panes), [split("p-t4"), ["pane.focus", { pane: "p-t4" }]]);
  assert.deepEqual(toggleSteps({ tab: "t1", pane: "p-md-viewer-t1" }, panes), [split("p-t5"), ["pane.focus", { pane: "p-md-viewer-t1" }]], "from another mod, beside Claude");
  assert.deepEqual(toggleSteps({ tab: "t1", pane: null }, panes), [split("p-t5"), ["pane.focus", { pane: "p-t5" }]]);
  const remote = claude("vps/t3", "vps/t5");
  assert.deepEqual(toggleSteps({ tab: "vps/t3", pane: remote.pane }, [remote])[0], split(remote.pane, "vps/t3"), "the panel gets the full id");
  assert.deepEqual(toggleSteps(null, panes), []);
});

test("the toggle closes only the panel of this tab", () => {
  const panes = [mod("vps/t1", "subagents"), shell("t1", "t4"), claude("t1", "t5"), mod("t1", "subagents")];
  const close = ["pane.close", { pane: "p-subagents-t1" }];
  assert.deepEqual(toggleSteps({ tab: "t1", pane: "p-t4" }, panes), [close, ["pane.focus", { pane: "p-t4" }]]);
  assert.deepEqual(toggleSteps({ tab: "t1", pane: "p-subagents-t1" }, panes), [close, ["pane.focus", { pane: "p-t5" }]]);
});
