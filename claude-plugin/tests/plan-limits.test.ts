// The plugin with a made-up Claude Code beneath it: a disk in memory and a clock that moves by hand.
// Another session is played by changing the file, because the plugin shares nothing else with it.
import type { On } from "claude-code";
import { describe, expect, mock, test } from "claude-code/testing";
import type { Engine } from "claude-code/testing";

const FOLDER = "/data/bc-plan-limits", FILE = `${FOLDER}/plan-limits.json`;
const NOW = Date.parse("2026-01-10T12:00:00Z"), MINUTE = 60000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
const WAITING = { v: 1, readAt: null, fiveHour: null, sevenDay: null };

const limit = (kind: string, percentUsed: number, resetsAt: number) => ({ kind, percentUsed, resetsAt: new Date(resetsAt).toISOString() });
const limits = (used: number) => [limit("five_hour", used, NOW + 2 * HOUR), limit("seven_day", used + 1, NOW + 3 * DAY)];
const reading = (readAt: number, used: number) => ({
  v: 1, readAt, fiveHour: { usedPct: used, resetsAt: NOW + 2 * HOUR }, sevenDay: { usedPct: used + 1, resetsAt: NOW + 3 * DAY },
});

type Failure = "env" | "write" | "rename" | "usage" | null;

function world($: Engine, on: On, content?: unknown) {
  const disk = new Map<string, string>(), touched = new Set<string>();
  // `lookMs`, `writeMs` and `usageMs` are how long those answers take, `back` is how far the clock was put back, and `usage` has the limits
  // of the last response.
  const state = { folder: false, fail: null as Failure, lookMs: 0, writeMs: 0, usageMs: 0, back: 0, usage: [] as unknown, asked: 0, usageArgs: [] as unknown[] };
  // The kit's own clock only moves forward.
  const withBack = (event: string, hook: unknown) => on(event as never, (event === "clock.now" ? () => ({ value: clock.now() - state.back }) : hook) as never);
  const clock = mock.clock(withBack as On, { now: NOW });
  const put = (value: unknown) => { state.folder = true; disk.set(FILE, typeof value === "string" ? value : JSON.stringify(value)); };
  if (content !== undefined) put(content);

  on("session.usage", async (_, e) => {
    if (state.usageMs) await clock.sleep(state.usageMs);
    state.usageArgs.push(e);
    return state.fail === "usage" ? { deny: "no usage" } : { value: { startedAt: NOW, context: { window: 200000 }, rateLimits: state.usage } as never };
  });
  on("process.hookEnv", () => {
    state.asked++;
    if (state.fail === "env") return { deny: "no folder" };
    state.folder = true;
    return { value: { CLAUDE_PLUGIN_DATA: FOLDER, CLAUDE_CODE_SESSION_ID: "s3cret-session", CLAUDE_PROJECT_DIR: "/s3cret-folder" } };
  });
  on("fs.exists", async (_, e) => {
    if (state.lookMs) await clock.sleep(state.lookMs);
    return { value: e.path === FOLDER ? state.folder : disk.has(e.path) };
  });
  on("fs.read", (_, e) => (disk.has(e.path) ? { value: disk.get(e.path)! } : { deny: "ENOENT" }));
  on("fs.write", async (_, e) => {
    touched.add(e.path);
    if (state.writeMs) await clock.sleep(state.writeMs);
    state.folder = true; // As the real one: it creates the folders it needs.
    disk.set(e.path, state.fail === "write" ? "{" : e.text);
    return state.fail === "write" ? { deny: "ENOSPC" } : { value: undefined };
  });
  on("fs.rename", (_, e) => {
    if (state.fail === "rename") return { deny: "EACCES" };
    disk.set(e.to, disk.get(e.from)!);
    disk.delete(e.from);
    return { value: undefined };
  });
  on("fs.remove", (_, e) => { disk.delete(e.path); return { value: undefined }; });
  on("session.start", (_, e) => ({ cwd: e.cwd }));
  on("turn.complete", (_, e) => ({ text: e.answer }));

  const turn = (extra: object = {}) =>
    $.turn.complete({ answer: "s3cret-answer", durationMs: 1, isAborted: false, turnId: "t", reason: "answer", ...extra } as never);
  return {
    clock, disk, touched, state, put, turn,
    start: async () => { await $.session.start({ cwd: "/s3cret-folder", surface: "terminal", isInteractive: true }); await clock.settle(); },
    /** A turn that ends with an answer, which brought these limits. */
    reply: async (rateLimits: unknown) => { state.usage = rateLimits; await turn(); await clock.settle(); },
    saved: () => (disk.has(FILE) ? JSON.parse(disk.get(FILE)!) : null),
    uninstall: () => { disk.clear(); state.folder = false; },
  };
}

