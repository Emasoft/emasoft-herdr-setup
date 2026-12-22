// Keeper: a popup that hibernates, resumes and restarts the coding agents in Herdr's
// terminals, one session or a whole project at a time. All the work is in keeper.py.
import { View, div } from "gpui-kit";
import { v_flex, h_flex, ScrollHandle } from "gpui-base";
import { theme, exec, appHome, window } from "herdr";

async function keeper(...args) {
  const r = await exec("python3", ["-B", `${appHome()}/mods/keeper/keeper.py`, ...args]);
  let out = null;
  try { out = JSON.parse(r.stdout); } catch {}
  if (out === null) throw new Error((r?.stderr || "keeper.py failed").trim());
  return out;
}

const folder = (d) => (d || "").replace(/\/+$/, "").split("/").pop() || d;
const SECTIONS = [
  { key: "running", title: "Running" },
  { key: "hibernated", title: "Hibernated" },
  { key: "resumable", title: "Not running any more (reboot, or quit by hand)" },
];

export default class Keeper extends View {
  init(_props, cx) {
    this.data = null; this.busy = null; this.message = ""; this.armed = null;
    this.scroll = ScrollHandle.new();
    this.refresh(cx);
    // A list costs a python and an `hc get` per agent terminal: every 15 s, and not while unseen.
    cx.timer.every(15000, (cx) => { if (!this.busy && window()?.visible !== false) this.refresh(cx); });
  }

  refresh(cx) {
    if (this.loading) return;
    this.loading = true;
    cx.spawn(async (cx) => {
      try {
        this.data = await keeper("list");
      } catch (e) {
        this.message = String(e?.message ?? e);
      } finally {
        this.loading = false;
        cx.notify();
      }
    });
  }

  // One target after the other: each is its own call, so a slow agent cannot time out the rest.
  act(label, verb, targets, cx) {
    if (this.busy) return;
    this.armed = null;
    cx.spawn(async (cx) => {
      const problems = [];
      for (const [i, target] of targets.entries()) {
        this.busy = `${label} ${i + 1}/${targets.length}…`;
        cx.notify();
        try {
          const out = await keeper(verb, target);
          for (const r of Array.isArray(out) ? out : [out]) if (!r.ok) problems.push(r.error);
        } catch (e) {
          problems.push(String(e?.message ?? e));
        }
      }
      this.busy = null;
      this.message = problems.length ? problems.join("\n") : `${label}: done.`;
      this.refresh(cx);
      cx.notify();
    });
  }

  // The first click arms the button, the second one within 4 s does it.
  button(id, label, t, fn) {
    const armed = this.armed === id;
    return h_flex().id(id).h(24).px(9).flex_none().items_center().rounded(6).cursor_pointer()
      .border_1().border_color(t.border).text_size(12)
      .text_color(armed ? t.foreground : t.muted).when(armed, (el) => el.bg(t.ansi1))
      .hover((s) => s.text_color(t.foreground))
      .on_click((_e, cx) => {
        if (this.busy) return;
        if (armed || label === "resume") return fn(cx);
        this.armed = id;
        cx.notify();
        cx.timer.after(4000, (cx) => { if (this.armed === id) { this.armed = null; cx.notify(); } });
      })
      .child(armed ? `${label}?` : label);
  }

  row(kind, r, t) {
    const id = `${kind}-${r.session}`;
    const buttons = kind === "running"
      ? [this.button(`h-${id}`, "hibernate", t, (cx) => this.act("Hibernate", "hibernate", [r.terminal], cx)),
         this.button(`r-${id}`, "restart", t, (cx) => this.act("Restart", "restart", [r.terminal], cx))]
      : [this.button(`s-${id}`, "resume", t, (cx) => this.act("Resume", "resume", [r.session], cx)),
         this.button(`f-${id}`, "forget", t, (cx) => this.act("Forget", "forget", [r.session], cx))];
    const facts = [r.agent, kind === "running" && r.status, kind === "running" && r.terminal].filter(Boolean);
    return h_flex().id(id).w_full().flex_none().px(10).py(6).gap(8).items_center().rounded(8).hover((s) => s.bg(t.hover))
      .child(v_flex().flex_1().min_w(0)
        .child(div().text_size(15).font_family("Helvetica Neue").font_weight(700).text_color("#E6EBF1").child(folder(r.cwd)))
        .when(Boolean(r.name), (el) => el.child(h_flex().gap(5).text_size(12.5)
          .child(div().flex_none().text_color(t.ansi4).child("session:")).child(div().min_w(0).text_color(t.ansi3).child(r.name))))
        .child(div().text_size(11).text_color(t.dim).child(facts.join(" · "))))
      .children(buttons);
  }

  // Rows of a section, grouped by project; a project with several sessions gets buttons for all of them.
  section(s, t) {
    const rows = this.data[s.key];
    const out = [div().px(10).pt(12).pb(4).text_size(12).text_color(t.ansi4).child(`${s.title}  ${rows.length}`)];
    const projects = new Map();
    for (const r of rows) projects.set(r.cwd, [...(projects.get(r.cwd) ?? []), r]);
    for (const [cwd, list] of projects) {
      if (list.length > 1) {
        const id = `${s.key}-${cwd}`, running = s.key === "running";
        out.push(h_flex().w_full().flex_none().px(10).pt(6).gap(8).items_center()
          .child(div().flex_1().min_w(0).text_size(12).text_color(t.dim).child(`${folder(cwd)}: all ${list.length}`))
          .children(running
            ? [this.button(`ph-${id}`, "hibernate", t, (cx) => this.act("Hibernate", "hibernate", list.map((r) => r.terminal), cx)),
               this.button(`pr-${id}`, "restart", t, (cx) => this.act("Restart", "restart", list.map((r) => r.terminal), cx))]
            : [this.button(`ps-${id}`, "resume", t, (cx) => this.act("Resume", "resume", list.map((r) => r.session), cx))]));
      }
      for (const r of list) out.push(this.row(s.key, r, t));
    }
    return out;
  }

  render(_cx) {
    const t = theme();
    return v_flex().size_full().min_h(0).bg(t.chrome).text_size(13)
      .child(h_flex().flex_none().px(12).py(10).border_b(1).border_color(t.border)
        .child(div().flex_1().text_color(t.foreground).font_weight(700).child("Keeper"))
        .child(div().min_w(0).text_size(11).text_color(t.dim).child(this.busy ?? (this.loading && !this.data ? "Reading sessions…" : "hibernate and restart quit the agent: text typed but not sent is lost"))))
      .when(Boolean(this.message), (el) => el.child(div().flex_none().px(12).py(6).text_size(12).text_color(t.ansi3).child(this.message)))
      .child(v_flex().id("keeper-scroll").flex_1().min_h(0).px(4).pb(12).overflow_y_scrollbar().mode("always").track_scroll(this.scroll)
        .child(v_flex().w_full().flex_none()
          .children(this.data ? SECTIONS.filter((s) => s.key === "running" || this.data[s.key].length).flatMap((s) => this.section(s, t)) : [])));
  }
}
