// Runs the scripts and keeps what they said about files that haven't changed. `exec` comes in as an argument, so
// Node can test this without Herdr.
import { Branches, branchName } from "./branches.js";
import { statusOf } from "./model.js";
import { LIST, READ } from "./script.js";

const RUN_MS = 10000;
const EXEC_MS = RUN_MS - 500; // A script that hangs fails before its run is dropped, so the failure counts.
const FAILURES = 3; // In a row, before a good result is given up.
const BIG = 20e6, BIG_MS = 10000; // Reading a big transcript again on every refresh would keep a core busy.
const READERS = 4; // Reading is all CPU: four processes load the largest session seen (about 750 MB) in under 2 s.
const TERMINAL = /^t[0-9a-z]+$/;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const TRANSCRIPT = /^\.\/[^/]+\/(?:[0-9a-f-]{36}|[0-9a-f-]{36}\/subagents\/agent-([0-9a-f]+))\.jsonl$/;
const META = /\/agent-([0-9a-f]+)\.meta\.json$/;
const EMPTY = { first: null, last: null, models: {}, tool: null, reply: null, compacted: false };

const text = (value) => (typeof value === "string" && value ? value : null);
const time = (value) => Date.parse(value) || null;
// The scripts take JSON's escapes out of the way as control characters, which JSON itself can't contain.
const decode = (raw = "") => {
  try { return text(JSON.parse(`"${raw.replaceAll("\u0001", '\\"').replaceAll("\u0002", "\\\\")}"`)); } catch { return null; }
};

/** The session a terminal shows: undefined when Claude isn't there, null when its files can't be understood. */
export function pickSession(registry) {
  // `claude -p` run inside the session has the same terminal, but another entrypoint.
  const [entry] = registry.filter((entry) => entry?.entrypoint === "cli" && UUID.test(entry.sessionId) && Number.isFinite(entry.startedAt))
    .sort((a, b) => a.startedAt - b.startedAt);
  if (entry) return { id: entry.sessionId, startedAt: entry.startedAt, status: text(entry.status) };
  return registry.some((entry) => !text(entry?.entrypoint) || entry.entrypoint === "cli") ? null : undefined;
}

function parseList(stdout) {
  const registry = [], rows = new Map(), metas = new Map(), transcripts = new Map();
  const keepNewest = (map, id, file) => { if (!(map.get(id)?.ms > file.ms)) map.set(id, file); };
  for (const line of stdout.split("\n")) {
    const [kind, ...row] = line.split("\t");
    if (kind === "S") {
      const [sessionId, startedAt, entrypoint, status] = row;
      registry.push(row.length ? { sessionId, startedAt: startedAt ? Number(startedAt) : NaN, entrypoint, status } : null);
    } else if (kind === "A") {
      const [path, type, task, model, parent, finished, stopped, worktree] = row;
      rows.set(path, { type: decode(type) ?? "agent", task: decode(task) ?? "", parent: text(parent), model: decode(model), finished: finished === "true", stopped: stopped === "true",
        worktree: branchName(decode(worktree)) });
    }
    const [, stamp, size, mtime, inode, path] = /^F ((\d+):(\d+):(\d+)) (.+)$/.exec(line) ?? [];
    if (!path) continue;
    const file = { path, stamp, size: Number(size), inode, ms: mtime * 1000 };
    const meta = META.exec(path), transcript = TRANSCRIPT.exec(path);
    if (meta) keepNewest(metas, meta[1], file);
    else if (transcript) keepNewest(transcripts, transcript[1] ?? "main", file);
  }
  // `fields` is missing for an empty or half-written meta.json.
  for (const file of metas.values()) file.fields = rows.get(file.path);
  return { registry, metas, transcripts };
}

function parseRead(stdout) {
  const files = new Map(), failed = [];
  for (const line of stdout.split("\n")) {
    const [kind, path, ...rest] = line.split("\t");
    if (kind === "T") {
      const [first, last, odd, tool, file, model, effort, context, compacted] = rest;
      files.set(path, { first: time(first), last: time(last), models: {}, odd: odd === "1", tool: tool ? { name: tool, file: decode(file) } : null,
        reply: model ? { model, effort: text(effort), context: context ? Number(context) : null } : null, compacted: compacted === "1" });
    } else if (kind === "U") {
      const [model, ...counts] = rest;
      const [output, input, cacheRead, cacheWrite] = counts.map(Number);
      files.get(path).models[model] = { output, input, cacheRead, cacheWrite };
    } else if (kind === "E") failed.push(path);
  }
  return { files, failed };
}

/** Splits files into groups of similar size, so the processes finish together. */
function share(files) {
  const groups = Array.from({ length: Math.min(READERS, files.length) }, () => ({ size: 0, paths: [] }));
  for (const file of [...files].sort((a, b) => b.size - a.size)) {
    const group = groups.reduce((a, b) => (b.size < a.size ? b : a));
    group.size += file.size;
    group.paths.push(file.path);
  }
  return groups.map((group) => group.paths);
}

