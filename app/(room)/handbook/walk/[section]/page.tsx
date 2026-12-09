import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireSession } from "@/dashboard/data";
import { atLeast } from "@/core/roles";
import { loadBusiness } from "@/core/business";
import { UNKNOWN_BUSINESS } from "@/core/business-rules";
import { loadOrg, agentNames } from "@/core/org";
import { companySeat } from "@/core/org-rules";
import { loadHandbookRows, loadSectionRows } from "@/core/handbook";
import { interviewHistory, INTERVIEW_MISSING } from "@/core/brand-interview";
import { setupState } from "@/core/setup";
import { claudeState } from "@/dashboard/claude";
import { claudeReady } from "@/core/claude-choice-rules";
import { HANDBOOK_HREF, brandCards, handbookEditHref, cardLinesFor, checkSection, draftsOf, isSectionId, keptOf, sectionOf, sectionPrompt, type SectionId } from "@/core/handbook-rules";
import { INTERVIEW_CAP_USD, railOf, stepOf } from "@/core/brand-interview-rules";
import { WALK_IDS, brandWalkHref, minutesFor, walkNext, walkSteps, type BrandWay } from "@/core/brand-onboarding-rules";
import { setupBrandDone } from "@/dashboard/setupActions";
import { myApp } from "@/core/operator-mcp";
import { brandStepOpen, stageOf } from "@/core/setup-rules";
import { ActionButton } from "@/dashboard/components/client";
import { BrandInterview, type DraftCard, type Line } from "@/dashboard/components/brandInterview";
import { OwnPaste, WalkBar, WalkKeep } from "@/dashboard/components/brandWalk";
import { CopyPrompt } from "@/dashboard/components/brandClient";

// The walk on OPERATOR (brand book onboarding slice 2, decided 2026-12-03), ported from the approved mockup's "Do it
// here: the walk": the sections as a stepper, this section's interview in the middle, its questions and the waiting
// draft with Keep and continue in the rail. Setup's Start and the Company page's Finish your brand book card open it.
// One read round; Keep and continue keeps the draft and moves on to the next open section in the client. On a phone
// (decided 2026-12-09, the approved phone mockup) one section bar and its sheet replace the title line, the chips, the
// heading and the rail, the chat is the one thing that scrolls, and the answer box (or the Keep bar) sits at the bottom.

const CHECK = <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" aria-hidden="true"><path d="M5 12l5 5 9-10" /></svg>;

