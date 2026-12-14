import assert from "node:assert/strict";
import test from "node:test";
import { foldTree } from "../mods/subagents/model.js";
import { drawOnce, place, scrollsWhole } from "../mods/subagents/place.js";

const WIDTHS = [280, 480, 720, 1200];
const node = (id, ...children) => ({ id, children });
const folded = (caller) => ({ ...node(`done:${caller}`), folded: 4 });
const many = (count, prefix = "a") => Array.from({ length: count }, (_, i) => node(`${prefix}${i}`));
const deep = (levels) => (levels ? node(`d${levels}`, deep(levels - 1)) : node("d0"));
const TREES = {
  alone: node("main"),
  one: node("main", ...many(1)),
  three: node("main", ...many(3)),
  uneven: node("main", node("a", ...many(3, "b")), node("c"), node("d", node("e", ...many(2, "f")))),
  wide: node("main", ...many(40)),
  fifty: node("main", ...many(49)),
  nested: node("main", ...many(2), node("b", ...many(5, "c")), ...many(4, "d")),
  nestedTwice: node("main", node("a", ...many(2, "b"), node("c", ...many(4, "d"))), ...many(4, "e")),
  deep: node("main", deep(30), ...many(2)),
  foldedAlone: node("main", folded("main")),
  foldedBeside: node("main", ...many(2), folded("main")),
  foldedInNewRow: node("main", ...many(3), folded("main")),
  foldedAmong: node("main", node("a", ...many(1, "b"), folded("a")), folded("x"), node("c", folded("c")), ...many(2, "d"), folded("main")),
};

// The low "done" box as the panel makes it, and the same agents once it's opened.
const finished = (id, ...children) => ({ ...node(id, ...children), status: "done", last: 0 });
const working = (id, ...children) => ({ ...node(id, ...children), status: "working" });
const session = working("main", finished("a"), finished("b", finished("b1")), working("c", finished("c1"), finished("c2"), working("c3")), finished("d"), working("e"));
TREES.closed = foldTree(session, 1e9);
TREES.opened = foldTree(session, 1e9, new Set(["main", "c"]));
TREES.halfOpened = foldTree(session, 1e9, new Set(["main"]));

// Always the same trees, so a failure can be repeated.
let seed = 1;
const random = (below) => (seed = (seed * 48271) % 2147483647) % below;
for (let i = 0; i < 60; i++) {
  const nodes = [node("main")];
  for (let count = 1 + random(25); count; count--) {
    const added = node(`n${count}`);
    nodes[random(3) ? 0 : random(nodes.length)].children.push(added);
    nodes.push(added);
  }
  for (const caller of nodes) if (!random(4)) caller.children.push(folded(caller.id));
  TREES[`random ${i}`] = nodes[0];
}

const count = (tree) => 1 + tree.children.reduce((sum, child) => sum + count(child), 0);
const overlap = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

const segments = (points) => points.slice(1).map((point, i) => [points[i], point]);
const isStraight = ([ax, ay], [bx, by]) => (Math.abs(ax - bx) < 0.01) !== (Math.abs(ay - by) < 0.01);
const range = (a, b, axis) => [Math.min(a[axis], b[axis]), Math.max(a[axis], b[axis])];
const meet = (s, o, axis, slack) => { const [a, b] = range(...s, axis), [c, d] = range(...o, axis); return a < d + slack && c < b + slack; };
const touch = (s, o) => meet(s, o, 0, 0.02) && meet(s, o, 1, 0.02);
const lengthwise = (s, o, axis) => meet(s, o, axis, -0.02) && meet(s, o, 1 - axis, 0.02);
const isFlat = ([a, b]) => Math.abs(a[1] - b[1]) < 0.01;
const overlaps = (s, o) => isFlat(s) === isFlat(o) && lengthwise(s, o, isFlat(s) ? 0 : 1);
const crosses = (a, b, { x, y, width, height }) => touch([a, b], [[x + 0.1, y + 0.1], [x + width - 0.1, y + height - 0.1]]);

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
        assert.ok(box.width >= { chart: 204, rows: 203.999, tree: 159.999 }[mode], `${box.node.id} is wide enough`);
        assert.ok(mode === "tree" || box.width <= 240, `${box.node.id} isn't too wide`);
        assert.equal(box.height, box.node.folded ? 36 : mode === "tree" ? 92 : 96);
        for (const other of boxes.slice(i + 1)) assert.ok(!overlap(box, other), `${box.node.id} and ${other.node.id} don't overlap`);
      }
      const at = new Map(boxes.map((box) => [box.node.id, box]));
      assert.equal(new Set(lines.map(({ to }) => to)).size, lines.length, "one line per agent");
      for (const { from, to, points } of lines) {
        const caller = at.get(from), agent = at.get(to), [x1, y1] = points[0], [x2, y2] = points.at(-1);
        assert.ok(caller.node.children.includes(agent.node));
        assert.equal(y1, caller.y + caller.height);
        assert.ok(x1 >= caller.x && x1 <= caller.x + caller.width);
        const end = mode === "tree" ? [agent.x, agent.y + agent.height / 2] : [agent.x + agent.width / 2, agent.y];
        assert.ok(Math.abs(x2 - end[0]) < 0.01 && Math.abs(y2 - end[1]) < 0.01, `${to} is connected`);
        if (mode === "chart") continue;
        for (const [a, b] of segments(points)) {
          assert.ok(isStraight(a, b), `the line to ${to} has square corners`);
          for (const box of boxes) assert.ok(!crosses(a, b, box), `the line to ${to} doesn't cross ${box.node.id}`);
          for (const [px] of [a, b]) assert.ok(px >= 1 && px <= width - 1, `the line to ${to} is inside the width`);
        }
      }
      if (mode === "rows") {
        // The lines of two callers never touch, so it's clear who called whom.
        for (const [i, one] of lines.entries()) for (const other of lines.slice(i + 1)) {
          if (one.from === other.from) continue;
          for (const s of segments(one.points)) for (const o of segments(other.points)) assert.ok(!touch(s, o), `${one.to} and ${other.to}`);
        }
      }
    });
  }
}

