// Positions boxes and lines for a given width, in pixels. No Herdr imports, so Node can test it.

const PAD = 12;
const CHART = { min: 176, max: 240, height: 76, gap: 16, level: 44 }; // `level`: room for the lines between rows.
const TREE = { min: 160, height: 56, gap: 8, indent: 24 };

const leaves = (node) => node.children.reduce((sum, child) => sum + leaves(child), 0) || 1;
const depthOf = (node) => node.children.reduce((most, child) => Math.max(most, 1 + depthOf(child)), 0);

/** Where everything goes: `boxes` are { node, x, y, width, height } and `lines` are { from, to, x1, y1, x2, y2 }, with node
 *  ids. In a "chart", lines go from the bottom of a caller to the top of an agent. In a "tree", they go down from the
 *  caller's left side and then right, to the side of the agent. */
export function place(root, width) {
  const slot = (width - 2 * PAD - CHART.gap * (leaves(root) - 1)) / leaves(root);
  return slot >= CHART.min ? chart(root, width, slot) : tree(root, width);
}

function chart(root, width, slot) {
  const boxes = [], lines = [];
  const box = Math.min(slot, CHART.max);
  const add = (node, left, depth) => {
    const count = leaves(node);
    const room = count * slot + (count - 1) * CHART.gap;
    const placed = { node, x: left + (room - box) / 2, y: PAD + depth * (CHART.height + CHART.level), width: box, height: CHART.height };
    boxes.push(placed);
    for (const child of node.children) {
      const to = add(child, left, depth + 1);
      lines.push({ from: node.id, to: child.id, x1: placed.x + box / 2, y1: placed.y + CHART.height, x2: to.x + box / 2, y2: to.y });
      left += leaves(child) * (slot + CHART.gap);
    }
    return placed;
  };
  add(root, PAD, 0);
  return { mode: "chart", boxes, lines, width, height: Math.max(...boxes.map((b) => b.y + b.height)) + PAD };
}

function tree(root, width) {
  const boxes = [], lines = [];
  const room = Math.max(0, width - 2 * PAD);
  // Deep trees indent less, so the deepest box keeps a readable width.
  const indent = Math.min(TREE.indent, Math.max(0, room - TREE.min) / (depthOf(root) || 1));
  const add = (node, depth) => {
    const placed = { node, x: PAD + depth * indent, y: PAD + boxes.length * (TREE.height + TREE.gap), width: room - depth * indent, height: TREE.height };
    boxes.push(placed);
    for (const child of node.children) {
      const to = add(child, depth + 1);
      lines.push({ from: node.id, to: child.id, x1: placed.x + indent / 2, y1: placed.y + TREE.height, x2: to.x, y2: to.y + TREE.height / 2 });
    }
    return placed;
  };
  add(root, 0);
  return { mode: "tree", boxes, lines, width, height: PAD + boxes.length * (TREE.height + TREE.gap) - TREE.gap + PAD };
}
