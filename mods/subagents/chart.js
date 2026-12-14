// Draws the boxes, the lines between them, and the details of the selected one.
import { PathBuilder, div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { place } from "./place.js";

// Not the theme's yellow or blue: those mean working and done.
const FAMILY = new Map([["opus", "ansi1"], ["sonnet", "ansi5"], ["haiku", "ansi6"], ["fable", "ansi2"]]);
export const modelColor = (family, t) => t[FAMILY.get(family) ?? "muted"];

const statusColor = (status, t) => (status === "working" ? t.working : status === "done" ? t.done : t.idle);

/** `onClick(node, cx)` gets the node of the clicked box. With `scroll`, it shrinks to the room there is and scrolls. */
export function chart({ tree, selected }, width, t, scroll, onClick) {
  const placed = place(tree, width);
  const canvas = div().relative().flex_none().w_full().h(placed.height)
    .children(lines(placed, t))
    .children(placed.boxes.flatMap((at) => {
      const { node } = at;
      const box = (node.folded ? doneBox(node, t) : agentBox(node, t)).id(`box-${node.id}`)
        .absolute().left(at.x).top(at.y).w(at.width).h(at.height).rounded(10).border(2).bg(t.popover).overflow_hidden().cursor_pointer()
        .on_click((_event, cx) => onClick(node, cx));
      if (node.id !== selected.id) return [box];
      return [div().absolute().left(at.x - 3).top(at.y - 3).w(at.width + 6).h(at.height + 6).rounded(13).bg(`${t.accent}59`), box];
    }));
  if (!scroll) return canvas;
  return div().id("subagents-chart").w_full().h(placed.height).min_h(0).overflow_y_scrollbar().child(canvas);
}

function agentBox({ name, initials, family, task, status, text }, t) {
  const color = statusColor(status, t);
  return h_flex().px(9).gap(9).items_center().border_color(color)
    .child(div().flex_none().size(32).rounded(16).flex().items_center().justify_center().bg(modelColor(family, t)).text_color(t.surface).text_size(12).font_bold().child(initials))
    .child(v_flex().flex_1().min_w(0).text_size(12).line_height("15px")
      .child(div().truncate().text_size(13).line_height("17px").font_semibold().child(name))
      .when(Boolean(task), (el) => el.child(div().truncate().child(task)))
      .child(h_flex().gap(5).items_center().text_color(status === "working" || status === "done" ? color : t.muted)
        .child(div().flex_none().size(6).rounded(3).bg(color).when(status === "working", (el) => el.loop("opacity", { from: 0.25, to: 1, period: 1400 })))
        .child(div().flex_1().min_w(0).truncate().child(text))));
}

const doneBox = ({ folded }, t) => h_flex().items_center().justify_center().border_color(t.border).text_size(12).text_color(t.muted)
  .hover((s) => s.text_color(t.foreground)).child(`✓ ${folded} done`);

/** One element per look, not per line. Working ones go last, on top where lines share their start. */
function lines({ mode, boxes, lines, width, height }, t) {
  const nodes = new Map(boxes.map(({ node }) => [node.id, node]));
  const looks = { stopped: [t.idle, true], quiet: [t.idle, false], done: [t.done, false], working: [t.working, true] };
  const paths = new Map();
  const elbows = new Map(); // In a tree, where the line to a caller's previous agent turned: the next one goes on from there.
  // In percent, so they match the boxes at any zoom.
  const x = (value) => `${(value / width) * 100}%`, y = (value) => `${(value / height) * 100}%`;
  for (const { from, to, x1, y1, x2, y2 } of lines) {
    const node = nodes.get(to), status = node.folded ? "done" : node.status, [, dashed] = looks[status];
    if (!paths.has(status)) paths.set(status, dashed ? PathBuilder.stroke(2).dash_array([6, 5]) : PathBuilder.stroke(2));
    const path = paths.get(status);
    if (mode === "tree") {
      path.move_to(x(x1), y(elbows.get(from) ?? y1)).line_to(x(x1), y(y2)).line_to(x(x2), y(y2));
      elbows.set(from, y2);
    } else {
      const middle = (y1 + y2) / 2;
      path.move_to(x(x1), y(y1)).cubic_bezier_to(x(x2), y(y2), x(x1), y(middle), x(x2), y(middle));
    }
  }
  return Object.keys(looks).filter((status) => paths.has(status))
    .map((status) => window.paint_path(paths.get(status).build(), looks[status][0]).absolute().top(0).left(0).size_full());
}

export function details({ name, task, facts }, t) {
  return v_flex().flex_none().mx(12).mb(12).px(12).py(9).gap(3).rounded(8).bg(t.chrome)
    .child(h_flex().gap(8)
      .child(div().flex_none().max_w("60%").truncate().font_semibold().child(name))
      .child(div().flex_1().min_w(0).truncate().child(task)))
    .child(h_flex().flex_wrap().gap_x(18).gap_y(2).text_size(12).text_color(t.muted).children(facts.map((fact) => div().max_w_full().truncate().child(fact))));
}