describe("after a reply", () => {
  test("saves the reading, and only what the panel needs", async ($, on) => {
    const w = world($, on);
    await w.start();
    await w.clock.advance(MINUTE);
    await w.reply([...limits(23.5), limit("spend_limit", 80, NOW + DAY)]);
    expect(w.saved()).toStrictEqual(reading(NOW + MINUTE, 23.5));
    expect([...w.disk.keys()]).toEqual([FILE]);
    expect([...w.disk.values()].join()).not.toContain("s3cret");
  });

  test("writes a file of its own and moves it into place", async ($, on) => {
    const w = world($, on);
    await w.start();
    await w.reply(limits(10));
    expect(w.touched.has(FILE)).toBe(false);
    expect(w.touched.size).toBe(2); // The mark and the reading, each with its own name.
    for (const path of w.touched) expect(path).toStartWith(`${FOLDER}/`);
  });

  test("each reply updates it, also when the numbers are the same", async ($, on) => {
    const w = world($, on);
    await w.start();
    await w.reply(limits(10));
    await w.clock.advance(5 * MINUTE);
    await w.reply(limits(10));
    expect(w.saved()).toStrictEqual(reading(NOW + 5 * MINUTE, 10));
  });

  for (const slow of ["lookMs", "writeMs", "usageMs"] as const) {
    test(`Claude Code doesn't wait for a slow answer (${slow})`, async ($, on) => {
      const w = world($, on);
      await w.start();
      w.state[slow] = DAY;
      await w.reply(limits(10)); // Would time out.
      expect(w.saved()).toEqual(WAITING);
    });
  }

  test("a reading has the time and the numbers of its reply, however long the queue takes", async ($, on) => {
    const w = world($, on);
    w.state.writeMs = HOUR;
    await w.start(); // Still saving the mark when Claude replies.
    await w.reply(limits(10));
    w.state.usage = limits(99); // What a later response brings.
    w.state.writeMs = 0;
    await w.clock.advance(HOUR);
    expect(w.saved()).toStrictEqual(reading(NOW, 10));
  });

  test("replies are saved one at a time, in order", async ($, on) => {
    const w = world($, on);
    await w.start();
    w.state.writeMs = HOUR;
    await w.reply(limits(10));
    await w.clock.advance(MINUTE);
    w.state.writeMs = 0; // So the second would overtake the first, which would then replace it.
    await w.reply(limits(20));
    expect(w.saved()).toEqual(WAITING);
    await w.clock.advance(HOUR);
    expect(w.saved()).toStrictEqual(reading(NOW + MINUTE, 20));
  });

  test("asks only for what costs nothing", async ($, on) => {
    const w = world($, on);
    await w.start();
    await w.reply(limits(10));
    expect(w.state.usageArgs).toHaveLength(1);
    expect(JSON.stringify(w.state.usageArgs)).not.toContain("breakdown");
  });

  for (const [name, extra] of [["a failed", { reason: "error" }], ["an interrupted", { reason: "aborted", isAborted: true }], ["a subagent's", { agentId: "a1" }]] as const) {
    test(`${name} turn doesn't count as a reply`, async ($, on) => {
      const w = world($, on, reading(NOW - MINUTE, 50));
      await w.start();
      w.state.usage = limits(10);
      await w.turn(extra);
      await w.clock.settle();
      expect(w.saved()).toStrictEqual(reading(NOW - MINUTE, 50));
    });
  }
});

