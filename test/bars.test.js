import assert from "node:assert/strict";
import test from "node:test";
import { usageBars } from "../mods/subagents/bars.js";

const model = (...outputs) => ({ name: "Opus 5.5", family: "opus", output: outputs.reduce((a, b) => a + b, 0), agents: outputs.map((output, i) => ({ id: `a${i}`, name: `Agent ${i}`, output })) });
const WIDTHS = [280, 480.5, 720, 1200];

test("parts are whole pixels and fill the longest bar", () => {
  for (const width of WIDTHS) {
    const { label, track, rows } = usageBars([model(33333, 33333, 33334), model(1000, 7)], width);
    assert.ok([label, track, ...rows.flatMap((row) => row.parts.map((part) => part.width))].every(Number.isInteger), `${width}`);
    assert.equal(rows[0].parts.reduce((sum, part) => sum + part.width, 0), track);
    assert.ok(rows[1].parts.every((part) => part.width >= 1));
  }
});

test("thin parts share one, and agents without output have none", () => {
  const [row] = usageBars([model(50000, 20, 10, 0)], 720).rows;
  assert.deepEqual(row.parts.map((part) => part.text), ["Agent 0: 50.0k", "2 more: 30"]);
  assert.equal(row.total, "50.0k");
  assert.deepEqual(usageBars([], 720).rows, []);
  assert.deepEqual(usageBars([model(0)], 720).rows[0].parts, []);
});

test("a few more tokens that don't show give the same result", () => {
  assert.deepEqual(usageBars([model(50000, 30000)], 720), usageBars([model(50004, 30003)], 720));
  assert.notDeepEqual(usageBars([model(50000, 30000)], 720), usageBars([model(50000, 31000)], 720));
});
