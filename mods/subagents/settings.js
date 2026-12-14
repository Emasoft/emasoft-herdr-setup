// Draws the button that opens the settings, and the list of sections it opens.
import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { head, iconButton, textButton } from "./head.js";
import { NAMES, isDefault, moveSection, resetSections, switchSection } from "./sections.js";

export const settingsButton = (open, t, onClick) => iconButton("settings", "settings", 14, "Panel settings", t, onClick).mr(-5)
  .when(open, (el) => el.bg(t.selected).text_color(t.foreground));

/** `change(fn)` saves what `fn` makes of the sections. They may have changed in another panel since this was drawn. */
export function settingsList(sections, t, button, change) {
  const arrow = (id, by, off) => {
    const icon = by < 0 ? "up" : "down";
    if (off) return div().size(28).flex_none().flex().items_center().justify_center().opacity(0.45).text_color(t.muted).child(svg(`mods/subagents/${icon}.svg`).size(12));
    return iconButton(`${icon}-${id}`, icon, 12, `Move ${NAMES[id]} ${icon}`, t, () => change((list) => moveSection(list, id, by))).text_color(t.foreground);
  };
  const row = ({ id, on }, i) => h_flex().h(34).gap(4).items_center()
    .child(div().flex_1().min_w(0).truncate().child(NAMES[id]))
    .child(arrow(id, -1, i === 0))
    .child(arrow(id, 1, i === sections.length - 1))
    .child(toggle(`switch-${id}`, on, `${NAMES[id]}: ${on ? "on" : "off"}`, t, () => change((list) => switchSection(list, id))));
  return v_flex().flex_none().pb(10).bg(t.chrome).border_b(1).border_color(t.border)
    .child(head("Sections", "Shown from top to bottom", t, [button]))
    .child(v_flex().px(12).children(sections.map(row)))
    .child(h_flex().px(12).pt(6).child(isDefault(sections)
      ? div().px(8).py(2).text_size(12).text_color(t.muted).child("Reset to default")
      : textButton("reset-sections", "Reset to default", t, () => change(resetSections))));
}

const toggle = (id, on, label, t, onClick) => h_flex().id(id).flex_none().w(44).h(28).items_center().justify_end().cursor_pointer()
  .role("switch").accessibility_label(label).on_click(onClick)
  .child(h_flex().w(32).h(18).p(2).rounded(9).border(1).border_color(on ? t.accent : t.input).bg(on ? t.accent : t.surface).items_center().when(on, (el) => el.justify_end())
    .child(div().size(12).rounded(6).bg(on ? t.accent_foreground : t.muted)));