describe("several sessions", () => {
  test("the newest reading wins, whichever session it comes from", async ($, on) => {
    const w = world($, on);
    await w.start();
    w.state.lookMs = HOUR;
    await w.reply(limits(10));
    w.put(reading(NOW + 30 * MINUTE, 20)); // What the other session saves in the meantime.
    await w.clock.advance(HOUR);
    expect(w.saved()).toStrictEqual(reading(NOW + 30 * MINUTE, 20));
    w.state.lookMs = 0;
    await w.reply(limits(30));
    expect(w.saved()).toStrictEqual(reading(NOW + HOUR, 30));
  });

  test("an idle session that reloads its plugins doesn't replace a newer reading", async ($, on) => {
    const w = world($, on, reading(NOW - MINUTE, 50));
    w.state.usage = limits(10); // Those of the session's last reply.
    await w.start(); // A reload starts the plugin again.
    expect(w.saved()).toStrictEqual(reading(NOW - MINUTE, 50));
    await w.reply(limits(51));
    expect(w.saved()).toStrictEqual(reading(NOW, 51));
  });

  test("a reading from the future doesn't block new ones", async ($, on) => {
    const w = world($, on, reading(NOW + DAY, 50));
    await w.start();
    await w.reply(limits(10));
    expect(w.saved()).toStrictEqual(reading(NOW, 10));
  });

  test("a clock up to a minute ahead counts as right", async ($, on) => {
    const w = world($, on, reading(NOW + MINUTE, 50));
    await w.start();
    await w.reply(limits(10));
    expect(w.saved()).toStrictEqual(reading(NOW + MINUTE, 50));
    w.put(reading(NOW + MINUTE + 1, 50));
    await w.reply(limits(10));
    expect(w.saved()).toStrictEqual(reading(NOW, 10));
  });

  test("after the clock goes back, nothing is saved with a time still to come", async ($, on) => {
    const w = world($, on, reading(NOW - MINUTE, 50));
    await w.start();
    w.state.lookMs = MINUTE;
    await w.reply(limits(10));
    w.state.back = HOUR; // Before that reply is saved.
    const other = reading(NOW - HOUR, 20); // What another session has just saved, with the new time.
    w.put(other);
    await w.clock.advance(MINUTE);
    expect(w.saved()).toStrictEqual(other);
    w.state.lookMs = 0;
    await w.reply(limits(30));
    expect(w.saved()).toStrictEqual(reading(NOW + MINUTE - HOUR, 30));
  });
});

describe("before the first reply", () => {
  test("with no file, marks that it's waiting", async ($, on) => {
    const w = world($, on);
    await w.start();
    expect(w.saved()).toStrictEqual(WAITING);
    await w.reply([]); // An API key, for example.
    expect(w.saved()).toStrictEqual(WAITING);
  });

  test("leaves an existing file alone", async ($, on) => {
    const w = world($, on, reading(NOW - DAY, 50));
    await w.start();
    expect(w.saved()).toStrictEqual(reading(NOW - DAY, 50));
  });

  // The numbers it finds when it loads may be hours old.
  const reset = { ...reading(NOW - 8 * DAY, 50), fiveHour: { usedPct: 50, resetsAt: NOW - 7 * DAY }, sevenDay: { usedPct: 51, resetsAt: NOW - DAY } };
  for (const [name, content] of [["is waiting", WAITING], ["is recent", reading(NOW - MINUTE, 50)], ["has reset", reset], ["has another format", { ...reading(NOW, 50), v: 2 }]] as const) {
    test(`doesn't save the numbers it finds when the file ${name}`, async ($, on) => {
      const w = world($, on, content);
      w.state.usage = limits(10);
      await w.start();
      expect(w.saved()).toStrictEqual(content);
    });
  }
});

