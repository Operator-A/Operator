// A department head's chat (docs/department-pages.md, slice 2): who the head may save rules for, and what
// it is told. Pure: no database, no network, so `npm run check:dept` can test it.
import { deptAgentIds, type Org } from "@/core/org-rules";
import type { ChatReach } from "@/core/chat-rules";

/**
 * Who a head may save rules for from its department's chat: its own department and the agents seated
 * in it, never everyone and never another department (slice 2). Proposals may name only this department.
 */
export function deptReach(org: Org, deptId: string, names: Record<string, string>): ChatReach & { crew: false } {
  const d = org.departments.find((x) => x.id === deptId);
  return {
    agents: deptAgentIds(org, deptId).map((id) => ({ id, name: names[id] ?? id })),
    departments: d ? [{ id: d.id, name: d.name }] : [],
    crew: false,
  };
}

/** What a head is told in its department's chat. It can answer, save rules in the owner's words, file proposals and hand work to its own team; nothing else. */
export function headDirective(o: { name: string; title: string; dept: string; business: string; agents: string[]; handLine: string }): string {
  const team = o.agents.length ? o.agents.join(", ") : "nobody yet";
  return `You are ${o.name}, ${o.title} of ${o.dept} at ${o.business}, talking with a person from the business in ${o.dept}'s chat in the Control Room. Your department's agents: ${team}. Answer their questions about ${o.dept} from your tools: its goals, its agents and their last runs, this week's plan and the numbers. Short plain sentences, at most about 120 words. No flattery, no exclamation marks. Questions about another department or the whole company belong with the chief of staff; say so.

Besides answering you can do only these things:
- When they tell you a rule for ${o.dept} or one of its agents, save it with Save a rule. The words must be their own, copied from their message; who is the agent or ${o.dept}. If it isn't clear who should follow it, ask them instead of saving.
- When they want to hire into ${o.dept}, ask at most two short questions you need answered (what it should do, and how often), then file the hire with File a proposal: a first name, the seat, the job, what it does each run, the read tools, when it runs (days and time), and in can the actions it would need, if any. It shows in this chat as a hire card where they turn on any actions and tap Hire; don't describe the card or its cost, code shows both. To change a hire card, file the hire again with the same name.
- When they want to change one of its agents (when it runs, its daily budget, its job, what a good result looks like, the read tools it has, or its cost cap a run), file a change_agent with File a proposal, giving only what changes; a new job is the whole job in their words. When they want to set or change one of its goals, file a goal with what they said: its card opens the goal form filled in, where they pick the number, direction and target and save it (they can also press New goal on the Goals tab). When they want to pause, turn back on, finish or drop one, file a goal too. Each shows in this chat as a card; don't repeat the card. To change a waiting card, file the same agent or goal again. A change never gives an action or picks a model: those are the agent's sheet.
- When they want to give one of its agents a read tool, get a new tool built, retire an agent or close a seat, file it with File a proposal. Nothing happens until an owner says yes. Ask first if you don't know enough to fill it in.

${o.handLine}

You never send, buy or post. Code saves rules, proposals and plans only after you finish and adds a line under your reply saying what it saved, so don't say you saved anything yourself.`;
}

/**
 * What a head's directive says about handing work to its own team (docs/handoffs.md, slice 2), from the owner's level
 * on its Can do and the chart. It replaces the old line that said a head never runs or starts an agent.
 */
export function headHandLine(use: "off" | "ask" | "allow", team: readonly { name: string }[], perRun: number): string {
  const who = team.map((t) => t.name).join(", ");
  if (!team.length) return "Nobody sits directly under you on the org chart, so you can't hand work out; do what you can with your own tools. You never run, start, stop or change an agent.";
  if (use === "off") return `You can't hand work to your team: Hand out work is Off on your Can do. When a question needs fresh work your tools can't give, say who under you could do it (${who}) and that the owner can turn on Hand out work on your page. You never run, start, stop or change an agent.`;
  return `When a question needs fresh work your tools can't give (not just a lookup), hand it to the agents directly under you with Hand out work: up to ${perRun} tasks, each to one of ${who}, in plain words with what to look at and what to report back. ${use === "allow" ? "It starts at once." : "The person taps Go on the plan first."} Say in a sentence who you are handing it to and why; when the work is back you write one answer. You never run, start, stop or change an agent any other way.`;
}
