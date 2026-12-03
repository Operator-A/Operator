import { redirect } from "next/navigation";
import { tileMarks, tileMarksByName } from "@/dashboard/marks";
import { getHealth, getRunNumbers, requireSession } from "@/dashboard/data";
import { atLeast } from "@/core/roles";
import { loadBusiness } from "@/core/business";
import { UNKNOWN_BUSINESS } from "@/core/business-rules";
import { settingUp, setupState, welcomeSite } from "@/core/setup";
import { STAGES, STAGE_WORDS, shownStage, stageProgress, type Stage } from "@/core/setup-rules";
import { prechecked, taskList } from "@/core/start-rules";
import { firstReady, tookWords } from "@/core/first-job-rules";
import { AGENT_PACKS } from "@/core/packs";
import { DEPT_SHELLS, TASKS } from "@/core/tasks";
import { TILE_BY_ID } from "@/core/tools-step-rules";
import { usd } from "@/core/cost-rules";
import { AutoSnapshot, FirstRunPicker, RunRows, TaskPicker, WelcomeForm, type RunRow } from "@/dashboard/components/setup";
import { WelcomeShopify } from "@/dashboard/components/welcomeShopify";
import { SignOutButton } from "@/dashboard/components/signOut";
import { ActionButton, LiveRefresher } from "@/dashboard/components/client";
import { ClaudeChoice } from "@/dashboard/components/claudeChoice";
import { toolsStep, connectedTiles } from "@/dashboard/toolsStep";
import { firstJobView, jobFloor, type FirstRunView } from "@/dashboard/firstJob";
import { firstSentence } from "@/dashboard/desk";
import { claudeState } from "@/dashboard/claude";
import { claudeReady, inUse, pickedChoice } from "@/core/claude-choice-rules";
import { extensions } from "@/core/extensions";
import { controlsOn } from "@/dashboard/session";
import { startFirstJob } from "@/dashboard/actions";
import { setupAskTask, setupBrandStart, setupGo, setupPickTasks, setupSnapshot, setupToBrand, setupToCompany, setupWelcome } from "@/dashboard/setupActions";
import { BrandStep } from "@/dashboard/components/brandStep";
import { loadBook } from "@/core/brand";
import { brandCards, sectionOf } from "@/core/brand-rules";
import { bookMinutes, talkRange, walkNext } from "@/core/brand-onboarding-rules";
import { agentNames, loadOrg } from "@/core/org";
import { companySeat } from "@/core/org-rules";
import { agentsWord } from "@/core/crew-rules";

// First-run setup (docs/setup.md, task-first onboarding slice 3, decided 2026-11-30): a new business lands here
// instead of the Company page. Welcome (name, website, Connect Shopify or Skip for now), Pick your tasks (each pick becomes
// an agent in its department), then First run (the founder picks one; it runs now, free during setup), then Brand book
// (brand book onboarding slice 1, decided 2026-12-03: why and how long, here or with their own AI, or Skip), then the Company page.
// Ported from the approved mockup; one step on screen at a time, the step kept in the setup row.
export const maxDuration = 300;

// where the soft light sits behind each step, so it drifts as the founder moves on
const LIGHT: Record<Stage, [string, string, string]> = {
  welcome: ["translate(0,0)", "translate(0,0)", "translate(0,0)"],
  tasks: ["translate(40vw,14vh) scale(1.2)", "translate(-36vw,-18vh) scale(1.15)", "translate(-20vw,-16vh) scale(1.25)"],
  first: ["translate(30vw,28vh)", "translate(-26vw,-30vh)", "translate(-6vw,-4vh) scale(1.2)"],
  brand: ["translate(46vw,-6vh) scale(1.1)", "translate(-40vw,-10vh)", "translate(-30vw,-34vh) scale(.9)"],
};

/** A waiting row's Connect button: Shopify's key goes in on Connections, every other tool signs in and comes back here. */
const connectHref = (r: FirstRunView): string | null => {
  const t = r.waitsOn[0] ? TILE_BY_ID[r.waitsOn[0]] : null;
  if (!t?.mcp) return null;
  return t.id === "shopify" ? "/connections?c=shopify" : `/connections/${t.mcp}/connect?from=start`;
};
const runRow = (r: FirstRunView): RunRow => ({ agentId: r.agentId, name: r.name, title: r.title, dept: r.dept, back: r.back, ready: r.ready, needs: r.waitsOn.map((t) => TILE_BY_ID[t].name).join(" and ") || null, connectHref: connectHref(r), steps: r.stepWords, perRun: r.perRun, mark: r.waitsOn[0] ? tileMarks([r.waitsOn[0]])[r.waitsOn[0]] ?? null : null });

