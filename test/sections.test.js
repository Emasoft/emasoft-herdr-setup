import assert from "node:assert/strict";
import test from "node:test";
import { NAMES, isDefault, moveSection, readSections, resetSections, switchSection } from "../mods/subagents/sections.js";

const DEFAULT = ["agents", "limits", "usage"].map((id) => ({ id, on: true }));
const ids = (list) => list.map((each) => each.id).join(" ");
const off = (list) => list.filter((each) => !each.on).map((each) => each.id).join(" ");

test("nothing saved, or something damaged, gives the default", () => {
  for (const saved of [undefined, null, {}, "agents", 3, true, [], [null, undefined, 1, "usage", [], {}, { id: null }, { id: 1 }, { id: ["agents"] }, { on: false }]]) {
    assert.deepEqual(readSections(saved), DEFAULT, JSON.stringify(saved));
  }
});

test("what was saved is kept", () => {
  const saved = [{ id: "usage", on: true }, { id: "agents", on: false }, { id: "limits", on: false }];
  assert.deepEqual(readSections(saved), saved);
  assert.deepEqual(readSections(JSON.parse(JSON.stringify(saved))), saved);
});

test("unknown sections are ignored, missing ones go last, and only the first of two counts", () => {
  const list = readSections([{ id: "usage", on: false, color: "red" }, { id: "older", on: true }, { id: "toString", on: true }, { id: "__proto__", on: true }, { id: "usage", on: true }]);
  assert.deepEqual(list, [{ id: "usage", on: false }, { id: "agents", on: true }, { id: "limits", on: true }]);
  assert.equal(off(readSections([{ id: "agents" }, { id: "limits", on: "no" }, { id: "usage", on: null }])), "");
});

test("sections move one place, and stop at the ends", () => {
  const list = readSections();
  assert.equal(ids(moveSection(list, "usage", -1)), "agents usage limits");
  assert.equal(ids(moveSection(list, "agents", 1)), "limits agents usage");
  assert.equal(moveSection(list, "agents", -1), list);
  assert.equal(moveSection(list, "usage", 1), list);
  assert.equal(moveSection(list, "older", 1), list);
  assert.deepEqual(list, DEFAULT);
});

test("a section keeps its place when it's switched off, and can move", () => {
  const list = switchSection(readSections(), "limits");
  assert.deepEqual([ids(list), off(list)], ["agents limits usage", "limits"]);
  const moved = moveSection(list, "limits", -1);
  assert.deepEqual([ids(moved), off(moved)], ["limits agents usage", "limits"]);
  assert.deepEqual(switchSection(list, "limits"), DEFAULT);
  assert.equal(off(Object.keys(NAMES).reduce(switchSection, readSections())), "agents limits usage");
});

test("reset gives the default, and the same list when it already was", () => {
  const list = readSections();
  assert.equal(resetSections(list), list);
  for (const changed of [switchSection(list, "usage"), moveSection(list, "usage", -1)]) {
    assert.equal(isDefault(changed), false);
    assert.deepEqual(resetSections(changed), DEFAULT);
  }
  assert.deepEqual(readSections(), DEFAULT);
});