test("a chart when every box fits at 204 px, rows when 2 columns do, a tree otherwise", () => {
  const modes = (root) => WIDTHS.map((width) => place(root, width).mode);
  assert.deepEqual(modes(TREES.alone), ["chart", "chart", "chart", "chart"]);
  assert.deepEqual(modes(TREES.three), ["tree", "rows", "chart", "chart"]);
  assert.deepEqual(modes(TREES.uneven), ["tree", "tree", "rows", "rows"]);
  assert.deepEqual(modes(TREES.wide), ["tree", "rows", "rows", "rows"]);
  assert.deepEqual(modes(TREES.deep), ["tree", "tree", "chart", "chart"], "nesting leaves no room for 2 columns");
  const columns = (count) => count * 204 + (count - 1) * 16 + 2 * 12;
  assert.equal(place(TREES.three, columns(3)).mode, "chart");
  assert.equal(place(TREES.three, columns(3) - 1).mode, "rows");
  assert.equal(place(TREES.three, columns(2)).mode, "rows");
  assert.equal(place(TREES.three, columns(2) - 1).mode, "tree");
});

/** The boxes in each row, from top to bottom. */
const rowsOf = ({ boxes }) => [...new Set(boxes.map(({ y }) => y))].sort((a, b) => a - b).map((y) => boxes.filter((box) => box.y === y));
const rowsIn = (placed) => rowsOf(placed).map((row) => row.map(({ node }) => node.id).join(" "));

test("rows of 3, or of 2, in order", () => {
  const root = node("main", ...many(4), node("done:main"));
  assert.deepEqual(rowsIn(place(root, 720)), ["main", "a0 a1 a2", "a3 done:main"]);
  assert.deepEqual(rowsIn(place(root, 480)), ["main", "a0 a1", "a2 a3", "done:main"]);
});

test("an agent that called others has its own row, with them right below", () => {
  const placed = place(TREES.nested, 720);
  assert.deepEqual(rowsIn(placed), ["main", "a0 a1", "b", "c0 c1 c2", "c3 c4", "d0 d1 d2", "d3"]);
  assert.equal(new Set(placed.boxes.map(({ width }) => width)).size, 1);
});

test("every row is centered", () => {
  for (const [name, width] of [["nested", 480], ["nestedTwice", 720]]) {
    for (const row of rowsOf(place(TREES[name], width))) assert.ok(Math.abs(row[0].x + row.at(-1).x + row[0].width - width) < 0.01);
  }
});

test("a row below a low box starts under the tallest box of the one above", () => {
  const placed = place(node("main", node("a", ...many(1, "b"), folded("a")), ...many(1, "c")), 480);
  assert.deepEqual(rowsIn(placed), ["main", "a", "b0 done:a", "c0"]);
  const [, , full, low, next] = placed.boxes;
  assert.equal(low.y, full.y);
  assert.equal(next.y, full.y + 96 + 32);
});

