// Positions boxes and lines for a given width, in pixels. No Herdr imports, so Node can test it.

const PAD = 12;
const CHART = { min: 204, max: 240, height: 96, gap: 16, level: 44 }; // `level`: room for the lines between rows.
const ROWS = { columns: 3, level: 32, indent: 16, trunk: 7 }; // `trunk`: how far left of its rows a caller's line goes down.
const TREE = { min: 160, height: 92, gap: 8, indent: 24 };
const FOLDED = 36; // The height of a "done" box.

const leaves = (node) => node.children.reduce((sum, child) => sum + leaves(child), 0) || 1;
const depthOf = (node) => node.children.reduce((most, child) => Math.max(most, 1 + depthOf(child)), 0);

const LEAST = 200; // The least height worth scrolling a chart in.
const SLACK = 40; // Two lines of the details, which come and go with the current tool.

/** Whether the whole panel scrolls, because the chart can't shrink enough. `chart` is its full height, 0 without one,
 *  and `rest` is the height of everything else. `was` is the last answer: going back takes more room, so it doesn't flip. */
export const scrollsWhole = (height, rest, chart, was = false) => !chart || height - rest < Math.min(was ? LEAST + SLACK : LEAST, chart);

const heightOf = (node, full) => (node.folded ? FOLDED : full);

/** Where everything goes: `boxes` are { node, x, y, width, height } and `lines` are { from, to, points }, with node ids and
 *  the points from the caller to the agent.
 *  - "chart": every agent side by side. Lines are curves from the bottom of a caller to the top of an agent.
 *  - "rows": rows of up to 3 under their caller. Lines have square corners, and go down in the margin.
 *  - "tree": one box per line, indented, when not even 2 columns fit. Lines have square corners. */
export function place(root, width) {
  const slot = (width - 2 * PAD - CHART.gap * (leaves(root) - 1)) / leaves(root);
  if (slot >= CHART.min) return chart(root, width, slot);
  const box = rowsBox(root, width - 2 * PAD);
  return box ? rows(root, width, box) : tree(root, width);
}

function chart(root, width, slot) {
  const boxes = [], lines = [];
  const box = Math.min(slot, CHART.max);
  const add = (node, left, depth) => {
    const count = leaves(node);
    const room = count * slot + (count - 1) * CHART.gap;
    const placed = { node, x: left + (room - box) / 2, y: PAD + depth * (CHART.height + CHART.level), width: box, height: heightOf(node, CHART.height) };
    boxes.push(placed);
    for (const child of node.children) {
      const to = add(child, left, depth + 1);
      lines.push({ from: node.id, to: child.id, points: [[placed.x + box / 2, placed.y + placed.height], [to.x + box / 2, to.y]] });
      left += leaves(child) * (slot + CHART.gap);
    }
    return placed;
  };
  add(root, PAD, 0);
  return { mode: "chart", boxes, lines, width, height: Math.max(...boxes.map((b) => b.y + b.height)) + PAD };
}

const widthOf = (columns, box) => columns * box + (columns - 1) * CHART.gap;
const columnsIn = (room) => [ROWS.columns, 2].find((columns) => widthOf(columns, CHART.min) <= room);

/** The one width of all boxes, so that the rows of every caller fit. Undefined when one has no room for 2 columns. */
function rowsBox(node, room) {
  if (!node.children.length) return CHART.max;
  const columns = columnsIn(room);
  if (!columns) return undefined;
  const sizes = node.children.map((child) => rowsBox(child, room - 2 * ROWS.indent));
  return sizes.every(Boolean) ? Math.min((room - (columns - 1) * CHART.gap) / columns, ...sizes) : undefined;
}

/** Agents that called nobody share rows. One that did gets a row of its own, with its agents right below. */
function rowsOf(children, columns) {
  const rows = [];
  let open = null;
  for (const child of children) {
    if (child.children.length) { rows.push([child]); open = null; continue; }
    if (!open || open.length === columns) rows.push((open = []));
    open.push(child);
  }
  return rows;
}