describe("after the first reply", () => {
  for (const [name, content] of [["is damaged", "{"], ["isn't an object", "null"], ["has another format", { ...reading(NOW, 50), v: 2 }]] as const) {
    test(`replaces a file that ${name}`, async ($, on) => {
      const w = world($, on, content);
      await w.start();
      await w.reply(limits(10));
      expect(w.saved()).toStrictEqual(reading(NOW, 10));
    });
  }
});

describe("missing or odd windows", () => {
  const week = { usedPct: 11, resetsAt: NOW + 3 * DAY };
  for (const [name, fiveHour, expected] of [
    ["missing", null, null],
    ["without a reset time", { kind: "five_hour", percentUsed: 5 }, { usedPct: 5, resetsAt: null }],
    ["with a reset time that isn't a date", { kind: "five_hour", percentUsed: 5, resetsAt: "soon" }, { usedPct: 5, resetsAt: null }],
    ["without a percentage", { kind: "five_hour" }, null],
    ["with a percentage that is text", { kind: "five_hour", percentUsed: "5" }, null],
    ["with a negative percentage", { kind: "five_hour", percentUsed: -1 }, null],
    ["used up", { kind: "five_hour", percentUsed: 100 }, { usedPct: 100, resetsAt: null }],
  ] as const) {
    test(`the 5-hour window ${name}`, async ($, on) => {
      const w = world($, on);
      await w.start();
      await w.reply([...(fiveHour ? [fiveHour] : []), limits(10)[1]]);
      expect(w.saved()).toStrictEqual({ v: 1, readAt: NOW, fiveHour: expected, sevenDay: week });
    });
  }

  test("with none it can use, the last reading stays", async ($, on) => {
    const w = world($, on, reading(NOW - MINUTE, 50));
    await w.start();
    await w.reply([{ kind: "five_hour" }, { kind: "five_days", percentUsed: 3 }]);
    expect(w.saved()).toStrictEqual(reading(NOW - MINUTE, 50));
  });
});

describe("when saving fails", () => {
  for (const fail of ["write", "rename"] as const) {
    test(`a failed ${fail} keeps the last reading, leaves nothing behind and the next one works`, async ($, on) => {
      const w = world($, on, reading(NOW - MINUTE, 50));
      await w.start();
      w.state.fail = fail;
      await w.reply(limits(10));
      expect(w.saved()).toStrictEqual(reading(NOW - MINUTE, 50));
      expect([...w.disk.keys()]).toEqual([FILE]);
      w.state.fail = null;
      await w.reply(limits(11));
      expect(w.saved()).toStrictEqual(reading(NOW, 11));
    });
  }

  test("without the figures, the last reading stays and the next one works", async ($, on) => {
    const w = world($, on, reading(NOW - MINUTE, 50));
    await w.start();
    w.state.lookMs = MINUTE;
    await w.reply([]); // Still under way when the next one fails.
    w.state.fail = "usage";
    await w.reply(limits(10));
    w.state.lookMs = 0;
    await w.clock.advance(MINUTE);
    expect(w.saved()).toStrictEqual(reading(NOW - MINUTE, 50));
    w.state.fail = null;
    await w.reply(limits(11));
    expect(w.saved()).toStrictEqual(reading(NOW + MINUTE, 11));
  });

  test("without a data folder, nothing is saved and the session goes on", async ($, on) => {
    const w = world($, on);
    w.state.fail = "env";
    await w.start();
    await w.reply(limits(10));
    expect(w.disk.size).toBe(0);
  });

  test("a session left open after an uninstall doesn't bring the folder back", async ($, on) => {
    const w = world($, on);
    await w.start();
    await w.reply(limits(10));
    w.uninstall();
    await w.reply(limits(20));
    expect(w.state).toMatchObject({ folder: false, asked: 1 });
    expect(w.disk.size).toBe(0);
  });
});