test("a chart leaves 44 px between its levels for the curves, and a tree 8 px between its boxes", () => {
  const ys = ({ boxes }) => boxes.map(({ y }) => y);
  const root = node("main", node("a", ...many(1, "b")), folded("main"));
  assert.deepEqual(ys(place(root, 720)), [12, 12 + 96 + 44, 12 + 2 * (96 + 44), 12 + 96 + 44]);
  assert.deepEqual(ys(place(root, 280)), [12, 12 + 92 + 8, 12 + 2 * (92 + 8), 12 + 3 * (92 + 8)]);
  assert.equal(place(root, 280).height, 12 + 3 * (92 + 8) + 36 + 12);
});

test("a low box leaves no empty room below it", () => {
  for (const width of WIDTHS) {
    const { boxes, height } = place(TREES.foldedAlone, width), low = boxes.at(-1);
    assert.equal(height, low.y + 36 + 12);
  }
});

test("status and tool don't move anything", () => {
  const dress = (root, status, tool) => ({ ...root, status, tool, children: root.children.map((child) => dress(child, status, tool)) });
  const positions = (root) => place(root, 720).boxes.map(({ node: { id }, ...box }) => [id, box]);
  assert.deepEqual(positions(dress(TREES.nested, "working", "Bash")), positions(dress(TREES.nested, "done", null)));
});

test("drawOnce draws every part once, for the first line that uses it", () => {
  for (const [name, width] of [["nested", 720], ["nestedTwice", 480], ["wide", 480], ["random 7", 480], ["deep", 280], ["foldedAmong", 480], ["foldedAmong", 280], ["opened", 720]]) {
    const { lines, mode } = place(TREES[name], width);
    assert.notEqual(mode, "chart", name);
    // Any order must do: it depends on which agents are working.
    for (const order of [lines, lines.toReversed(), lines.toSorted((a, b) => (a.to < b.to ? -1 : 1))]) {
      const drawn = drawOnce(order);
      assert.deepEqual(drawn[0], order[0]);
      const pieces = drawn.flatMap(({ points }) => segments(points));
      for (const [i, s] of pieces.entries()) for (const o of pieces.slice(i + 1)) assert.ok(!overlaps(s, o), name);
      for (const [i, { points }] of drawn.entries()) assert.deepEqual(points.at(-1), order[i].points.at(-1));
      // Nothing is missing: every point of every line is on a drawn piece.
      for (const { points } of order) for (const [a, b] of segments(points)) for (const part of [0, 0.3, 0.7, 1]) {
        const point = [a[0] + (b[0] - a[0]) * part, a[1] + (b[1] - a[1]) * part];
        assert.ok(pieces.some((piece) => touch(piece, [point, point])), name);
      }
    }
  }
});

test("a caller is centered over its agents", () => {
  const { boxes } = place(TREES.three, 720);
  assert.ok(Math.abs(boxes[0].x - boxes[2].x) < 0.001);
});

test("no width yet", () => {
  for (const box of place(TREES.three, 0).boxes) assert.equal(box.width, 0);
});

test("the whole panel scrolls when the chart would get less than 200 px", () => {
  assert.equal(scrollsWhole(700, 500, 900), false);
  assert.equal(scrollsWhole(700, 501, 900), true);
  // A low chart that fits needs no scrolling at all.
  assert.equal(scrollsWhole(400, 280, 120), false);
  assert.equal(scrollsWhole(400, 281, 120), true);
  assert.equal(scrollsWhole(400, 900, 900), true);
  // Without a chart, nothing else could shrink.
  for (const rest of [0, 300, 900]) assert.equal(scrollsWhole(400, rest, 0), true);
});

test("going back to a chart that scrolls takes 40 px more, so a line more or less in the details doesn't flip it", () => {
  const answers = (chart, rooms) => { let was = false; return rooms.map((room) => (was = scrollsWhole(1000, 1000 - room, chart, was))); };
  assert.deepEqual(answers(900, [200, 199, 218, 239, 240, 218, 200, 199]), [false, true, true, true, false, false, false, true]);
  // All of a low chart is enough.
  assert.deepEqual(answers(220, [200, 199, 219, 220, 200]), [false, true, true, false, false]);
  assert.deepEqual(answers(120, [120, 119, 120]), [false, true, false]);
  // Whatever the last answer was, there is always a room that changes it.
  for (let chart = 1; chart < 500; chart++) {
    assert.equal(scrollsWhole(1000, 1000 - Math.min(240, chart), chart, true), false);
    assert.equal(scrollsWhole(1000, 1000 - Math.min(200, chart) + 1, chart, false), true);
  }
});
