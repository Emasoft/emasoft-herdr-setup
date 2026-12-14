import assert from "node:assert/strict";
import test from "node:test";
import { place } from "../mods/subagents/place.js";

const WIDTHS = [280, 480, 720, 1200];
const node = (id, ...children) => ({ id, children });
const many = (count, prefix = "a") => Array.from({ length: count }, (_, i) => node(`${prefix}${i}`));
const deep = (levels) => (levels ? node(`d${levels}`, deep(levels - 1)) : node("d0"));
const TREES = {
  alone: node("main"),
  one: node("main", ...many(1)),
  three: node("main", ...many(3)),
  uneven: node("main", node("a", ...many(3, "b")), node("c"), node("d", node("e", ...many(2, "f")))),
  wide: node("main", ...many(40)),
  deep: node("main", deep(30), ...many(2)),
};

const count = (tree) => 1 + tree.children.reduce((sum, child) => sum + count(child), 0);
const overlap = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

for (const width of WIDTHS) {
  for (const [name, root] of Object.entries(TREES)) {
    test(`${name} at ${width} px`, () => {
      const { mode, boxes, lines, height, ...rest } = place(root, width);
      assert.equal(rest.width, width);
      assert.equal(boxes.length, count(root));
      assert.equal(lines.length, boxes.length - 1);
      for (const [i, box] of boxes.entries()) {
        assert.ok(box.x >= 0 && box.x + box.width <= width + 0.001, `${box.node.id} is inside the width`);
        assert.ok(box.y >= 0 && box.y + box.height <= height, `${box.node.id} is inside the height`);
        assert.ok(box.width >= (mode === "chart" ? 176 : 159.999), `${box.node.id} is wide enough`);
        for (const other of boxes.slice(i + 1)) assert.ok(!overlap(box, other), `${box.node.id} and ${other.node.id} don't overlap`);
      }
      const at = new Map(boxes.map((box) => [box.node.id, box]));
      for (const { from, to, x1, y1, x2, y2 } of lines) {
        const caller = at.get(from), agent = at.get(to);
        assert.ok(caller.node.children.includes(agent.node));
        assert.equal(y1, caller.y + caller.height);
        assert.ok(x1 >= caller.x && x1 <= caller.x + caller.width);
        assert.deepEqual([x2, y2], mode === "chart" ? [agent.x + agent.width / 2, agent.y] : [agent.x, agent.y + agent.height / 2]);
      }
    });
  }
}

test("a chart when every box fits at 176 px, a tree otherwise", () => {
  const modes = (root) => WIDTHS.map((width) => place(root, width).mode);
  assert.deepEqual(modes(TREES.alone), ["chart", "chart", "chart", "chart"]);
  assert.deepEqual(modes(TREES.three), ["tree", "tree", "chart", "chart"]);
  assert.deepEqual(modes(TREES.uneven), ["tree", "tree", "tree", "chart"]);
  assert.deepEqual(modes(TREES.wide), ["tree", "tree", "tree", "tree"]);
  const exact = 3 * 176 + 2 * 16 + 2 * 12;
  assert.equal(place(TREES.three, exact).mode, "chart");
  assert.equal(place(TREES.three, exact - 1).mode, "tree");
});

test("a caller is centered over its agents", () => {
  const { boxes } = place(TREES.three, 720);
  assert.ok(Math.abs(boxes[0].x - boxes[2].x) < 0.001);
});

test("no width yet", () => {
  for (const box of place(TREES.three, 0).boxes) assert.equal(box.width, 0);
});
