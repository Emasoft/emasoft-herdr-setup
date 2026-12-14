// Runs the real scripts with sh, against made-up session files in a temporary home.
import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { appendFileSync, chmodSync, mkdirSync, mkdtempSync, renameSync, rmSync, unlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test, { after, afterEach, before, beforeEach } from "node:test";
import { Collector, pickSession } from "../mods/subagents/collect.js";
import { usageByModel } from "../mods/subagents/model.js";
import { BRANCH, LIST, READ } from "../mods/subagents/script.js";

const NEW = "11111111-1111-4111-8111-111111111111", OLD = "22222222-2222-4222-8222-222222222222", SIDE = "33333333-3333-4333-8333-333333333333";
const PROJECT = "-Users-me-my-app";
const SECRET = "s3cret-value";
const START = Date.parse("2026-01-01T10:00:00.000Z");
const at = (seconds) => new Date(START + seconds * 1000).toISOString();

// Claude's stand-ins. macOS hides the environment of its own programs from ps, but not node's.
let claude, print, other;
const fakeClaude = (terminal, ...args) => spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)", ...args], {
  env: { A_TOKEN: SECRET, HC_TERMINAL_ID: terminal, MY_HC_TERMINAL_ID: "t77", Z_TOKEN: `two words HC_TERMINAL_ID=t88 ${SECRET}` }, stdio: "ignore",
});
before(async () => {
  [claude, print, other] = [fakeClaude("t1c"), fakeClaude("t1c"), fakeClaude("t2", "HC_TERMINAL_ID=t1c", "say HC_TERMINAL_ID=t1c please")];
  await Promise.all([claude, print, other].map((child) => new Promise((done) => child.once("spawn", done))));
});
after(() => [claude, print, other].forEach((child) => child.kill()));

let home, outputs, calls, lookups, env;
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "subagents-"));
  outputs = [];
  calls = [];
  lookups = []; // Nothing in the mod waits for these.
  env = process.env;
});
afterEach(async () => {
  await Promise.all(lookups);
  rmSync(home, { recursive: true, force: true });
});

function exec(command, args, { timeout }) {
  const result = new Promise((done) => execFile(command, args, { timeout, env }, (error, stdout, stderr) => {
    outputs.push(stdout + stderr);
    done({ code: error ? error.code ?? 1 : 0, stdout, stderr });
  }));
  if (args[1] === BRANCH) lookups.push(result);
  else calls.push(args[1] === LIST ? "list" : args[1] === READ ? args.slice(4) : "unknown");
  return result;
}
const collector = (options) => new Collector({ exec, home, ...options });

