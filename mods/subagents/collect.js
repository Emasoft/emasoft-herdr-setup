// Runs the scripts and keeps what they said about files that haven't changed. `exec` comes in as an argument, so
// Node can test this without Herdr.
import { LIST, READ } from "./script.js";

const TIMEOUT_MS = 10000;
const READERS = 4; // Reading is all CPU: four processes load the largest session seen (about 750 MB) in under 2 s.
const TERMINAL = /^t[0-9a-z]+$/;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const TRANSCRIPT = /^\.\/[^/]+\/(?:[0-9a-f-]{36}|[0-9a-f-]{36}\/subagents\/agent-([0-9a-z]+))\.jsonl$/;
const META = /\/agent-([0-9a-z]+)\.meta\.json$/;
const EMPTY = { first: null, last: null, models: {}, tool: null, bad: 0 };

const text = (value) => (typeof value === "string" && value ? value : null);
const time = (value) => Date.parse(value) || null;
const parse = (json) => { try { return JSON.parse(json) ?? {}; } catch { return null; } };

/** The session a terminal shows: undefined when Claude isn't there, null when its files can't be understood. */
export function pickSession(registry) {
  if (registry.some((entry) => !entry || !text(entry.entrypoint))) return null;
  // `claude -p` run inside the session has the same terminal, but another entrypoint.
  const [entry] = registry.filter((entry) => entry.entrypoint === "cli").sort((a, b) => a.startedAt - b.startedAt);
  if (!entry) return undefined;
  if (!UUID.test(entry.sessionId) || !Number.isFinite(entry.startedAt)) return null;
  return { id: entry.sessionId, startedAt: entry.startedAt, status: text(entry.status) };
}

function parseList(stdout) {
  const registry = [], metas = new Map(), transcripts = new Map(), written = new Map();
  for (const line of stdout.split("\n")) {
    const [kind, path, json] = line.split("\t");
    if (kind === "S") registry.push(parse(path));
    else if (kind === "A" && META.test(path)) metas.set(META.exec(path)[1], parse(json));
    const [, stamp, mtime, file] = /^F (\d+:(\d+):\d+) (.+)$/.exec(line) ?? [];
    if (!file) continue;
    const ms = mtime * 1000;
    if (META.test(file)) written.set(META.exec(file)[1], ms);
    const match = TRANSCRIPT.exec(file);
    if (!match) continue;
    const id = match[1] ?? "main";
    if (!(transcripts.get(id)?.ms > ms)) transcripts.set(id, { path: file, stamp, ms, size: parseInt(stamp, 10) });
  }
  return { registry, metas, transcripts, written };
}

// The filter takes JSON's escapes out of the way as control characters, which JSON itself can't contain.
const decode = (raw) => parse(`"${raw.replaceAll("\u0001", '\\"').replaceAll("\u0002", "\\\\")}"`);

function parseRead(stdout) {
  const files = new Map();
  for (const line of stdout.split("\n")) {
    const [kind, path, ...rest] = line.split("\t");
    if (kind === "T") {
      const [first, last, bad, tool, file] = rest;
      files.set(path, { first: time(first), last: time(last), models: {}, bad: Number(bad), tool: tool ? { name: tool, file: text(file && decode(file)) } : null });
    } else if (kind === "U") {
      const [model, ...counts] = rest;
      const [output, input, cacheRead, cacheWrite] = counts.map(Number);
      files.get(path).models[model] = { output, input, cacheRead, cacheWrite };
    }
  }
  return files;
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
    this.files = new Map(); // path -> { stamp, data }
    this.agents = new Map(); // id -> the fields used from its meta.json
  }

  /** Null when there is nothing new to say: not visible, a run is still going, or this run was dropped. The same
   *  object as the last time when nothing changed. `state` is "ok", "empty" (no subagents), "none" (no Claude in this
   *  terminal) or "unreadable". */
  async collect(terminal, { visible = true } = {}) {
    const started = this.now();
    if (!visible || (this.run && started - this.run.started < TIMEOUT_MS)) return null;
    const run = (this.run = { started });
    let result;
    try { result = await this.read(terminal); } catch { result = { state: "unreadable" }; }
    if (this.run !== run) return null; // It took too long, and another run took over.
    this.run = null;
    const key = JSON.stringify(result);
    if (key !== this.key) { this.key = key; this.result = result; }
    return this.result;
  }

  async sh(script, ...args) {
    const { code, stdout } = await this.exec("/bin/sh", ["-c", script, "subagents", this.home, ...args], { timeout: TIMEOUT_MS });
    if (code !== 0) throw new Error(`The script ended with ${code}`);
    return stdout;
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
      list = parseList(await this.sh(LIST, terminal, session.id));
    }
    const { metas, transcripts, written } = list;

    const changed = [...transcripts.values()].filter(({ path, stamp }) => this.files.get(path)?.stamp !== stamp);
    const outputs = await Promise.all(share(changed).map((paths) => this.sh(READ, ...paths)));
    const fresh = new Map(outputs.flatMap((stdout) => [...parseRead(stdout)]));
    const files = new Map();
    for (const { path, stamp } of transcripts.values()) {
      const data = fresh.get(path);
      const file = data ? { stamp, data } : this.files.get(path);
      if (file) files.set(path, file);
    }
    this.files = files;

    const dataOf = (id) => files.get(transcripts.get(id)?.path)?.data ?? EMPTY;
    const agents = [];
    for (const [id, meta] of metas) {
      // A half-written file keeps what it said before.
      if (meta) this.agents.set(id, {
        id, type: text(meta.agentType) ?? "agent", task: text(meta.description) ?? "", parent: text(meta.parentAgentId),
        model: text(meta.model), finished: meta.finished === true, stopped: meta.stoppedByUser === true,
      });
      const agent = this.agents.get(id);
      if (!agent) continue;
      const { first, last, models, tool } = dataOf(id);
      const at = written.get(id) ?? null; // Until it writes its first line, it started when its meta.json did.
      agents.push({ ...agent, first: first ?? at, last: last ?? at, models, tool });
    }

    const all = [...files.values()].map((file) => file.data);
    const noUsage = all.some((data) => data.bad > 0) && all.every((data) => !Object.keys(data.models).length);
    if (noUsage || (metas.size && !agents.length)) return { state: "unreadable" };
    const { first, last, models, tool } = dataOf("main");
    return { state: agents.length ? "ok" : "empty", session, main: { first, last, models, tool }, agents };
  }
}
