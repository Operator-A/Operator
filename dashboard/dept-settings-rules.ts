// A department's settings page and its Export page (docs/department-pages.md, "Pages instead of drawers" slice 4):
// the sections, the sentence under each setting saying what it does now, and the agent an Export address names. The
// addresses are settingsHref and exportHref (dept-rules.ts). Pure: no database, no network, so `npm run
// check:dept-settings` can test it.

/** The section list on the left of the settings page, in order. */
export const SETTINGS_SECTIONS = [
  { id: "general", label: "General" },
  { id: "limits", label: "Limits" },
  { id: "drafts", label: "Drafts" },
  { id: "rules", label: "Rules" },
  { id: "share", label: "Share or remove" },
] as const;

const money = (n: number) => `$${(Math.round(n * 100) / 100).toFixed(2)}`;
const list = (xs: readonly string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

/** The month's name in the business's time zone ("December"). */
export const monthName = (now: number, tz: string) => new Intl.DateTimeFormat("en-US", { timeZone: tz, month: "long" }).format(now);

/** Under the AI budget: what's spent so far this month, and what happens at the limit. */
export function budgetLine(spent: number, budget: number | null, month: string): string {
  const so = `${money(spent)} spent so far in ${month}.`;
  if (budget == null) return `${so} No monthly limit: each agent still has its own daily budget.`;
  if (spent >= budget) return `${so} That’s the limit, so runs are stopped until next month.`;
  return `${so} Runs stop for the month at the limit, and you get one email.`;
}

/** How much of the budget is spent, 0 to 100, or null with no budget. */
export const budgetShare = (spent: number, budget: number | null): number | null =>
  budget == null ? null : budget <= 0 ? 100 : Math.max(0, Math.min(100, Math.round((spent / budget) * 100)));

/** Under Emails a day: the department's cap against the business's. */
export const emailsLine = (dept: string, emails: number | null, company: number): string =>
  emails == null ? `Blank uses the business’s cap of ${company} a day for everyone in ${dept}.` : `The most ${dept}’s agents may draft in a day, all together. The business’s cap is ${company}.`;

/** Under Remove: who has to move out first, or what removing does. */
export const removeLine = (removable: boolean, agents: readonly string[]): string =>
  removable ? "Its seats go with it. Nothing else changes." : `Only a department with every seat open can be removed. Move ${agents.length ? list(agents) : "everyone"} out first.`;

/** The agent an Export address names (?agent=), or null for the whole department. */
export const readExportAgent = (raw: unknown): string | null => (typeof raw === "string" && /^[a-z0-9_]{1,60}$/.test(raw) ? raw : null);

/** An old ?export= value on a department page ("dept" or "agent:<id>"): the agent it named, null for the department. */
export function oldExport(raw: unknown): { agent: string | null } | null {
  if (raw === "dept") return { agent: null };
  if (typeof raw === "string" && raw.startsWith("agent:")) { const a = readExportAgent(raw.slice(6)); return a ? { agent: a } : null; }
  return null;
}
