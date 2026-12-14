// Measures and labels the usage bars for a given width. No Herdr imports, so Node can test it.
import { tokens } from "./labels.js";

export const PAD = 12, TOTAL = 48, GAP = 10;
const THIN = 5; // Agents with a narrower part than this share one, or the gaps would hide them.

/** The bars of every section start at the same place, after room for at least "5-hour window". */
export const labelWidth = (width) => Math.round(Math.min(140, Math.max(92, width * 0.3)));

/** `models` are { name, family, output, agents: [{ id, name, output }] }. Widths are whole pixels and counts are text,
 *  so the result only changes when the bars look different. */
export function usageBars(models, width) {
  const label = labelWidth(width), track = Math.max(0, Math.floor(width) - 2 * (PAD + GAP) - label - TOTAL);
  const scale = track / Math.max(1, ...models.map((model) => model.output));
  const rows = models.map(({ name, family, output, agents }) => {
    const used = agents.filter((agent) => agent.output);
    const parts = used.filter((agent) => agent.output * scale >= THIN), thin = used.filter((agent) => agent.output * scale < THIN);
    if (thin.length) parts.push({ id: "rest", name: thin.length === 1 ? thin[0].name : `${thin.length} more`, output: thin.reduce((sum, agent) => sum + agent.output, 0) });
    let sum = 0;
    return { name, family, total: tokens(output), parts: parts.map((part) => {
      const left = Math.round(sum * scale);
      sum += part.output;
      return { id: part.id, text: `${part.name}: ${tokens(part.output)}`, width: Math.max(1, Math.round(sum * scale) - left) };
    }) };
  });
  return { label, track, rows };
}