export class Collector {
  constructor({ exec, home, now = Date.now }) {
    this.exec = exec;
    this.home = home;
    this.now = now;
    this.session = "";
    this.failures = 0;
    this.files = new Map(); // path -> { stamp, size, inode, at, data, failures }
    this.agents = new Map(); // id -> the fields used from its meta.json
    this.branches = new Branches({ exec, home, now });
  }

  /** Null when there is nothing new to say: not visible, a run is still going, or this run was dropped. The same
   *  object as the last time when nothing changed. `state` is "ok", "empty" (no subagents), "none" (no Claude in this
   *  terminal) or "unreadable". A run that fails repeats the last good result, up to twice in a row, and so
   *  does one that can't read a transcript it read before. */
  async collect(terminal, { visible = true } = {}) {
    const started = this.now();
    if (!visible || (this.run && started - this.run.started < RUN_MS)) return null;
    const run = (this.run = { started });
    let result;
    try { result = await this.read(terminal); } catch { result = { state: "unreadable" }; }
    if (this.run !== run) return null; // It took too long, and another run took over.
    this.run = null;
    if (result.state !== "unreadable") {
      this.failures = 0;
      this.good = { terminal, session: this.session };
    } else if (this.good?.terminal === terminal && this.good.session === this.session && ++this.failures < FAILURES) {
      return this.result;
    } else this.good = null;
    const key = JSON.stringify(result);
    if (key !== this.key) { this.key = key; this.result = result; }
    return this.result;
  }

  async sh(script, ...args) {
    const timeout = Math.min(EXEC_MS, Math.max(1, this.run.started + EXEC_MS - this.now())); // The clock may have gone back.
    const { code, stdout } = await this.exec("/bin/sh", ["-c", script, "subagents", this.home, ...args], { timeout });
    if (code !== 0) throw new Error(`The script ended with ${code}`);
    return stdout;
  }

  /** Whether a transcript must be read again. */
  isStale(id, { path, stamp, size, inode }, metas) {
    const file = this.files.get(path);
    if (!file || file.stamp === stamp) return !file;
    const growing = file.inode === inode && size >= file.size && !metas.get(id)?.fields?.finished;
    return !(growing && size > BIG && Math.abs(this.now() - file.at) < BIG_MS);
  }

  async read(terminal) {
    if (!TERMINAL.test(terminal)) return { state: "none" };
    let list = parseList(await this.sh(LIST, terminal, this.session));
    const session = pickSession(list.registry);
    if (!session) return { state: session === null ? "unreadable" : "none" };
    if (session.id !== this.session) {
      // The first run, or /clear: only now is it known which session's files to list.
      this.session = session.id;
      this.agents.clear();
      // A subagent keeps its ID, but this may be another Claude in another folder.
      this.branches.forget("main");
      list = parseList(await this.sh(LIST, terminal, session.id));
    }
    const { metas, transcripts } = list;

    const stale = [...transcripts].filter(([id, file]) => this.isStale(id, file, metas)).map(([, file]) => file);
    const at = this.now(), tried = new Set(stale.map((file) => file.path));
    let failed = false;
    const reads = await Promise.all(share(stale).map((paths) => this.sh(READ, ...paths).then(parseRead).catch(() => { failed = true; })));
    const fresh = new Map(reads.flatMap((read) => [...(read?.files ?? [])]));
    const files = new Map();
    for (const { path, stamp, size, inode } of transcripts.values()) {
      const data = fresh.get(path);
      // One that vanished or couldn't be read keeps its data, and its old stamp, so the next run tries again.
      const file = data ? { stamp, size, inode, at, data, failures: 0 } : this.files.get(path);
      if (file && !data && tried.has(path)) file.failures++;
      if (file) files.set(path, file);
    }
    this.files = files;
    // What was read is kept above, so the next run only has to read the rest.
    if (failed || reads.some((read) => read.failed.some((path) => !files.has(path)))) return { state: "unreadable" };
    if ([...files.values()].some((file) => file.failures >= FAILURES)) {
      this.good = null; // Its failures were counted here: collect() doesn't have to wait for more.
      return { state: "unreadable" };
    }
    if ([...files.values()].some((file) => file.data.odd)) return { state: "unreadable" };

    const dataOf = (id) => files.get(transcripts.get(id)?.path)?.data ?? EMPTY;
    const agents = [];
    for (const [id, { ms, fields }] of metas) {
      if (fields) this.agents.set(id, { id, ...fields });
      const agent = this.agents.get(id); // An empty or half-written file keeps what it said before.
      if (!agent) continue;
      const { odd, first, last, ...data } = dataOf(id);
      // Until it writes its first line, it started when its meta.json did.
      agents.push({ ...agent, first: first ?? ms, last: last ?? ms, ...data });
    }
    if (metas.size && !agents.length) return { state: "unreadable" };
    const { odd, ...main } = dataOf("main");

    // The folder of an agent that ended may be on another branch by now.
    const live = agents.filter((agent) => ["working", "quiet"].includes(statusOf(agent, session.startedAt, at)));
    this.branches.follow(["main", ...live.map(({ id }) => id)].map((id) => [id, transcripts.get(id)?.path]).filter(([, path]) => path));
    for (const agent of [main, ...agents]) agent.branch = this.branches.of(agent.id ?? "main");
    return { state: agents.length ? "ok" : "empty", session, main, agents };
  }
}