export default async function Setup({ searchParams }: { searchParams: Promise<{ claude?: string }> }) {
  const sp = await searchParams;
  const me = await requireSession();
  // one round for what every step needs (docs/speed.md)
  const [setting, state, health, biz] = await Promise.all([settingUp(), setupState(), getHealth(), loadBusiness().catch(() => UNKNOWN_BUSINESS)]);
  if (!setting && !state.wrapUp) redirect("/");
  const owner = atLeast(me.role, "owner");
  const stage = shownStage(state), at = STAGES.indexOf(stage);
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
        {stage === "welcome" && <Welcome owner={owner} name={biz.name === UNKNOWN_BUSINESS.name ? "" : biz.name} health={health} />}
        {stage === "tasks" && <Tasks owner={owner} health={health} state={state} />}
        {stage === "first" && <FirstRun owner={owner} health={health} query={sp} />}
        {stage === "brand" && <Brand owner={owner} name={name} query={sp} />}
      </main>
    </div>
  );
}

async function Welcome({ owner, name, health }: { owner: boolean; name: string; health: Awaited<ReturnType<typeof getHealth>> }) {
  const [{ tiles, shopify, connected }, site] = await Promise.all([toolsStep([], health), welcomeSite()]);
  const shop = tiles.find((t) => t.tile.id === "shopify")!;
  const on = connected.has("shopify");
  return (
    <WelcomeForm name={name} site={site} connected={on} owner={owner} save={setupWelcome} shopMark={tileMarks(["shopify"]).shopify ?? null}
      shopify={<WelcomeShopify t={shop} shopify={shopify} />}
      snapshot={on && owner ? <AutoSnapshot take={setupSnapshot.bind(null, "shopify")} name="Shopify" /> : null} />
  );
}

async function Tasks({ owner, health, state }: { owner: boolean; health: Awaited<ReturnType<typeof getHealth>>; state: Awaited<ReturnType<typeof setupState>> }) {
  const connected = await connectedTiles(health);
  const { groups, soon } = taskList(TASKS, DEPT_SHELLS, AGENT_PACKS, connected, connected.has("shopify") ? state.store : null);
  // picks installed on an earlier tap stay checked; otherwise the store's numbers pick
  const initial = state.picked.length ? state.picked.map((p) => p.task) : prechecked(groups);
  return <TaskPicker groups={groups} soon={soon} initial={initial} store={connected.has("shopify") && !!state.store} owner={owner} marks={tileMarksByName(["Shopify", ...groups.flatMap((g) => g.rows.flatMap((r) => r.needs))])} pick={setupPickTasks} ask={setupAskTask} back={setupGo.bind(null, "welcome")} />;
}

