// The Ask pages (docs/department-pages.md, "Pages instead of drawers" slice 3): the words a link types in, and what
// the "What <head> can see" panel shows beside the chat. The addresses are askHref (dept-rules.ts) and companyAskHref
// (company-rules.ts). Pure: no database, no network, so `npm run check:ask-page` can test it.
import { clock, dayLabel, inFeed } from "./dept-feed";
import { firstSentence } from "./desk";

/** Words a link types into the box (?say=), cut to what the box takes. */
export const readSay = (raw: unknown): string => (typeof raw === "string" ? raw.slice(0, 300) : "");

export interface SeenRun { agentId: string; name: string; when: string; line: string; runId: string }

/**
 * "Latest from each agent": each agent's newest run a person sees (not a chat, try or approval run), newest first,
 * with its result's first sentence, or what went wrong. An agent with no run yet isn't listed.
 */
export function latestByAgent(
  runs: readonly { id: string; agent_id: string; trigger: string; started_at: string; status: string; summary: string | null; error: string | null }[],
  agents: readonly { id: string; name: string }[], tz: string, now: number, max = 6,
): SeenRun[] {
  const out: (SeenRun & { at: string })[] = [];
  for (const a of agents) {
    const r = runs.filter((x) => x.agent_id === a.id && inFeed(x.trigger)).sort((x, y) => y.started_at.localeCompare(x.started_at))[0];
    if (!r) continue;
    const line = r.status === "running" ? "Running now" : r.status === "failed" ? `Didn’t finish${r.error ? `: ${firstSentence(r.error, 80)}` : ""}` : firstSentence(r.summary, 90) || "Done, with nothing to report";
    const day = dayLabel(r.started_at, tz, now);
    out.push({ agentId: a.id, name: a.name, when: `${day === "Today" || day === "Yesterday" ? day.toLowerCase() : day} ${clock(r.started_at, tz)}`, line, runId: r.id, at: r.started_at });
  }
  return out.sort((x, y) => y.at.localeCompare(x.at)).slice(0, max).map((x): SeenRun => ({ agentId: x.agentId, name: x.name, when: x.when, line: x.line, runId: x.runId }));
}

/** "Waiting on you": how many drafts and asks wait in Approvals, or null for none. */
export const waitingWords = (n: number): string | null => (n > 0 ? `${n} waiting on you in Approvals` : null);

/**
 * The Ask your team bar (docs/handoffs.md, slice 3): where the bar sends its words. The words go to the chief of
 * staff's Ask page once (?send=1); the phone header's button opens the page with the box focused instead.
 */
export const askBarHref = (text: string, focus = false): string =>
  focus ? "/ask?focus=1" : `/ask?say=${encodeURIComponent(text.trim().slice(0, 300))}&send=1`;

/** The bar hides on the Ask pages, where the chat box is the same thing, and on setup pages before there's a team. */
export const showAskBar = (path: string | null): boolean =>
  !!path && !path.startsWith("/ask") && !/^\/dept\/[^/]+\/ask/.test(path) && !path.startsWith("/start") && !path.startsWith("/setup");
