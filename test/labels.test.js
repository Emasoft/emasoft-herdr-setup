import assert from "node:assert/strict";
import test from "node:test";
import { agentName, duration, initials, modelLabel, statusText, tokens, toolText } from "../mods/subagents/labels.js";

test("agent types get a short name and two initials", () => {
  const label = (type) => [agentName(type), initials(agentName(type))];
  assert.deepEqual(label("main"), ["Claude", "CL"]);
  assert.deepEqual(label("bc-agent-go-dev:go"), ["Go", "GO"]);
  assert.deepEqual(label("general-purpose"), ["General purpose", "GP"]);
  assert.deepEqual(label("Explore"), ["Explore", "EX"]);
  assert.deepEqual(label("bc-agent-qa:qa"), ["QA", "QA"]);
  assert.deepEqual(label("bc-agent-nextjs-dev:nextjs"), ["Next.js", "NE"]);
  assert.deepEqual(label("bc-agent-dotnet-dev:dotnet"), [".NET", "NE"]);
  assert.deepEqual(label("bc-agent-tech-writer:writer-blog"), ["Writer blog", "WB"]);
  assert.deepEqual(label("claude"), ["Claude agent", "CA"]);
  assert.deepEqual(label("x"), ["X", "X"]);
});

test("odd agent types still get something to show", () => {
  assert.equal(agentName("plugin:"), "plugin:");
  // Names that every JavaScript object has.
  assert.deepEqual(["constructor", "__proto__", "x:toString", "hasOwnProperty"].map(agentName), ["Constructor", "Proto", "ToString", "HasOwnProperty"]);
  assert.deepEqual(modelLabel("constructor"), { name: "constructor", family: null });
  assert.deepEqual(modelLabel("claude-constructor-1"), { name: "Constructor 1", family: "constructor" });
  assert.equal(initials("--"), "?");
  assert.equal(initials("ñandú"), "ÑA");
  assert.equal(agentName("<b>x</b>"), "<b>x</b>");
});

test("models get friendly names, and unknown ones keep theirs", () => {
  const name = (id) => modelLabel(id).name;
  assert.deepEqual(modelLabel("claude-opus-5-5"), { name: "Opus 5.5", family: "opus" });
  assert.equal(name("claude-haiku-4-5-20251001"), "Haiku 4.5");
  assert.equal(name("claude-sonnet-4-20250514"), "Sonnet 4");
  assert.deepEqual(modelLabel("claude-3-5-sonnet-20241022"), { name: "Sonnet 3.5", family: "sonnet" });
  assert.deepEqual(modelLabel("gpt-oss:120b"), { name: "gpt-oss:120b", family: null });
  assert.deepEqual(modelLabel("claude-opus-5-5[1m]"), { name: "claude-opus-5-5[1m]", family: null });
});

test("times", () => {
  assert.deepEqual([0, 42e3, 60e3, 630e3, 3600e3, 7500e3].map((ms) => duration(ms)), ["0s", "42s", "1m", "10m", "1h", "2h 5m"]);
  assert.deepEqual([42e3, 60e3, 630e3, 7500e3].map((ms) => duration(ms, true)), ["42s", "1m", "10m 30s", "2h 5m"]);
});

test("token counts", () => {
  assert.deepEqual([0, 999, 1000, 11234, 99949, 99950, 340400, 999499, 999500, 2140000, 123456789].map(tokens),
    ["0", "999", "1.0k", "11.2k", "99.9k", "100k", "340k", "999k", "1.0M", "2.1M", "123M"]);
});

test("status lines", () => {
  const tool = { name: "Edit", file: "main.go" };
  assert.equal(statusText({ id: "a", status: "working", ms: 125e3, tool }), "Working 2m · Edit main.go");
  assert.equal(statusText({ id: "a", status: "quiet", ms: 420e3, tool: null }), "Quiet 7m");
  assert.equal(statusText({ id: "a", status: "done", ms: 56e3, tool }), "Done in 56s");
  assert.equal(statusText({ id: "a", status: "stopped", ms: 90e3, tool }), "Stopped after 1m 30s");
  assert.equal(statusText({ id: "main", status: "idle", ms: 9e9, tool }), "Idle");
  assert.equal(statusText({ id: "main", status: "working", ms: 9e9, tool: null }), "Working");
});

test("tools", () => {
  assert.equal(toolText({ name: "mcp__bc-board__get_story", file: null }), "bc-board: get_story");
  assert.equal(toolText({ name: "Bash", file: null }), "Bash");
});
