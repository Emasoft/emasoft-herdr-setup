// Saves the plan's 5-hour and weekly usage to plan-limits.json in the plugin's data folder. The panel reads it.
// Nothing else goes in that file, and Claude Code never waits for it.
import type { EngineInterface, Register, SessionRateLimit } from "claude-code";

const FORMAT = 1; // Change it when an older panel would misread the file.
const FILE = "plan-limits.json";
const HOUR = 3600000;
const FIVE_HOURS = 5 * HOUR, SEVEN_DAYS = 7 * 24 * HOUR;
const CLOCK_SLACK_MS = 60000;

/** Times are in milliseconds. `resetsAt` is null when Claude Code doesn't say. */
type Window = { usedPct: number; resetsAt: number | null };
/** `readAt` is null while the plugin waits for its first reading. */
type Reading = { v: number; readAt: number | null; fiveHour: Window | null; sevenDay: Window | null };

const WAITING: Reading = { v: FORMAT, readAt: null, fiveHour: null, sevenDay: null };

function windowOf(limits: readonly SessionRateLimit[], kind: string): Window | null {
  const found = limits.find((limit) => limit.kind === kind);
  if (!found || !Number.isFinite(found.percentUsed) || found.percentUsed < 0) return null;
  const resetsAt = Date.parse(found.resetsAt ?? "");
  return { usedPct: found.percentUsed, resetsAt: Number.isFinite(resetsAt) ? resetsAt : null };
}

/** Whether a window of the reading hasn't reset yet. */
const applies = ({ readAt, fiveHour, sevenDay }: Reading, now: number) =>
  (fiveHour !== null && (fiveHour.resetsAt ?? (readAt ?? 0) + FIVE_HOURS) > now) ||
  (sevenDay !== null && (sevenDay.resetsAt ?? (readAt ?? 0) + SEVEN_DAYS) > now);

/** The saved reading, or null if there is none to respect. One from the future would block every later one. */
async function savedIn($: EngineInterface, folder: string, now: number): Promise<Reading & { readAt: number } | null> {
  try {
    const saved = JSON.parse(await $.fs.read(`${folder}/${FILE}`));
    return saved.v === FORMAT && typeof saved.readAt === "number" && saved.readAt <= now + CLOCK_SLACK_MS ? saved : null;
  } catch {
    return null;
  }
}

/** In one step, so the panel sees the old file or the new one, never half of it. */
async function save($: EngineInterface, folder: string, reading: Reading) {
  const temporary = `${folder}/${FILE}.${crypto.randomUUID()}.tmp`;
  try {
    await $.fs.write(temporary, JSON.stringify(reading) + "\n");
    await $.fs.rename(temporary, `${folder}/${FILE}`);
  } catch (error) {
    await $.fs.remove(temporary).catch(() => undefined);
    throw error;
  }
}

export const register: Register = (on) => {
  let folder: string | undefined;
  let repliedAt: number | null = null;

  // One job at a time, in order. A failed one is dropped: the next reply brings new numbers.
  let last: Promise<unknown> = Promise.resolve();
  const later = (job: () => Promise<unknown>) => { last = last.then(job).catch(() => undefined); };

  on("session.start", ($, e, next) => {
    later(async () => {
      // Asking creates the folder, so this is the only time. Asking again could bring it back after an uninstall.
      folder = (await $.process.hookEnv()).CLAUDE_PLUGIN_DATA;
      if (folder && !(await $.fs.exists(`${folder}/${FILE}`))) await save($, folder, WAITING);
    });
    return next(e);
  });

  // Only a turn that ends with an answer has just heard from Claude. One that fails or is interrupted may have waited for
  // hours since its last reply.
  on("turn.complete", ($, e, next) => {
    if (!e.agentId && e.reason === "answer") later(async () => { repliedAt = await $.clock.now(); });
    return next(e);
  });

  on("session.measure", ($, e, next) => {
    later(async () => {
      if (!folder || !(await $.fs.exists(folder))) return; // Writing would create it again.
      const now = await $.clock.now();
      const reading = { v: FORMAT, readAt: repliedAt ?? now, fiveHour: windowOf(e.rateLimits, "five_hour"), sevenDay: windowOf(e.rateLimits, "seven_day") };
      if (!reading.fiveHour && !reading.sevenDay) return;
      const saved = await savedIn($, folder, now);
      // Before the first reply, the numbers may be hours old: they only fill a gap.
      const useful = repliedAt === null ? applies(reading, now) && !(saved && applies(saved, now)) : !(saved && saved.readAt >= repliedAt);
      if (useful) await save($, folder, reading);
    });
    return next(e);
  });
};
