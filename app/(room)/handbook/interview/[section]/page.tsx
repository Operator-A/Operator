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
import { HANDBOOK_HREF, chapterHref, sectionsIn, handbookEditHref, handbookHref, cardLinesFor, checkSection, sectionPrompt, draftsOf, isSectionId, keptOf, sectionOf, type SectionId } from "@/core/handbook-rules";
import { railOf, stepOf } from "@/core/brand-interview-rules";
import { CopyPrompt } from "@/dashboard/components/brandClient";
import { BrandInterview, PasteDocButton, type DraftCard, type Line } from "@/dashboard/components/brandInterview";

// The brand interview (docs/handbook.md, slice 3), to the approved mockup: its own page, not a drawer. A back
// button to the Brand book, the section's title and state, Copy a prompt and Paste a doc in the header; the
// conversation in the middle with the draft card under the reply that saved one; the section's questions and the
// kept sections it builds on in the rail. One read round.

const BACK = <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="m15 18-6-6 6-6" /></svg>;

export default async function BrandInterviewPage({ params }: { params: Promise<{ section: string }> }) {
  const { section } = await params;
  if (!isSectionId(section)) notFound();
  const id: SectionId = section;
  const s = sectionOf(id);
  if (!s.interview) redirect(handbookEditHref(id));
  const [me, biz, org, rows, versions, history] = await Promise.all([
    requireSession(), loadBusiness().catch(() => UNKNOWN_BUSINESS), loadOrg().catch(() => null), loadHandbookRows(), loadSectionRows(id), interviewHistory(id),
  ]);
  const seat = org ? companySeat(org) : null;
  const agentId = seat?.holder === "agent" ? seat.agentId : null;
  const name = agentId ? (await agentNames([agentId]))[agentId] ?? "Your chief of staff" : "Your chief of staff";
  const kept = keptOf(rows), draft = draftsOf(rows)[id];
  const owner = atLeast(me.role, "owner"), approver = atLeast(me.role, "approver");
  const byId = new Map(versions.map((v) => [v.id, v]));
  const card = (draftId: string | null): DraftCard | null => {
    const v = draftId ? byId.get(draftId) : null;
    if (!v) return null;
    const c = checkSection(id, v.fields);
    if (!("fields" in c)) return null;
    return { id: v.id, version: v.version, state: v.state, fields: c.fields, lines: cardLinesFor(id, c.fields) };
  };
  const lines: Line[] = (history ?? []).map((r) => ({ id: r.id, role: r.role, kind: r.kind, text: r.text, notes: r.notes, draft: r.role === "agent" ? card(r.draft_id) : null }));
  const step = stepOf(history ?? []);
  const rail = railOf(id, step);
  const done = rail.filter((q) => q.state === "done").length;
  const av = name.slice(0, 2).toUpperCase();
  return (
    <div className="dp bbi">
      <div className="bbi-head">
        <Link href={s.chapter === "about" ? HANDBOOK_HREF : chapterHref(s.chapter)} className="bb-btn bbi-back" aria-label="Back">{BACK}</Link>
        <div className="bbi-ht">
          <span className="bbi-crumb">{s.chapter === "about" ? "Handbook" : `Voice · Section ${s.n} of ${sectionsIn(s.chapter).length}`}</span>
          <b>{s.title}</b>
          <span className="bbi-dots" aria-label={`Question ${Math.max(step, 1)} of ${s.questions.length}`}>{rail.map((q, i) => <i key={i} className={q.state} />)}<span>{Math.max(step, 1)} of {s.questions.length}</span></span>
        </div>
        {draft ? <span className="bb-chip draft">Draft</span> : kept[id] ? <span className="bb-chip kept">Kept</span> : null}
        <div className="bbi-hb">
          <CopyPrompt cls="bb-btn" label="Copy the whole prompt for your own AI" text={sectionPrompt(id, kept, biz.name)} />
          {approver && <PasteDocButton />}
        </div>
      </div>
      <div className="bbi-body">
        <div className="bbi-main">
          {history == null && <div className="bb-panel bb-note">{INTERVIEW_MISSING}</div>}
          {!agentId && <div className="bb-panel bb-note">Nobody holds the company seat, so there&apos;s no one to interview you. Put an agent in it on Company › Departments, or fill this section in by hand with <Link href={handbookEditHref(id)}>Edit</Link>.</div>}
          <BrandInterview section={id} lines={lines} av={av} agentName={name} first={s.questions[0]} owner={owner} editHref={handbookEditHref(id)} canTalk={approver && !!agentId} />
        </div>
        <aside className="bbi-rail" aria-label="About this section">
          <div className="bbi-rs">
            <span className="bb-lab">Questions</span>
            <div className="bbi-bar"><i style={{ width: `${(done / s.questions.length) * 100}%` }} /></div>
            {rail.map((q, i) => <div key={i} className={`bbi-q ${q.state}`}><i>{q.state === "done" ? "✓" : i + 1}</i>{q.q}</div>)}
          </div>
          {s.buildsOn.length > 0 && (
            <div className="bbi-rs">
              <span className="bb-lab">Builds on</span>
              {s.buildsOn.map((b) => <Link key={b} href={handbookHref(b)} className="bbi-bo"><span className={`bb-num ${kept[b] ? "k" : ""}`}>{sectionOf(b).n}</span>{sectionOf(b).title}{kept[b] ? "" : " (not kept yet)"}</Link>)}
            </div>
          )}
          <p className="bbi-about">{name} asks, notices, and drafts. You decide what gets kept. You can leave and come back; the conversation is saved.</p>
        </aside>
      </div>
    </div>
  );
}
