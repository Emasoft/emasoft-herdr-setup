// Looks up the branch of each agent's folder, apart from everything else: nothing waits for it. No Herdr imports, so
// Node can test it.
import { BRANCH } from "./script.js";

const LIMIT_MS = 2000;
const AGAIN_MS = 5000; // Someone can switch branches without Claude, so a quiet transcript says nothing.
// A folder may be waiting for the user to answer macOS, or be forbidden. Asking again must be rare, but must happen.
const WAIT_MS = 60000, LONGEST_MS = 5 * 60000;
const AT_ONCE = 8; // Each one is a process.
const LONGEST_NAME = 200;

/** A branch name that is safe to draw, or null. */
export const branchName = (raw) => [...(raw ?? "").replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, "")].slice(0, LONGEST_NAME).join("").trim() || null;

export class Branches {
  constructor({ exec, home, now }) {
    this.exec = exec;
    this.home = home;
    this.now = now;
    this.all = new Map(); // agent ID -> { name, run, next, failures }. By ID, because /clear moves transcripts.
  }

  /** The last branch seen, or null. */
  of(id) {
    return this.all.get(id)?.name ?? null;
  }

  forget(id) {
    this.all.delete(id);
  }

  /** Starts the lookups that are due, and returns at once. `live` has the ID and transcript of each agent whose branch may
   *  change. What is found for any other is ignored, also if its lookup had started. */
  follow(live) {
    const now = this.now(), ids = new Set(live.map(([id]) => id));
    let running = 0;
    for (const [id, entry] of this.all) {
      if (!ids.has(id)) entry.run = null;
      else if (entry.run && now - entry.run.at > LIMIT_MS) this.fail(entry);
      if (entry.run) running++;
    }
    for (const [id] of live) if (!this.all.has(id)) this.all.set(id, { name: null, run: null, next: 0, failures: 0 });
    const due = live.map(([id, path]) => ({ path, entry: this.all.get(id) })).filter(({ entry }) => !entry.run && entry.next <= now)
      .sort((a, b) => a.entry.next - b.entry.next);
    for (const { path, entry } of due.slice(0, Math.max(0, AT_ONCE - running))) this.look(path, entry);
  }

  async look(path, entry) {
    const run = (entry.run = { at: this.now() });
    entry.next = run.at + AGAIN_MS;
    let result;
    // Each has its own process, so one that waits doesn't hold up the others.
    try { result = await this.exec("/bin/sh", ["-c", BRANCH, "subagents", this.home, path], { timeout: LIMIT_MS }); } catch { /* It took too long. */ }
    if (entry.run !== run) return;
    if (this.now() - run.at > LIMIT_MS || (result?.code !== 0 && result?.code !== 5)) return this.fail(entry);
    entry.run = null;
    entry.failures = 0;
    if (result.code === 0) entry.name = branchName(result.stdout);
  }

  fail(entry) {
    entry.next = entry.run.at + Math.min(WAIT_MS * 2 ** entry.failures++, LONGEST_MS);
    entry.run = null;
  }
}
