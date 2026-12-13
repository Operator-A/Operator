import { redirect } from "next/navigation";
import { tileMarks } from "@/dashboard/marks";
import { getHealth, requireSession } from "@/dashboard/data";
import { atLeast } from "@/core/roles";
import { loadBusiness } from "@/core/business";
import { UNKNOWN_BUSINESS } from "@/core/business-rules";
import { inSetup, setupState, welcomeSite } from "@/core/setup";
import { STAGES, STAGE_WORDS, stageProgress, type Stage } from "@/core/setup-rules";
import { setupConnectHref } from "@/core/tools-step-rules";
import { AutoSnapshot, ToolsForm, type ToolRow } from "@/dashboard/components/setup";
import { WelcomeShopify } from "@/dashboard/components/welcomeShopify";
import { SignOutButton } from "@/dashboard/components/signOut";
import { FirstJob } from "@/dashboard/components/firstJobStep";
import { libraryCards } from "@/dashboard/library";
import { firstPicks } from "@/core/job-library-rules";
import { ClaudeChoice } from "@/dashboard/components/claudeChoice";
import { toolsStep } from "@/dashboard/toolsStep";
import { claudeState } from "@/dashboard/claude";
import { claudeReady, pickedChoice } from "@/core/claude-choice-rules";
import { setupAiDone, setupBrandDone, setupBrandStart, setupFirstJob, setupGo, setupSnapshot, setupTools, setupUses } from "@/dashboard/setupActions";
import { BrandStep } from "@/dashboard/components/brandStep";
import { AiStep } from "@/dashboard/components/aiConnect";
import { aiConnectView } from "@/dashboard/aiConnect";
import { myAppStatus } from "@/dashboard/mcpActions";
import { myApp } from "@/core/operator-mcp";
import { aiWho } from "@/core/ai-connect-rules";
import { loadBook } from "@/core/handbook";
import { sectionOf } from "@/core/handbook-rules";
import { aiBrandPrompt, bookMinutes, walkNext } from "@/core/brand-onboarding-rules";
import { agentNames, loadOrg } from "@/core/org";
import { companySeat } from "@/core/org-rules";

// First-run setup (docs/setup.md, task-first onboarding decided 2026-11-30, reordered around the founder's tools decided
// 2026-12-06): a new business lands here instead of the Company page. Your tools (name, website, every tool to tick and
// connect), Your AI (OPERATOR's MCP server in Claude or ChatGPT), Brand book (why first, then here, in their connected AI or
// with a copied prompt, or Skip), then Your first job (decided 2026-12-13: it finishes setup and opens the job editor;
// Pick your tasks and First run left with the agents; jobs slice 4a offers library jobs that fit the tools connected).
// Ported from the approved mockups; one step on screen at a time, the step kept in the setup row.
export const maxDuration = 300;

// where the soft light sits behind each step, so it drifts as the founder moves on
const LIGHT: Record<Stage, [string, string, string]> = {
  tools: ["translate(0,0)", "translate(0,0)", "translate(0,0)"],
  ai: ["translate(24vw,-12vh)", "translate(-20vw,-4vh) scale(1.05)", "translate(-14vw,-20vh)"],
  brand: ["translate(46vw,-6vh) scale(1.1)", "translate(-40vw,-10vh)", "translate(-30vw,-34vh) scale(.9)"],
  job: ["translate(40vw,14vh) scale(1.2)", "translate(-36vw,-18vh) scale(1.15)", "translate(-20vw,-16vh) scale(1.25)"],
};

export default async function Setup({ searchParams }: { searchParams: Promise<{ claude?: string }> }) {
  const sp = await searchParams;
  const me = await requireSession();
  // one round for what every step needs (docs/speed.md)
  const [setting, state, health, biz] = await Promise.all([inSetup(), setupState(), getHealth(), loadBusiness().catch(() => UNKNOWN_BUSINESS)]);
  if (!setting) redirect("/");
  const owner = atLeast(me.role, "owner");
  const stage = state.stage, at = STAGES.indexOf(stage);
  const name = biz.name && biz.name !== UNKNOWN_BUSINESS.name ? biz.name : "OPERATOR";

  return (
    <div className="wg">
      {LIGHT[stage].map((t, i) => <div key={i} aria-hidden className={`wg-blob b${i}`} style={{ transform: t }} />)}
      <header className="wg-top">
        <span className="ob-brand"><span className="ob-mark">O</span><span className="wg-name">{name}</span></span>
        <ol aria-label="Setup progress" className="wg-steps">
          {STAGES.map((s, i) => <li key={s} aria-current={i === at ? "step" : undefined} className={i < at ? "done" : i === at ? "now" : ""}><i aria-hidden />{STAGE_WORDS[s]}</li>)}
        </ol>
        <span className="ob-of" aria-hidden><i />{at + 1} of {STAGES.length}</span>
        <SignOutButton look="button" />
      </header>
      <div aria-hidden className="wg-line"><i style={{ width: `${stageProgress(stage)}%` }} /></div>
      <main className={`wg-main ob-main ${stage}`}>
        {stage === "tools" && <Tools owner={owner} name={biz.name === UNKNOWN_BUSINESS.name ? "" : biz.name} health={health} uses={state.uses} />}
        {stage === "ai" && <Ai owner={owner} name={name} me={me} />}
        {stage === "brand" && <Brand owner={owner} name={name} query={sp} me={me} />}
        {stage === "job" && <Job owner={owner} />}
      </main>
    </div>
  );
}