function write(path, content) {
  const file = join(home, ".claude", path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
  return file;
}
const register = (child, fields) => write(`sessions/${child.pid}.json`, JSON.stringify({ pid: child.pid, sessionId: NEW, startedAt: START, kind: "interactive", entrypoint: "cli", status: "busy", ...fields }));
const folder = (session, project = PROJECT) => `projects/${project}/${session}`;
const meta = (id, fields, session = NEW) => write(`${folder(session)}/subagents/agent-${id}.meta.json`, JSON.stringify({ agentType: "Explore", description: `Task ${id}`, toolUseId: "toolu_1", spawnDepth: 1, ...fields }));
const lines = (...entries) => entries.map((entry) => JSON.stringify(entry) + "\n").join("");
const transcript = (id, content, session = NEW) => write(`${folder(session)}/subagents/agent-${id}.jsonl`, content);
const main = (content, session = NEW) => write(`${folder(session)}.jsonl`, content);

const usage = (output, input = 0, cacheRead = 0, cacheWrite = 0) => ({ input_tokens: input, cache_creation_input_tokens: cacheWrite, cache_read_input_tokens: cacheRead, output_tokens: output });
// The order of the fields is the one Claude Code writes, including the copy of the usage inside `iterations`.
const said = (id, seconds, use, content = [{ type: "text", text: "Hello" }], model = "claude-a") => ({
  parentUuid: null, isSidechain: true,
  message: { model, id, type: "message", role: "assistant", content, stop_reason: null, usage: use && { ...use, iterations: [{ ...use, type: "message" }] } },
  type: "assistant", uuid: "u", timestamp: at(seconds),
});
const asked = (seconds, content, extra) => ({ parentUuid: null, isSidechain: true, type: "user", message: { role: "user", content }, uuid: "u", timestamp: at(seconds), ...extra });
const tool = (name, input) => [{ type: "tool_use", id: "toolu_1", name, input, caller: { type: "direct" } }];
const tokens = (output, input = 0, cacheRead = 0, cacheWrite = 0) => ({ output, input, cacheRead, cacheWrite });
const reply = (context, model = "claude-a", effort = null) => ({ model, effort, context });
const silent = { reply: null, compacted: false, branch: null };

test("a session with a nested subagent", async () => {
  register(claude);
  register(other, { sessionId: SIDE });
  main(lines({ type: "mode", mode: "normal", sessionId: NEW }, asked(0, "Go"), said("msg_m", 5, usage(10, 1, 2, 3), tool("Agent", { prompt: "x" }))));
  meta("a1", { model: "opus", finished: true });
  transcript("a1", lines(asked(6, "Go"), said("msg_1", 7, usage(5)), asked(9, "ok")));
  const b2 = meta("b2", { parentAgentId: "a1", spawnDepth: 2, stoppedByUser: true });
  utimesSync(b2, (START + 8000) / 1000, (START + 8000) / 1000);

  assert.deepEqual(await collector().collect("t1c"), {
    state: "ok",
    session: { id: NEW, startedAt: START, status: "busy" },
    main: { first: START, last: START + 5000, models: { "claude-a": tokens(10, 1, 2, 3) }, tool: { name: "Agent", file: null }, reply: reply(16), compacted: false, branch: null },
    agents: [
      { id: "a1", type: "Explore", task: "Task a1", parent: null, model: "opus", finished: true, stopped: false, worktree: null, first: START + 6000, last: START + 9000, models: { "claude-a": tokens(5) }, tool: null, ...silent, reply: reply(5) },
      // No transcript yet: its meta.json says when it started.
      { id: "b2", type: "Explore", task: "Task b2", parent: "a1", model: null, finished: false, stopped: true, worktree: null, first: START + 8000, last: START + 8000, models: {}, tool: null, ...silent },
    ],
  });
});

test("a missing Claude folder is unreadable", async () => {
  assert.deepEqual(await collector().collect("t1c"), { state: "unreadable" });
  register(claude);
  assert.deepEqual(await collector().collect("t1c"), { state: "unreadable" }, "no projects folder");
});

test("no Claude in this terminal", async () => {
  write("projects/.keep", "");
  register(other, { sessionId: SIDE });
  assert.deepEqual(await collector().collect("t1c"), { state: "none" });
  for (const terminal of ["vps/t1c", "t1c; id", "", undefined]) assert.deepEqual(await collector().collect(terminal), { state: "none" });
});

test("a new session has no files yet, or an empty subagents folder", async () => {
  write("projects/.keep", "");
  register(claude);
  const empty = { state: "empty", session: { id: NEW, startedAt: START, status: "busy" }, main: { first: null, last: null, models: {}, tool: null, ...silent }, agents: [] };
  assert.deepEqual(await collector().collect("t1c"), empty);
  mkdirSync(join(home, ".claude", folder(NEW), "subagents"), { recursive: true });
  assert.deepEqual(await collector().collect("t1c"), empty);
});

test("files it can't understand are unreadable, never zeros", async () => {
  write("projects/.keep", "");
  for (const fields of [{ sessionId: "../../etc" }, { sessionId: undefined }, { entrypoint: undefined }, { startedAt: undefined }]) {
    register(claude, fields);
    assert.deepEqual(await collector().collect("t1c"), { state: "unreadable" }, JSON.stringify(fields));
  }
  for (const content of ["", "{", '{"sessionId":', "[]", "null"]) {
    write(`sessions/${claude.pid}.json`, content);
    assert.deepEqual(await collector().collect("t1c"), { state: "unreadable" }, `registry: ${content}`);
  }
  register(claude);
  main(lines(said("msg_1", 1, { tokens_out: 5 })));
  assert.deepEqual(await collector().collect("t1c"), { state: "unreadable" }, "usage under another name");
});

test("/clear: former sessions nested in the registry are ignored", async () => {
  register(claude, { formerNames: [{ sessionId: OLD, name: "before" }] });
  main(lines(said("msg_1", 1, usage(1))), OLD);
  main(lines(said("msg_2", 2, usage(2))));
  const c = collector();
  assert.equal((await c.collect("t1c")).session.id, NEW);

  register(claude, { sessionId: SIDE });
  const next = await c.collect("t1c");
  assert.equal(next.session.id, SIDE);
  assert.deepEqual(next.main.models, {});
});

test("/clear with a subagent running: its transcript is still in the old folder", async () => {
  register(claude);
  meta("a1", {}, OLD); // This copy never gets marked finished.
  const before = transcript("a1", lines(said("msg_1", 1, usage(7))), OLD);
  const now = meta("a1", { finished: true });
  main(lines(asked(0, "Go")));
  const c = collector();
  const [agent, ...rest] = (await c.collect("t1c")).agents;
  assert.deepEqual(rest, []);
  assert.equal(agent.finished, true);
  assert.deepEqual(agent.models, { "claude-a": tokens(7) });

  renameSync(before, now.replace(".meta.json", ".jsonl"));
  assert.deepEqual((await c.collect("t1c")).agents[0].models, { "claude-a": tokens(7) });
});

test("a resumed subagent goes back to unfinished", async () => {
  register(claude);
  const c = collector();
  for (const fields of [{ finished: true }, {}, { finished: true }]) {
    meta("a1", fields);
    assert.equal((await c.collect("t1c")).agents[0].finished, fields.finished === true);
  }
});

test("claude -p in the same terminal is not the session", async () => {
  write("projects/.keep", "");
  register(print, { sessionId: SIDE, entrypoint: "sdk-cli", startedAt: START - 1000 });
  assert.equal((await collector().collect("t1c")).state, "none");
  register(claude);
  assert.equal((await collector().collect("t1c")).session.id, NEW);
  register(print, { sessionId: SIDE, startedAt: START + 1000 });
  assert.equal((await collector().collect("t1c")).session.id, NEW, "the oldest wins");
});

test("the terminal comes from the environment, not from the arguments", async () => {
  write("projects/.keep", "");
  register(other, { sessionId: SIDE });
  assert.equal((await collector().collect("t1c")).state, "none", "another process that mentions this terminal");
  assert.equal((await collector().collect("t2")).session.id, SIDE);
  register(claude);
  assert.equal((await collector().collect("t1c")).session.id, NEW, "a later variable that mentions another one");
});

test("only the system's tools run", async () => {
  register(claude);
  main(lines(said("msg_1", 1, usage(1))));
  meta("a1");
  for (const name of ["ps", "tr", "grep", "awk", "stat", "tail"]) chmodSync(write(`bin/${name}`, "#!/bin/sh\nexit 1\n"), 0o755);
  env = { ...process.env, PATH: `${join(home, ".claude/bin")}:${process.env.PATH}` };
  const result = await collector().collect("t1c");
  assert.equal(result.agents.length, 1);
  assert.deepEqual(result.main.models, { "claude-a": tokens(1) });
});

test("pickSession", () => {
  const entry = { sessionId: NEW, startedAt: 1, entrypoint: "cli", status: "idle", cwd: "/private" };
  assert.deepEqual(pickSession([entry]), { id: NEW, startedAt: 1, status: "idle" });
  assert.equal(pickSession([]), undefined);
  assert.equal(pickSession([null]), null);
  assert.equal(pickSession([null, { ...entry, entrypoint: undefined, startedAt: 0 }, { ...entry, sessionId: "x", startedAt: 0 }, entry]).id, NEW, "a valid one is enough");
  assert.equal(pickSession([null, { ...entry, entrypoint: "sdk-cli" }]), null, "the broken one may be the session");
});

test("tokens count once per message, with its last value, and per model", async () => {
  register(claude);
  main(lines(
    said("msg_1", 1, usage(1, 5, 6, 7)), said("msg_1", 2, usage(30, 5, 6, 7), tool("Bash", { command: "ls" })),
    said("msg_2", 3, usage(4), undefined, "claude-b"), said("msg_3", 4, usage(2, 1, 1, 1)),
    said("msg_4", 5, usage(0), undefined, "<synthetic>"),
  ));
  assert.deepEqual((await collector().collect("t1c")).main.models, { "claude-a": tokens(32, 6, 7, 8), "claude-b": tokens(4) });
});

test("the usage panel's totals match the transcripts", async () => {
  register(claude);
  main(lines(said("msg_1", 1, usage(10, 1, 2, 3)), said("msg_2", 2, usage(1), undefined, "claude-b")));
  meta("a1");
  transcript("a1", lines(said("msg_3", 1, usage(2)), said("msg_3", 2, usage(20, 1, 1, 1))));
  assert.deepEqual(usageByModel(await collector().collect("t1c")), [
    { model: "claude-a", ...tokens(30, 2, 3, 4), agents: [{ id: "a1", type: "Explore", task: "Task a1", ...tokens(20, 1, 1, 1) }, { id: "main", type: "main", task: "", ...tokens(10, 1, 2, 3) }] },
    { model: "claude-b", ...tokens(1), agents: [{ id: "main", type: "main", task: "", ...tokens(1) }] },
  ]);
});

test("text and tool data that imitate usage are not counted", async () => {
  register(claude);
  const fake = { type: "assistant", timestamp: at(9999), message: { id: "msg_x", model: "fake", usage: usage(999), content: tool("Fake", {}) } };
  main(lines(
    asked(1, JSON.stringify(fake), { toolUseResult: fake }),
    { ...said("msg_1", 2, usage(3), [{ type: "text", text: `${JSON.stringify(fake)} \\` }, ...tool("mcp__x__y", { ...fake, usage: usage(888), file_path: "/x/hidden.txt" })]), wireToolInputs: { toolu_1: fake }, diagnostics: { usage: usage(666) } },
    asked(3, "done", { toolUseResult: { usage: usage(777) } }),
  ));
  const { main: result } = await collector().collect("t1c");
  assert.deepEqual(result, { first: START + 1000, last: START + 3000, models: { "claude-a": tokens(3) }, tool: { name: "mcp__x__y", file: null }, ...silent, reply: reply(3) });
});

test("a half-written last line waits for the next run", async () => {
  register(claude);
  const next = lines(said("msg_2", 2, usage(20)));
  for (const cut of [40, next.length - 20, next.length - 2]) {
    const file = main(lines(said("msg_1", 1, usage(10))) + next.slice(0, cut));
    const c = collector();
    assert.deepEqual((await c.collect("t1c")).main.models, { "claude-a": tokens(10) }, `cut at ${cut}`);
    appendFileSync(file, next.slice(cut));
    assert.deepEqual((await c.collect("t1c")).main.models, { "claude-a": tokens(30) });
  }
});

test("a missing field skips that message only", async () => {
  register(claude);
  const noId = said(undefined, 2, usage(100)), noUsage = said("msg_3", 3), noTime = { ...said("msg_4", 4, usage(5)), timestamp: undefined };
  const noCache = said("msg_5", 5, { output_tokens: 1 });
  main(lines(said("msg_1", 1, usage(10)), noId, noUsage, noTime, noCache));
  const { main: result } = await collector().collect("t1c");
  assert.deepEqual(result.models, { "claude-a": tokens(16) });
  assert.equal(result.last, START + 5000);
});

test("a format that changed is unreadable", async () => {
  register(claude);
  const answer = said("msg_1", 2, usage(5), tool("Bash", {})), result = asked(3, [{ type: "tool_result", tool_use_id: "toolu_1", content: "ok" }]);
  const conversation = [asked(1, "Go"), answer, result, asked(4, "And?"), said("msg_2", 5, usage(5))];
  const rename = (from, to) => (entry) => Object.fromEntries(Object.entries(entry).map(([key, value]) => [key === from ? to : key, value]));
  const changes = {
    "a space after colons": conversation.map((entry) => JSON.stringify(entry, null, 1).replaceAll(/\n */g, " ") + "\n").join(""),
    "type renamed": lines(...conversation.map(rename("type", "kind"))),
    "timestamp renamed": lines(...conversation.map(rename("timestamp", "time"))),
    "message renamed": lines(...conversation.map(rename("message", "msg"))),
    "assistant renamed": lines(...conversation.map((entry) => (entry.type === "assistant" ? { ...entry, type: "model" } : entry))),
    "only tool results": lines(asked(1, "Go"), result, asked(4, "And?"), result),
  };
  for (const [name, content] of Object.entries(changes)) {
    main(content);
    assert.deepEqual(await collector().collect("t1c"), { state: "unreadable" }, name);
  }
  main(lines(...conversation));
  meta("a1");
  transcript("a1", changes["type renamed"]);
  assert.deepEqual(await collector().collect("t1c"), { state: "unreadable" }, "in a subagent");
});

test("a session without answers yet is not an error", async () => {
  register(claude);
  const command = [asked(1, "<command-name>/model</command-name>"), asked(2, "<local-command-stdout>Done</local-command-stdout>")];
  const sessions = {
    "an empty file": "",
    "no prompt": lines({ type: "mode", mode: "normal", sessionId: NEW }, { type: "session-owner", sessionId: NEW }),
    "a half-written first line": '{"type":"mo',
    "the first prompt": lines({ type: "mode", mode: "normal", sessionId: NEW }, asked(1, "Go")),
    "interrupted prompts": lines(...[1, 2, 3, 4].flatMap((n) => [asked(n, "Go"), asked(n, [{ type: "text", text: "[Request interrupted by user]" }])])),
    "slash commands": lines(...command, ...command, ...command),
    "an API error": lines(asked(1, "Go"), said("msg_1", 2, usage(0), undefined, "<synthetic>")),
    "a request without its answer": lines(asked(1, "Go"), { type: "api-request-blob", sessionId: NEW, hash: "h", message: { role: "assistant", content: "x" } }),
  };
  for (const [name, content] of Object.entries(sessions)) {
    main(content);
    const result = await collector().collect("t1c");
    assert.equal(result.state, "empty", name);
    assert.deepEqual(result.main.models, {});
  }
});

test("a transcript that can't be read keeps its data, and is tried again", { skip: process.getuid() === 0 && "root can read everything" }, async () => {
  register(claude);
  main(lines(said("msg_1", 1, usage(1))));
  meta("a1");
  const file = transcript("a1", lines(said("msg_2", 1, usage(2))));
  chmodSync(file, 0);
  assert.deepEqual(await collector().collect("t1c"), { state: "unreadable" }, "nothing known about it");
  chmodSync(file, 0o600);
  const c = collector();
  const models = async () => (await c.collect("t1c")).agents[0].models;
  await models();
  appendFileSync(file, lines(said("msg_3", 2, usage(3))));
  chmodSync(file, 0);
  assert.deepEqual(await models(), { "claude-a": tokens(2) });
  assert.deepEqual(await models(), { "claude-a": tokens(2) });
  chmodSync(file, 0o600);
  assert.deepEqual(await models(), { "claude-a": tokens(5) });
});

test("a transcript that stays unreadable is reported after the third failure in a row", { skip: process.getuid() === 0 && "root can read everything" }, async () => {
  register(claude);
  main(lines(said("msg_1", 1, usage(1))));
  for (const id of ["a1", "a2"]) meta(id);
  const files = ["a1", "a2"].map((id) => transcript(id, lines(said(`msg_${id}`, 1, usage(2)))));
  const c = collector();
  const state = async () => (await c.collect("t1c")).state;
  const lock = (file) => { appendFileSync(file, lines(said("msg_9", 2, usage(3)))); chmodSync(file, 0); };
  assert.equal(await state(), "ok");
  lock(files[0]);
  assert.deepEqual([await state(), await state()], ["ok", "ok"]);
  chmodSync(files[0], 0o600);
  lock(files[1]);
  assert.deepEqual([await state(), await state(), await state(), await state()], ["ok", "ok", "unreadable", "unreadable"], "counted for each file");
  chmodSync(files[1], 0o600);
  assert.equal(await state(), "ok");
  lock(files[1]);
  assert.deepEqual([await state(), await state(), await state()], ["ok", "ok", "unreadable"], "a good read starts the count again");
});

test("a transcript that vanishes before it's read keeps its data", async () => {
  register(claude);
  main(lines(said("msg_1", 1, usage(1))));
  meta("a1");
  const file = transcript("a1", lines(said("msg_2", 1, usage(2))));
  let vanish = false;
  const c = collector({ exec: (command, args, options) => {
    if (vanish && args[1] === READ) unlinkSync(file);
    return exec(command, args, options);
  } });
  await c.collect("t1c");
  appendFileSync(file, lines(said("msg_3", 2, usage(3))));
  vanish = true;
  assert.deepEqual((await c.collect("t1c")).agents[0].models, { "claude-a": tokens(2) });
});

test("the newest copy of a session's files wins", async () => {
  register(claude);
  const copies = { "-a": [100, "Old"], "-b": [300, "New"], "-c": [200, "Older"] };
  for (const [project, [seconds, task]] of Object.entries(copies)) {
    const base = `${folder(NEW, project)}/subagents/agent-a1`;
    const files = [write(`${base}.jsonl`, lines(said("msg_1", 1, usage(seconds)))), write(`${base}.meta.json`, JSON.stringify({ agentType: "Explore", description: task }))];
    for (const file of files) utimesSync(file, START / 1000 + seconds, START / 1000 + seconds);
  }
  const [agent] = (await collector().collect("t1c")).agents;
  assert.deepEqual([agent.task, agent.models], ["New", { "claude-a": tokens(300) }]);
});

test("only hex agent ids count, so none can be taken for the main session", async () => {
  register(claude);
  main(lines(said("msg_1", 1, usage(1))));
  meta("main");
  transcript("main", lines(said("msg_2", 1, usage(50))));
  const result = await collector().collect("t1c");
  assert.equal(result.state, "empty");
  assert.deepEqual(result.main.models, { "claude-a": tokens(1) });
});

test("a half-written or empty meta.json keeps what it said before", async () => {
  register(claude);
  meta("a1", { description: "Kept" });
  meta("b2");
  const c = collector();
  await c.collect("t1c");
  for (const content of ['{"agentType":', ""]) {
    write(`${folder(NEW)}/subagents/agent-a1.meta.json`, content);
    assert.equal((await c.collect("t1c")).agents.find(({ id }) => id === "a1")?.task, "Kept", content);
  }
  assert.deepEqual((await collector().collect("t1c")).agents.map(({ id }) => id), ["b2"]);
});

test("the current tool, with a file name for file tools only", async () => {
  register(claude);
  const cases = [
    ["Read", { file_path: "/Users/me/my app/a \"b\" \\ ñ.md" }, "a \"b\" \\ ñ.md"],
    ["Edit", { replace_all: false, file_path: "/x/a.js", old_string: "file_path", new_string: "y" }, "a.js"],
    ["Write", { file_path: "b.js", content: "/x/c.js" }, "b.js"],
    ["NotebookEdit", { notebook_path: "/x/n.ipynb", new_source: "z" }, "n.ipynb"],
    ["Read", {}, null],
    ["Grep", { file_path: "/x/private.txt" }, null],
    ["Bash", { command: "cat /x/private.txt" }, null],
  ];
  for (const [name, input, file] of cases) {
    main(lines(said("msg_1", 1, usage(1), tool("Glob", {})), said("msg_2", 2, usage(1), tool(name, input)), asked(3, "ok")));
    assert.deepEqual((await collector().collect("t1c")).main.tool, { name, file }, name);
  }
});

test("no current tool once a later message doesn't call one", async () => {
  register(claude);
  const call = said("msg_1", 1, usage(1), tool("Bash", {}));
  const current = async (...entries) => {
    main(lines(call, ...entries));
    return (await collector().collect("t1c")).main.tool?.name ?? null;
  };
  assert.equal(await current(asked(2, "ok")), "Bash");
  assert.equal(await current(said("msg_1", 2, usage(1))), "Bash", "another block of the same message");
  assert.equal(await current(asked(2, "ok"), said("msg_2", 3, usage(1))), null);
  assert.equal(await current(said("msg_2", 3, usage(1)), ...[4, 5, 6, 7, 8, 9].map((n) => asked(n, "ok"))), null);
  assert.equal(await current(said("msg_2", 3, usage(1)), said("msg_2", 4, usage(1), tool("Grep", {}))), "Grep");
});

test("text from meta.json keeps its escapes", async () => {
  register(claude);
  meta("a1", { description: 'Fix "a\\b"\tñ {"finished":true} \u2028', nested: { finished: true, agentType: "x" } });
  const [agent] = (await collector().collect("t1c")).agents;
  assert.deepEqual([agent.task, agent.type, agent.finished], ['Fix "a\\b"\tñ {"finished":true} \u2028', "Explore", false]);
});

test("nothing else leaves the shell", async () => {
  register(claude, { cwd: `/${SECRET}`, name: SECRET, messagingSocketPath: `/tmp/${SECRET}`, formerNames: [{ sessionId: OLD, name: SECRET, status: SECRET }], peerFeatures: [SECRET] });
  main(lines(asked(1, `prompt ${SECRET}`), said("msg_1", 2, usage(1), [{ type: "text", text: SECRET }, ...tool("Bash", { command: `curl -H ${SECRET}`, description: SECRET })]), asked(3, "ok", { toolUseResult: { stdout: SECRET } })));
  meta("a1", { worktreePath: `/${SECRET}`, worktreeBranch: "agent-branch", extra: { description: SECRET } });
  transcript("a1", lines(asked(1, `prompt ${SECRET}`), said("msg_2", 2, usage(1), tool(`Bash ${SECRET}`, {})), said("msg_3", 3, usage(1), tool("Read", { file_path: `/${SECRET}/a.js` }))));
  const c = collector();
  const [agent] = (await c.collect("t1c")).agents;
  assert.deepEqual([agent.tool, agent.worktree], [{ name: "Read", file: "a.js" }, "agent-branch"]);
  write(`sessions/${claude.pid}.json`, `{"cwd":"/${SECRET}","name":"${SECRET}`);
  write(`${folder(NEW)}/subagents/agent-a1.meta.json`, `{"description":"${SECRET}`);
  await c.collect("t1c");
  await Promise.all(lookups);
  assert.ok(outputs.length >= 5);
  for (const output of outputs) {
    assert.ok(!output.includes(SECRET));
    for (const word of ["prompt", "curl", "TOKEN", "HC_TERMINAL_ID", "t77", "toolu_1", OLD]) assert.ok(!output.includes(word), word);
  }
});

test("only changed transcripts are read again", async () => {
  register(claude);
  main(lines(said("msg_1", 1, usage(1))));
  meta("a1");
  meta("b2");
  const file = transcript("a1", lines(said("msg_2", 1, usage(1))));
  transcript("b2", lines(said("msg_3", 1, usage(1))));
  const c = collector();
  const first = await c.collect("t1c");
  assert.equal(calls.flat().filter((path) => path.endsWith(".jsonl")).length, 3);

  calls = [];
  assert.equal(await c.collect("t1c"), first, "the same object when nothing changed");
  assert.deepEqual(calls, ["list"]);

  calls = [];
  appendFileSync(file, lines(said("msg_4", 2, usage(5))));
  assert.deepEqual((await c.collect("t1c")).agents[0].models, { "claude-a": tokens(6) });
  assert.deepEqual(calls, ["list", [`./${PROJECT}/${NEW}/subagents/agent-a1.jsonl`]]);
});

test("a big transcript that grows is read again every 10 s, or once its agent finishes", async () => {
  let now = 0;
  register(claude);
  main(lines(said("msg_1", 1, usage(1))));
  meta("a1");
  const file = transcript("a1", lines({ type: "attachment", text: "x".repeat(20e6) }, said("msg_2", 1, usage(1))));
  const c = collector({ now: () => now });
  const grow = async (n) => {
    appendFileSync(file, lines(said(`msg_${n}`, n, usage(1))));
    return (await c.collect("t1c")).agents[0].models["claude-a"].output;
  };
  assert.equal(await grow(3), 2);
  now = 9999;
  assert.equal(await grow(4), 2);
  now = 10000;
  assert.equal(await grow(5), 4);
  assert.equal(await grow(6), 4);
  now = -3600e3;
  assert.equal(await grow(7), 6, "the clock went back");
  assert.equal(await grow(8), 6);
  meta("a1", { finished: true });
  assert.equal(await grow(9), 8);
});

test("runs don't overlap, and a stuck one is dropped after 10 s", async () => {
  let now = 0;
  const pending = [];
  const c = collector({ now: () => now, exec: (_command, _args, options) => new Promise((done) => pending.push({ done, options })) });
  const stuck = c.collect("t1c");
  assert.equal(pending[0].options.timeout, 9500, "a hung script fails before its run is dropped");
  assert.equal(await c.collect("t1c"), null);
  now = 9999;
  assert.equal(await c.collect("t1c"), null);
  assert.equal(pending.length, 1);

  now = 10000;
  const retry = c.collect("t1c");
  assert.equal(pending.length, 2);
  pending[0].done({ code: 0, stdout: "", stderr: "" });
  assert.equal(await stuck, null, "the dropped run says nothing");
  assert.equal(await c.collect("t1c"), null, "and doesn't unlock the new one");
  pending[1].done({ code: 0, stdout: "", stderr: "" });
  assert.deepEqual(await retry, { state: "none" });
});

test("after the clock goes back, a hung script still has its time limit", async () => {
  let now = 3600e3;
  const pending = [];
  const c = collector({ now: () => now, exec: (_command, _args, options) => new Promise((done) => pending.push({ done, options })) });
  c.collect("t1c");
  now = 0;
  pending[0].done({ code: 0, stdout: `S\t${NEW}\t1\tcli\tbusy\n`, stderr: "" });
  await new Promise((done) => setImmediate(done));
  assert.equal(pending[1].options.timeout, 9500);
});

test("a failure keeps the last good result until the third in a row", async () => {
  const file = main(lines(said("msg_1", 1, usage(1))));
  let broken = null;
  const c = collector({ exec: (command, args, options) => (broken === "exec" || (broken === "read" && args[1] === READ) ? Promise.reject(new Error("timeout")) : exec(command, args, options)) });
  const ways = {
    exec: () => { broken = "exec"; },
    read: () => { broken = "read"; appendFileSync(file, lines(said("msg_1", 1, usage(1)))); },
    "half registry": () => write(`sessions/${claude.pid}.json`, '{"sessionId":'),
    "empty registry": () => write(`sessions/${claude.pid}.json`, ""),
  };
  for (const [name, fail] of Object.entries(ways)) {
    const repair = () => { broken = null; register(claude); };
    repair();
    const good = await c.collect("t1c");
    assert.equal(good.state, "empty", name);
    fail();
    assert.equal(await c.collect("t1c"), good, name);
    assert.equal(await c.collect("t1c"), good, name);
    repair();
    assert.equal((await c.collect("t1c")).state, "empty", `${name}: a good run starts the count again`);
    fail();
    assert.equal((await c.collect("t1c")).state, "empty", name);
    assert.equal((await c.collect("t1c")).state, "empty", name);
    assert.deepEqual(await c.collect("t1c"), { state: "unreadable" }, name);
    assert.deepEqual(await c.collect("t1c"), { state: "unreadable" }, name);
  }
});

test("a failure is unreadable at once when there is nothing good to keep", async () => {
  register(claude);
  main(lines(said("msg_1", 1, usage(1))));
  let fail = true;
  const c = collector({ exec: (...args) => (fail ? Promise.reject(new Error("timeout")) : exec(...args)) });
  assert.deepEqual(await c.collect("t1c"), { state: "unreadable" });
  fail = false;
  assert.equal((await c.collect("t1c")).state, "empty");
  fail = true;
  assert.deepEqual(await c.collect("t2"), { state: "unreadable" }, "another terminal");
  fail = false;
  assert.equal((await c.collect("t1c")).session.id, NEW);
  register(claude, { sessionId: SIDE });
  main("{}\n", SIDE);
  assert.deepEqual(await c.collect("t1c"), { state: "unreadable" }, "another session");
});

test("one failed parallel read doesn't throw away the others", async () => {
  register(claude);
  main(lines(said("msg_1", 1, usage(1))));
  meta("a1");
  transcript("a1", lines(said("msg_2", 1, usage(2))));
  let fail = true;
  const c = collector({ exec: (command, args, options) => (fail && args[1] === READ && args.at(-1).includes("agent-a1") ? Promise.reject(new Error("timeout")) : exec(command, args, options)) });
  assert.deepEqual(await c.collect("t1c"), { state: "unreadable" });
  fail = false;
  calls = [];
  assert.equal((await c.collect("t1c")).state, "ok");
  assert.deepEqual(calls, ["list", [`./${PROJECT}/${NEW}/subagents/agent-a1.jsonl`]]);
});

test("nothing runs while the panel isn't visible", async () => {
  assert.equal(await collector().collect("t1c", { visible: false }), null);
  assert.deepEqual(calls, []);
});

const compacted = (seconds) => ({ type: "system", subtype: "compact_boundary", content: "Conversation compacted", timestamp: at(seconds), compactMetadata: { trigger: "manual", preTokens: 999 } });
const about = async () => {
  const { reply: value, compacted: is } = (await collector().collect("t1c")).main;
  return value && [value.model, value.effort, value.context, is];
};

test("model, effort and context come from the last real reply", async () => {
  register(claude);
  const last = { ...said("msg_2", 3, usage(1, 2, 30, 400), undefined, "claude-b"), effort: "high" };
  const first = { ...said("msg_1", 1, usage(900, 1, 1, 1)), effort: "low" };
  const cases = [
    ["not the one with the most output", [first, last], ["claude-b", "high", 433, false]],
    ["the last line of a message wins", [first, last, { ...last, message: { ...last.message, usage: usage(5, 2, 30, 400) } }], ["claude-b", "high", 437, false]],
    ["synthetic messages don't count", [last, { ...said("msg_3", 4, usage(0), undefined, "<synthetic>"), effort: "low" }], ["claude-b", "high", 433, false]],
    ["no effort, not the former one", [first, { ...last, effort: undefined }], ["claude-b", null, 433, false]],
    ["an effort that isn't a word", [{ ...last, effort: "a b\t" }], ["claude-b", null, 433, false]],
    ["an effort inside a tool's input", [{ ...said("msg_2", 3, usage(1), tool("Bash", { effort: "max" })), toolUseResult: { effort: "max" } }], ["claude-a", null, 1, false]],
    ["nothing said yet", [asked(1, "Go")], null],
    ["only a synthetic message", [asked(1, "Go"), said("msg_1", 2, usage(0), undefined, "<synthetic>")], null],
  ];
  for (const [name, entries, expected] of cases) {
    main(lines(...entries));
    assert.deepEqual(await about(), expected, name);
  }
});

test("after a compaction there is no context until the next reply", async () => {
  register(claude);
  const before = { ...said("msg_1", 1, usage(10)), effort: "high" }, after = said("msg_2", 9, usage(3));
  const unknown = ["claude-a", "high", null, true], prompts = (count) => Array.from({ length: count }, (_, i) => asked(3 + i / 100, "x".repeat(1000)));
  const cases = [
    ["just now", [before, compacted(2)], unknown],
    ["many lines ago", [before, compacted(2), ...prompts(1500)], unknown],
    ["then a synthetic message", [before, compacted(2), ...prompts(9), said("msg_x", 8, usage(0), undefined, "<synthetic>")], unknown],
    ["then a reply", [before, compacted(2), after], ["claude-a", null, 3, false]],
    ["then a reply, many lines ago", [before, compacted(2), after, ...prompts(1500)], ["claude-a", null, 3, false]],
    ["twice", [before, compacted(2), after, compacted(10)], ["claude-a", null, null, true]],
    ["a half-written reply after it", [before, compacted(2), ...prompts(9)], unknown, JSON.stringify(after).slice(0, -20)],
    ["only mentioned", [before, asked(2, JSON.stringify(compacted(2)), { toolUseResult: compacted(2) })], ["claude-a", "high", 10, false]],
  ];
  for (const [name, entries, expected, half = ""] of cases) {
    main(lines(...entries) + half);
    assert.deepEqual(await about(), expected, name);
  }
  main(lines(before, compacted(2)));
  assert.deepEqual((await collector().collect("t1c")).main.models, { "claude-a": tokens(10) }, "the totals stay");
});

test("a compaction doesn't hide a format that changed", async () => {
  register(claude);
  main(lines(asked(1, "Go"), { ...said("msg_1", 2, usage(5)), type: "model" }, compacted(3), ...[4, 5, 6, 7, 8, 9].map((n) => asked(n, "Go"))));
  assert.deepEqual(await collector().collect("t1c"), { state: "unreadable" });
});

test("huge lines are read in full, and soon", async () => {
  register(claude);
  const code = '  "key": "va\\\\lue",\n\tconst x = {"a": [1]};\n\\', long = code.repeat(1e6 / code.length);
  main(lines(
    asked(1, "Go"), said("msg_1", 2, usage(5), [{ type: "text", text: long }, ...tool("Write", { content: long, file_path: "/x/a.js" })]),
    asked(3, [{ type: "tool_result", tool_use_id: "toolu_1", content: long }]), asked(4, long, { toolUseResult: { file: long } }),
  ));
  meta("a1", { description: 'Say "hi\\" and \\\\' });
  const started = performance.now(), { main: result, agents } = await collector().collect("t1c");
  assert.ok(performance.now() - started < 5000);
  assert.deepEqual(result, { first: START + 1000, last: START + 4000, models: { "claude-a": tokens(5) }, tool: { name: "Write", file: "a.js" }, ...silent, reply: reply(5) });
  assert.equal(agents[0].task, 'Say "hi\\" and \\\\');
});

test("long runs of numbers and backslashes don't slow it down", async () => {
  register(claude);
  for (const [name, data] of Object.entries({ numbers: Array(5e5).fill(1), backslashes: "\\".repeat(5e5) })) {
    main(lines(asked(1, "Go", { toolUseResult: { data } }), said("msg_1", 2, usage(5), tool("Write", { data, file_path: "/x/a.js" }))));
    const started = performance.now(), { main: result } = await collector().collect("t1c");
    assert.ok(performance.now() - started < 5000, name);
    assert.deepEqual(result, { first: START + 1000, last: START + 2000, models: { "claude-a": tokens(5) }, tool: { name: "Write", file: "a.js" }, ...silent, reply: reply(5) }, name);
  }
});

test("a program left behind ends on its own", async () => {
  const left = (script) => new Promise((done) => {
    const endless = script.replace(/awk '/, "awk 'BEGIN { while (1) x++ } ");
    assert.notEqual(endless, script);
    write("projects/-p/s.jsonl", lines({ cwd: home }));
    const started = performance.now();
    execFile("/bin/sh", ["-c", endless.replace("ulimit -t 10", "ulimit -t 1").replace("ulimit -t 2", "ulimit -t 1"), "subagents", home, "./-p/s.jsonl"], { timeout: 20000 }, (error) => done([performance.now() - started, error?.killed]));
  });
  for (const script of [BRANCH, READ]) {
    assert.match(script, /^ulimit -t \d+/m);
    const [ms, killed] = await left(script);
    assert.ok(!killed && ms < 15000, `${ms}`);
  }
});

test("CDPATH doesn't send the scripts to another folder", async () => {
  register(claude);
  main(lines(said("msg_1", 1, usage(1))));
  meta("a1");
  const good = await collector().collect("t1c");
  for (const path of ["sessions", "projects"]) mkdirSync(join(home, "other", path), { recursive: true });
  for (const CDPATH of [".", join(home, "other")]) {
    env = { ...process.env, CDPATH };
    outputs = [];
    assert.deepEqual(await collector().collect("t1c"), good, CDPATH);
    for (const output of outputs) assert.ok(!output.includes(home));
  }
});