function rows(root, width, box) {
  const boxes = [], lines = [], center = width / 2;
  // A "done" box is low, so the last box added isn't always the lowest.
  let bottom = 0;
  const add = (node, x, y, left) => {
    const height = heightOf(node, CHART.height), start = y + height;
    boxes.push({ node, x, y, width: box, height });
    bottom = Math.max(bottom, start);
    const first = start + ROWS.level / 2, trunk = left - ROWS.trunk;
    for (const row of rowsOf(node.children, columnsIn(width - 2 * left))) {
      const bus = bottom + ROWS.level / 2, top = bottom + ROWS.level;
      // Rows after the first are reached through the margin, where there are no boxes.
      const around = bus === first ? [] : [[trunk, first], [trunk, bus]];
      for (const [i, child] of row.entries()) {
        const at = center - widthOf(row.length, box) / 2 + i * (box + CHART.gap), middle = at + box / 2;
        lines.push({ from: node.id, to: child.id, points: corners([[center, start], [center, first], ...around, [middle, bus], [middle, top]]) });
        add(child, at, top, left + ROWS.indent);
      }
    }
  };
  add(root, center - box / 2, PAD, PAD);
  return { mode: "rows", boxes, lines, width, height: bottom + PAD };
}

function tree(root, width) {
  const boxes = [], lines = [];
  const room = Math.max(0, width - 2 * PAD);
  // Deep trees indent less, so the deepest box keeps a readable width.
  const indent = Math.min(TREE.indent, Math.max(0, room - TREE.min) / (depthOf(root) || 1));
  let next = PAD;
  const add = (node, depth) => {
    const placed = { node, x: PAD + depth * indent, y: next, width: room - depth * indent, height: heightOf(node, TREE.height) };
    boxes.push(placed);
    next += placed.height + TREE.gap;
    for (const child of node.children) {
      const to = add(child, depth + 1);
      const x = placed.x + indent / 2, y = to.y + to.height / 2;
      lines.push({ from: node.id, to: child.id, points: [[x, placed.y + placed.height], [x, y], [to.x, y]] });
    }
    return placed;
  };
  add(root, 0);
  return { mode: "tree", boxes, lines, width, height: next - TREE.gap + PAD };
}

const near = (a, b) => Math.abs(a - b) < 0.01;
const same = ([ax, ay], [bx, by]) => near(ax, bx) && near(ay, by);

/** Without repeated points, and without those in the middle of a straight line. */
function corners(points) {
  const out = [];
  for (const point of points) {
    if (out.length && same(out.at(-1), point)) continue;
    const [a, b] = out.slice(-2);
    if (b && ((near(a[0], b[0]) && near(b[0], point[0])) || (near(a[1], b[1]) && near(b[1], point[1])))) out.pop();
    out.push(point);
  }
  return out;
}

/** Lines with square corners, each without the part it shares with one before it in the list. The lines of a
 *  caller start together and never meet again, so what is left is always the end of the line. */
export function drawOnce(lines) {
  const drawn = new Map(); // caller -> the lines already there
  return lines.map((line) => {
    const before = drawn.get(line.from) ?? [];
    drawn.set(line.from, [...before, line.points]);
    const skip = Math.max(0, ...before.map((points) => sharedLength(points, line.points)));
    return { ...line, points: skipLength(line.points, skip) };
  });
}

const lengthOf = ([ax, ay], [bx, by]) => Math.abs(ax - bx) + Math.abs(ay - by);

function sharedLength(a, b) {
  let length = 0;
  for (let i = 1; i < a.length && i < b.length; i++) {
    if (same(a[i], b[i])) { length += lengthOf(b[i - 1], b[i]); continue; }
    const [ax, ay] = a[i], [bx, by] = b[i], [x, y] = b[i - 1];
    const along = near(ay, y) && near(by, y) ? [ax - x, bx - x] : near(ax, x) && near(bx, x) ? [ay - y, by - y] : [0, 0];
    return along[0] * along[1] > 0 ? length + Math.min(...along.map(Math.abs)) : length;
  }
  return length;
}

function skipLength(points, skip) {
  for (let i = 1; i < points.length; i++) {
    const [ax, ay] = points[i - 1], [bx, by] = points[i], length = lengthOf(points[i - 1], points[i]);
    if (skip < length - 0.01) {
      const part = skip / length;
      return [[ax + (bx - ax) * part, ay + (by - ay) * part], ...points.slice(i)];
    }
    skip = Math.max(0, skip - length);
  }
  return points.slice(-1);
}