/** Your first job (jobs slice 4a): up to 3 library jobs that fit the tools just connected, or the New job page. */
async function Job({ owner }: { owner: boolean }) {
  // built-in jobs only: setup's pick is checked against the built-in library in code (setupFirstJob)
  const { cards } = await libraryCards(undefined, false);
  const picks = firstPicks(cards).map((c) => ({ id: c.id, title: c.title, line: `${c.needs.map((n) => n.name).join(", ") || "OPERATOR"} · ${c.blurb}`, squares: c.squares, pick: setupFirstJob.bind(null, `lib:${c.id}`) }));
  return <FirstJob owner={owner} picks={picks} make={setupFirstJob.bind(null, "new")} later={setupFirstJob.bind(null, "jobs")} back={setupGo.bind(null, "brand")} />;
}

/** Your tools: every tile that is built, its state and where its Connect goes; Shopify's key form; the snapshot once it's in. */
async function Tools({ owner, name, health, uses }: { owner: boolean; name: string; health: Awaited<ReturnType<typeof getHealth>>; uses: string[] }) {
  const [{ tiles, shopify, connected }, site] = await Promise.all([toolsStep(health), welcomeSite()]);
  const marks = tileMarks();
  const rows: ToolRow[] = tiles.filter((t) => t.state !== "coming").map((t) => ({
    id: t.tile.id, name: t.tile.name, gives: t.tile.gives, mark: marks[t.tile.id] ?? null, who: t.who,
    state: t.pick ? "pick" : t.state === "connected" ? "connected" : t.state === "paused" ? "paused" : "not",
    href: setupConnectHref(t.tile, !!t.pick),
  }));
  const shop = tiles.find((t) => t.tile.id === "shopify")!;
  return (
    <ToolsForm name={name} site={site} tools={rows} uses={uses} owner={owner} save={setupTools} keep={setupUses}
      shopify={<WelcomeShopify t={shop} shopify={shopify} />}
      snapshot={connected.has("shopify") && owner ? <AutoSnapshot take={setupSnapshot.bind(null, "shopify")} name="Shopify" /> : null} />
  );
}

/** Your AI, setup's second step: the steps for Claude and ChatGPT, and whether this member already connected one. */
async function Ai({ owner, name, me }: { owner: boolean; name: string; me: { id: string } }) {
  const [view, app] = await Promise.all([aiConnectView(name), myApp(me).catch(() => null)]);
  return <AiStep address={view.address} apps={view.apps} business={name} who={aiWho(app)} poll={myAppStatus} next={setupAiDone} owner={owner} />;
}

/** Brand book, setup's third step: one read of the book (to start where it left off), the company seat's name, and the member's own AI. */
async function Brand({ owner, name, query, me }: { owner: boolean; name: string; query: { claude?: string }; me: { id: string } }) {
  const [book, org, claude, app] = await Promise.all([loadBook(), loadOrg().catch(() => null), claudeState(), myApp(me).catch(() => null)]);
  const seat = org ? companySeat(org) : null;
  const seatName = seat?.holder === "agent" && seat.agentId ? (await agentNames([seat.agentId]).catch(() => ({} as Record<string, string>)))[seat.agentId] ?? null : null;
  const next = walkNext(book.kept, book.drafts, null);
  // the interview thinks with Claude (slice 2): until the business has a working key or OPERATOR's Claude, Do it here waits on that choice
  const choice = !claudeReady(claude) ? <ClaudeChoice state={claude} picked={pickedChoice(claude, query.claude)} owner={owner} back="start" query={query} /> : null;
  return <BrandStep name={name} seat={seatName} minutes={bookMinutes()} firstTitle={next ? sectionOf(next).title : null} owner={owner} claude={choice} start={setupBrandStart} skip={setupBrandDone}
    ai={owner ? aiWho(app) : null} prompt={aiBrandPrompt(name)} />;
}