export default async function BrandWalkPage({ params, searchParams }: { params: Promise<{ section: string }>; searchParams: Promise<{ way?: string }> }) {
  const [{ section }, sp] = await Promise.all([params, searchParams]);
  const way: BrandWay = sp.way === "own" ? "own" : "here";
  if (!isSectionId(section)) notFound();
  const id: SectionId = section;
  const s = sectionOf(id);
  if (!s.interview) redirect(handbookEditHref(id));
  const [me, biz, org, rows, versions, history, setup, claude, app] = await Promise.all([
    requireSession(), loadBusiness().catch(() => UNKNOWN_BUSINESS), loadOrg().catch(() => null), loadHandbookRows(), loadSectionRows(id), interviewHistory(id), setupState(), claudeState().catch(() => null),
    requireSession().then(myApp).catch(() => null),
  ]);
  const seat = org ? companySeat(org) : null;
  const agentId = seat?.holder === "agent" ? seat.agentId : null;
  const name = agentId ? (await agentNames([agentId]))[agentId] ?? "Your chief of staff" : "Your chief of staff";
  const kept = keptOf(rows), drafts = draftsOf(rows), draft = drafts[id];
  const cards = brandCards(kept, drafts, WALK_IDS);
  const steps = walkSteps(cards, id);
  const nextId = walkNext(kept, drafts, id);
  const next = nextId ? { href: brandWalkHref(nextId, way), title: sectionOf(nextId).title } : null;
  const owner = atLeast(me.role, "owner"), approver = atLeast(me.role, "approver");
  // setup's Brand book step (decided 2026-12-06): Finish later and the last keep go on to Pick your tasks
  const inSetup = brandStepOpen(setup);
  const byId = new Map(versions.map((v) => [v.id, v]));
  const card = (draftId: string | null): DraftCard | null => {
    const v = draftId ? byId.get(draftId) : null;
    if (!v) return null;
    const c = checkSection(id, v.fields);
    if (!("fields" in c)) return null;
    return { id: v.id, version: v.version, state: v.state, fields: c.fields, lines: cardLinesFor(id, c.fields) };
  };
  const lines: Line[] = (history ?? []).map((r) => ({ id: r.id, role: r.role, kind: r.kind, text: r.text, notes: r.notes, draft: r.role === "agent" ? card(r.draft_id) : null }));
  const waiting = draft ? card(draft.id) : null;
  const step = stepOf(history ?? []);
  const rail = railOf(id, step);
  const av = name.slice(0, 2).toUpperCase();
  const later = HANDBOOK_HREF;
  const prompt = sectionPrompt(id, kept, biz.name);
  const finish = inSetup && owner && !next ? setupBrandDone : undefined;
  const pct = Math.round((steps.filter((x) => x.state === "kept").length / steps.length) * 100);
  // the phone's section bar and its sheet (decided 2026-12-09, the approved phone mockup)
  const qn = Math.min(Math.max(step, 1), s.questions.length);
  const where = `${steps.find((x) => x.state === "now")?.n ?? 1} of ${steps.length}`;
  const sub = way === "own" ? `With your own AI · ${where}` : waiting && waiting.state === "draft" ? `Draft ready · ${where}` : `Question ${qn} of ${s.questions.length} · ${where}`;
  const sheetSteps = steps.map((x) => ({ ...x, href: sectionOf(x.id).interview ? brandWalkHref(x.id, way) : handbookEditHref(x.id) }));
  const other = way === "own" ? <Link href={brandWalkHref(id, "here")} className="bw-a">Do it here instead</Link>
    : !(owner && app) ? <Link href={brandWalkHref(id, "own")} className="bw-a">Use your own AI instead</Link> : null;
  const finishLater = inSetup && owner ? <ActionButton className="bw-a mute" action={setupBrandDone} follow>Finish later</ActionButton> : <Link href={later} className="bw-a mute">Finish later</Link>;
  const note = way === "own" ? "" : `${inSetup ? "Free during setup. " : ""}Each message is a short run of ${name}, at most $${INTERVIEW_CAP_USD.toFixed(2)}. Only what you keep reaches your agents.`;
  return (
    <div className={`dp bw ${way}`}>
      <WalkBar n={steps.find((x) => x.state === "now")?.n ?? 1} title={s.title} sub={sub} questions={way === "own" ? [] : rail} steps={sheetSteps} note={note} other={other} later={finishLater} />
      <div className="bw-segs" aria-hidden="true">{steps.map((x) => <i key={x.id} className={x.state} />)}</div>
      <div className="bw-top">
        <span className="bw-where">{inSetup ? `Your handbook · ${stageOf("brand")}` : `Handbook · ${biz.name}`}</span>
        {/* with their AI connected to OPERATOR, an owner's AI saves drafts itself (draft_brand is the owner's) (tools-first onboarding slice 2): no copy and paste */}
        {other}
        {finishLater}
      </div>
      <div className="bw-line" aria-hidden="true"><i style={{ width: `${Math.max(pct, 4)}%` }} /></div>
      <nav className="bw-steps" aria-label="Handbook sections">
        {steps.map((x) => x.state === "now"
          ? <span key={x.id} className="bw-step now" aria-current="step">{x.n} {x.title}</span>
          : <Link key={x.id} href={sectionOf(x.id).interview ? brandWalkHref(x.id, way) : handbookEditHref(x.id)} className={`bw-step ${x.state}`}>{x.state === "kept" && CHECK}{x.n} {x.title}{x.state === "draft" ? " · draft" : ""}</Link>)}
      </nav>
      {way === "own" ? (
        <div className="bw-body">
          <section className="bw-main">
            <div className="bw-h"><h1>{s.title}</h1><span>{s.questions.length} questions · about {minutesFor(id)} minutes with your AI</span></div>
            <div className="bw-n"><i className="on">1</i>Copy this prompt into ChatGPT, Claude or any chat</div>
            <div className="bw-prompt">
              <pre>{prompt}</pre>
              <CopyPrompt cls="bw-copy" label="Copy the whole prompt" text={prompt} />
            </div>
            <p className="bw-note">Later sections carry the parts you&apos;ve already kept, so your AI doesn&apos;t ask again. Is your Claude connected to OPERATOR? It can save the draft itself (draft_brand), and it shows up here.</p>
          </section>
          <aside className="bw-rail own" aria-label="Bring the answer back">
            <div className="bw-n"><i>2</i>Answer its questions there</div>
            <div className="bw-n"><i>3</i>Paste its last reply here</div>
            <OwnPaste section={id} title={s.title} owner={owner} approver={approver} waiting={waiting && waiting.state === "draft" ? { id: waiting.id, lines: waiting.lines } : null} next={next?.href ?? later} editHref={handbookEditHref(id)} finish={finish} />
          </aside>
        </div>
      ) : (
        <div className="bw-body">
          <section className="bw-main">
            <div className="bw-h"><h1>{s.title}</h1><span>Question {Math.min(Math.max(step, 1), s.questions.length)} of {s.questions.length} · about {minutesFor(id)} minutes</span></div>
            {history == null && <div className="bb-panel bb-note">{INTERVIEW_MISSING}</div>}
            {!agentId && <div className="bb-panel bb-note">Nobody holds the company seat, so there&apos;s no one to interview you. Put an agent in it on Company › Departments, or fill this section in by hand with <Link href={handbookEditHref(id)}>Edit</Link>.</div>}
            {claude && !claudeReady(claude) && <div className="bb-panel bb-note">Your agents need Claude to think with before {name} can interview you. Choose how on <Link href="/connections/ai/claude">Connections › Claude</Link>, then come back.</div>}
            <div className="bbi bw-chat"><BrandInterview section={id} lines={lines} av={av} agentName={name} first={s.questions[0]} owner={owner} editHref={handbookEditHref(id)} canTalk={approver && !!agentId} next={next ?? { href: later, title: "", finish }} /></div>
          </section>
          <aside className="bw-rail" aria-label="About this section">
            <div className="bw-panel">
              <span className="bw-lab">The questions</span>
              <ol className="bw-qs">{rail.map((q, i) => <li key={i} className={q.state}>{q.q}</li>)}</ol>
            </div>
            <div className="bw-panel solid">
              <span className="bw-lab">{waiting ? "The draft is ready" : "When the draft is ready"}</span>
              {waiting
                ? <ul className="bbi-lines">{waiting.lines.map((x, i) => <li key={i}>{x}</li>)}</ul>
                : <p className="bw-p">{name} drafts the section here. You read it, then <b>Keep and continue</b>{next ? ` to ${next.title}` : ""}, or Edit first, or keep talking.</p>}
              <WalkKeep draftId={waiting && waiting.state === "draft" && id !== "story" ? waiting.id : null} owner={owner} next={next?.href ?? later} editHref={handbookEditHref(id)} finish={finish} />
              {id === "story" && waiting && <span className="bw-p">Pick your line on the card in the conversation.</span>}
            </div>
            <p className="bw-note">{note}</p>
          </aside>
        </div>
      )}
    </div>
  );
}