async function FirstRun({ owner, health, query }: { owner: boolean; health: Awaited<ReturnType<typeof getHealth>>; query: { claude?: string } }) {
  const [view, claude] = await Promise.all([jobFloor(health).then(firstJobView).catch(() => null), claudeState()]);
  const desk = <ActionButton className="ob-btn wide" action={setupToBrand}>Next: your brand book</ActionButton>;
  if (!view) return <section className="wg-glass ob-welcome wg-enter"><h1 className="ob-h2">Your agents are set up.</h1>{desk}</section>;

  if (view.phase === "offer") {
    const rows = view.rows.map(runRow);
    // nothing can run without a tool (brand book onboarding slice 1): say so, and move on to the brand book, which needs none
    if (!rows.some((r) => r.ready)) return <WaitingRun rows={rows} owner={owner} />;
    // agents think with Claude: until the business has a working key or OPERATOR's Claude, the run waits on that choice
    const blocked = !controlsOn() ? <span className="ob-needs">Real runs are switched off for this OPERATOR. Whoever runs it turns them on.</span>
      : !claudeReady(claude) ? <ClaudeChoice state={claude} picked={pickedChoice(claude, query.claude)} owner={owner} back="start" query={query} /> : null;
    return (
      <>
        <FirstRunPicker rows={rows} initial={firstReady(view.rows)} owner={owner} blocked={blocked} run={startFirstJob} />
        <div className="ob-later"><ActionButton className="ob-link" action={setupToBrand}>Skip this and go on to your brand book</ActionButton></div>
      </>
    );
  }

  const r = view.run, going = view.phase === "running";
  const numbers = r && !going ? (await getRunNumbers(r.id).catch(() => [])).slice(0, 3) : [];
  const took = r ? tookWords(r.started_at, r.ended_at) : null;
  const Hosted = !going && inUse(claude) === "hosted" ? extensions.HostedClaude : null;
  const others = view.rows.filter((x) => x.agentId !== view.agentId);
  return (
    <div className="ob-tasks">
      <section className="ob-list" style={{ gap: 16 }}>
        <h1 className="ob-h2">{going ? `${view.name} is on its first run.` : `${view.name}’s first run is done.`}</h1>
        <p className="ob-sub">{others.length ? "The others are ready and start with one tap from your Company page. Any that wait on a tool start once it’s connected." : "Anything it wants to change comes to you as an approval card."}</p>
        <RunRows rows={view.rows.map((x) => ({ ...runRow(x), ready: x.ready || x.agentId === view.agentId }))} sel={view.agentId} />
      </section>
      <aside className="wg-glass ob-run" aria-label="First run" aria-live="polite">
        {going ? (
          <div className="stack" style={{ gap: 12 }}>
            <div className="wg-eyebrow">First run</div>
            <div className="ob-run-t">{view.name}: {view.title}</div>
            <span className="row ink2" style={{ gap: 10, fontSize: 14 }}><span className="wg-dots" aria-hidden><i /><i /><i /></span>Working on your real store. A run usually takes a minute or two.</span>
            {r && <LiveRefresher watch runs={[{ id: r.id, name: view.name, status: r.status, live: true }]} />}
          </div>
        ) : r ? (
          <div className="stack" style={{ gap: 12 }}>
            <div className={`ob-done${r.status === "ok" ? "" : " bad"}`}>{r.status === "ok" ? <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true"><path d="M5 12l5 5 9-10" /></svg> : null}{r.status === "ok" ? "Done" : "It didn’t finish"}{took ? ` in ${took}` : ""} · {usd(r.cost_usd)}, free during setup</div>
            <div className="ob-run-t">{view.name}’s first run</div>
            {numbers.length > 0 && <div className="ob-stats">{numbers.map((n) => <div key={n.name}><b>{n.value.toLocaleString("en-US")}</b><span>{n.name}</span></div>)}</div>}
            <p className="ob-sum">{r.status === "ok" ? firstSentence(r.summary ?? "Done.", 420) : firstSentence(r.error ?? r.summary ?? "See the run for why.", 300)}</p>
            <div className="ob-cost">{view.name} is now on duty and runs on its schedule. Avery adds a summary of the whole crew each morning.{view.approvalsPending ? ` ${view.approvalsPending} approval${view.approvalsPending === 1 ? "" : "s"} wait${view.approvalsPending === 1 ? "s" : ""} for you on your Company page.` : ""}</div>
            <a className="ob-link" href={`/runs/${r.id}`}>See the whole run</a>
            {Hosted && <div className="ob-credits"><Hosted back="start" owner={owner} query={query} compact /></div>}
            {desk}
          </div>
        ) : desk}
      </aside>
    </div>
  );
}

/** First run when every pick waits on a tool (brand book onboarding slice 1): the picks with Connect, and Next: your brand book. */
function WaitingRun({ rows, owner }: { rows: RunRow[]; owner: boolean }) {
  return (
    <div className="ob-tasks">
      <section className="ob-list" style={{ gap: 14 }}>
        <h1 className="ob-h2">Your {agentsWord(rows.length)} {rows.length === 1 ? "is" : "are"} set up. {rows.length === 1 ? "It waits on a tool." : "Each one waits on a tool."}</h1>
        <p className="ob-sub">{rows.length === 1 ? "It starts" : "They start"} the moment {rows.length === 1 ? "its" : "their"} tool is connected, now or any time from Connections. Nothing is lost by moving on.</p>
        <RunRows rows={rows} sel={null} />
      </section>
      <aside className="wg-glass ob-run" aria-label="Next">
        <div className="wg-eyebrow">Next</div>
        <div className="ob-run-t">Your brand book needs no tool, and every agent uses it.</div>
        <p className="ob-sum">Tell your agents who you are, who you serve and how you sound, so their first drafts sound like you.</p>
        {owner ? <ActionButton className="ob-btn wide" action={setupToBrand}>Next: your brand book</ActionButton> : <span className="sub">An owner of this business finishes setup.</span>}
        <div className="ob-later"><ActionButton className="ob-link" action={setupToCompany} follow>Skip setup and go to your Company page</ActionButton></div>
      </aside>
    </div>
  );
}

/** Brand book, setup's last step: one read of the book (to start where it left off) and the company seat's name. */
async function Brand({ owner, name, query }: { owner: boolean; name: string; query: { claude?: string } }) {
  const [book, org, claude] = await Promise.all([loadBook(), loadOrg().catch(() => null), claudeState()]);
  const seat = org ? companySeat(org) : null;
  const seatName = seat?.holder === "agent" && seat.agentId ? (await agentNames([seat.agentId]).catch(() => ({} as Record<string, string>)))[seat.agentId] ?? null : null;
  const next = walkNext(book.kept, book.drafts, null);
  // the interview thinks with Claude (slice 2): until the business has a working key or OPERATOR's Claude, Do it here waits on that choice
  const choice = !claudeReady(claude) ? <ClaudeChoice state={claude} picked={pickedChoice(claude, query.claude)} owner={owner} back="start" query={query} /> : null;
  return <BrandStep name={name} seat={seatName} minutes={bookMinutes()} talks={talkRange()} firstTitle={next ? sectionOf(next).title : null} owner={owner} claude={choice} start={setupBrandStart} skip={setupToCompany} />;
}
