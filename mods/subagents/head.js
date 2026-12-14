// Draws the first line of a section, and small buttons.
import { div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";

/** `last` are elements for its right end, such as buttons. */
export const head = (title, note, t, last = []) => h_flex().h(36).flex_none().px(12).gap(12).items_center()
  .child(div().flex_none().font_medium().child(title))
  .child(div().flex_1().min_w(0).truncate().text_right().text_size(12).text_color(t.muted).child(note))
  .children(last);

export const textButton = (id, label, t, onClick) => div().id(id).flex_none().px(8).py(2).rounded(5).text_size(12).cursor_pointer()
  .bg(t.selected).hover((s) => s.bg(t.hover)).on_click(onClick).child(label);

/** The icons of this mod are drawn for `size`. */
export const iconButton = (id, icon, size, label, t, onClick) => div().id(id).size(28).flex_none().flex().items_center().justify_center().rounded(6).cursor_pointer()
  .text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground))
  .role("button").accessibility_label(label).tooltip(label).on_click(onClick).child(svg(`mods/subagents/${icon}.svg`).size(size));
