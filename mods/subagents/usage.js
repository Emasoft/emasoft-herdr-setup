// Draws one bar of output tokens per model, split by agent.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { GAP, PAD, TOTAL } from "./bars.js";
import { modelColor } from "./chart.js";
import { head } from "./head.js";

/** `bars` comes from usageBars, and `none` says why it has no rows. */
export function usage({ bars: { label, track, rows }, none }, t, last) {
  const bar = ({ name, family, total, parts }, i) => h_flex().h(26).gap(GAP).items_center()
    .child(div().flex_none().w(label).truncate().child(name))
    .child(h_flex().flex_none().w(track).h(18).rounded(4).overflow_hidden().bg(t.chrome)
      .children(parts.map((part, at) => div().id(`usage-${i}-${part.id}`).flex_none().w(part.width).h_full().tooltip(part.text)
        .child(div().h_full().when(at < parts.length - 1, (el) => el.mr(2)).bg(modelColor(family, t))))))
    .child(div().flex_none().w(TOTAL).text_right().font_semibold().child(total));
  return v_flex().flex_none().pb(12)
    .child(head("Model usage", "Output tokens, split by agent", t, last))
    .child(v_flex().px(PAD).children(rows.length ? rows.map(bar) : [div().py(4).text_color(t.dim).child(none)]));
}
