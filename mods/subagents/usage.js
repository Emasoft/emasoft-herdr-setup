// One bar of output tokens per model, split by agent.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { modelColor } from "./chart.js";
import { tokens } from "./labels.js";

const PAD = 12, TOTAL = 48, GAP = 10;
const THIN = 5; // Agents with a narrower part than this share one, or the gaps would hide them.

export function usage(models, width, t) {
  const label = Math.min(140, width * 0.3), track = Math.max(0, width - 2 * (PAD + GAP) - label - TOTAL);
  const most = Math.max(1, ...models.map((model) => model.output));
  const bar = ({ name, family, output, agents }, i) => {
    const parts = agents.map((agent) => ({ ...agent, width: (agent.output / most) * track })).filter((part) => part.output);
    const wide = parts.filter((part) => part.width >= THIN), thin = parts.filter((part) => part.width < THIN);
    const sum = (key) => thin.reduce((total, part) => total + part[key], 0);
    if (thin.length) wide.push({ id: "rest", name: thin.length === 1 ? thin[0].name : `${thin.length} more`, output: sum("output"), width: sum("width") });
    return h_flex().h(26).gap(GAP).items_center()
      .child(div().flex_none().w(label).truncate().child(name))
      .child(h_flex().flex_none().w(track).h(18).rounded(4).overflow_hidden().bg(t.chrome)
        .children(wide.map((part, at) => div().id(`usage-${i}-${part.id}`).flex_none().w(part.width).h_full().tooltip(`${part.name}: ${tokens(part.output)}`)
          .child(div().h_full().when(at < wide.length - 1, (el) => el.mr(2)).bg(modelColor(family, t))))))
      .child(div().flex_none().w(TOTAL).text_right().font_semibold().child(tokens(output)));
  };
  return v_flex().flex_none().px(PAD).pt(10).pb(12).border_t(1).border_color(t.border)
    .child(h_flex().h(24).gap(12).items_center()
      .child(div().flex_none().font_medium().child("Model usage"))
      .child(div().flex_1().min_w(0).truncate().text_right().text_size(12).text_color(t.muted).child("Output tokens, split by agent")))
    .children(models.length ? models.map(bar) : [div().py(4).text_color(t.dim).child("No tokens yet")]);
}
