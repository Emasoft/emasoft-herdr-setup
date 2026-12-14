// Draws the plan limits.
import { div } from "gpui-kit";
import { v_flex } from "gpui-base";
import { head } from "./head.js";

export const plan = (t, last) => v_flex().flex_none().pb(12).child(head("Plan limits", "", t, last))
  .child(div().px(12).py(4).text_color(t.dim).child("Not available yet."));
