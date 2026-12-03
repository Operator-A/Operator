import Link from "next/link";
import { notFound } from "next/navigation";
import { getTz, requireSession } from "@/dashboard/data";
import { atLeast } from "@/core/roles";
import { loadBusiness } from "@/core/business";
import { UNKNOWN_BUSINESS } from "@/core/business-rules";
import { loadBrandRows, loadSectionRows } from "@/core/brand";
import {
  SECTIONS, brandEditHref, brandHref, cardLinesFor, changedFields, checkSection, sectionPrompt, draftsOf, isSectionId, keptOf, keptRowsOf, opensFor, sectionOf, waitsOn,
  type Field, type Fields, type SectionId,
} from "@/core/brand-rules";
import { companyHref } from "@/dashboard/company-rules";
import { brandInterviewHref } from "@/core/brand-interview-rules";
import { brandWalkHref } from "@/core/brand-onboarding-rules";
import { ActionButton } from "@/dashboard/components/client";
import { BrandForm, CopyPrompt } from "@/dashboard/components/brandClient";
import { discardBrand, keepBrand } from "@/dashboard/brandActions";

// A section of the brand book (docs/brand-book.md, slice 2), to the approved mockup's kept-section page: what is
// kept, a waiting draft with Keep and Discard (owner only), what every agent reads from it, its questions with Copy
// prompt, its versions, and the Edit form (?edit=1), which saves a draft. One read round.

const SOURCE: Record<string, string> = { interview: "the interview", edit: "the Edit form", mcp: "Claude", agent: "an agent" };
const BACK = <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="m15 18-6-6 6-6" /></svg>;

/** A section's fields, laid out by its shape: groups as cards, lists as bullets, text as labelled lines. */
function Show({ shape, f }: { shape: readonly Field[]; f: Fields }) {
  const groups = shape.filter((d) => d.kind === "group" && Array.isArray(f[d.key]) && (f[d.key] as unknown[]).length);
  const flat = shape.filter((d) => d.kind !== "group" && f[d.key] != null);
  return (
    <>
      {flat.length > 0 && (
        <div className="bb-panel"><dl className="bb-kv">{flat.map((d) => {
          const v = f[d.key];
          return [<dt key={`${d.key}t`}>{d.label}</dt>, <dd key={`${d.key}d`}>{Array.isArray(v) ? <ul>{(v as string[]).map((x, i) => <li key={i}>{d.kind === "colors" ? <><i className="bb-sw" style={{ background: x }} />{x}</> : x}</li>)}</ul> : d.kind === "color" ? <><i className="bb-sw" style={{ background: String(v) }} />{String(v)}</> : String(v)}</dd>];
        })}</dl></div>
      )}
      {groups.map((g) => g.kind === "group" && (
        <div key={g.key} className="bb-profs">{(f[g.key] as Fields[]).map((r, i) => (
          <article key={i} className="bb-prof">
            <b className="bb-pn">{String(r.name ?? `${g.label} ${i + 1}`)}</b>
            {r.line ? <span className="bb-sub">{String(r.line)}</span> : null}
            <dl className="bb-kv">{g.fields.filter((x) => x.key !== "name" && x.key !== "line" && r[x.key] != null).map((x) => [<dt key={`${x.key}t`}>{x.label}</dt>, <dd key={`${x.key}d`}>{String(r[x.key])}</dd>])}</dl>
          </article>
        ))}</div>
      ))}
    </>
  );
}

const day = (iso: string | null, tz: string) => (iso ? new Date(iso).toLocaleDateString("en-US", { timeZone: tz, month: "short", day: "numeric" }) : "");

export default async function BrandSection({ params, searchParams }: { params: Promise<{ section: string }>; searchParams: Promise<{ edit?: string }> }) {
  const [{ section }, sp, me, tz, biz] = await Promise.all([params, searchParams, requireSession(), getTz(), loadBusiness().catch(() => UNKNOWN_BUSINESS)]);
  if (!isSectionId(section)) notFound();
  const id: SectionId = section;
  const [rows, versions] = await Promise.all([loadBrandRows(), loadSectionRows(id)]);
  const s = sectionOf(id);
  const kept = keptOf(rows), draft = draftsOf(rows)[id], keptRow = keptRowsOf(rows)[id];
  const mine = kept[id];
  const have = new Set(SECTIONS.map((x) => x.id).filter((x) => kept[x]));
  const open = opensFor(id, have);
  const owner = atLeast(me.role, "owner"), approver = atLeast(me.role, "approver");
  const editing = sp.edit != null && approver;
  const draftFields = draft ? (() => { const c = checkSection(id, draft.fields); return "fields" in c ? c.fields : null; })() : null;
  const lines = mine ? cardLinesFor(id, mine) : [];
  // what changed in each version, against the one before it
  const shown = versions.map((v, i) => {
    const before = versions.slice(i + 1).find((x) => x.state === "kept" || x.state === "replaced");
    const a = checkSection(id, v.fields), b = before ? checkSection(id, before.fields) : null;
    return { v, changed: "fields" in a ? changedFields(id, b && "fields" in b ? b.fields : null, a.fields) : [] };
  });
  return (
    <div className="dp bbp">
      <div className="bbp-crumb"><Link href={companyHref("brand")}>{BACK}Brand book</Link></div>
      <div className="bbp-head">
        <div className="bbp-hl">
          <span className="bb-lab">Section {s.n} of {SECTIONS.length}{s.buildsOn.length ? ` · builds on ${s.buildsOn.map((b) => sectionOf(b).title).join(" and ")}` : ""}</span>
          <div className="bbp-title"><h1>{s.title}</h1>{draft ? <span className="bb-chip draft">Draft</span> : mine ? <span className="bb-chip kept">Kept</span> : <span className="bb-chip wait">{open ? "Not started" : "Locked"}</span>}</div>
          <span className="bb-sub">{keptRow ? `Kept on ${day(keptRow.kept_at, tz)} · version ${keptRow.version} · from ${SOURCE[keptRow.source] ?? "OPERATOR"}` : s.sub}</span>
        </div>
        <div className="bbp-btns">
          {versions.length > 0 && <a href="#versions" className="bb-btn">Versions</a>}
          {approver && !editing && s.interview && <Link href={brandInterviewHref(id)} className={`bb-btn${mine || draft ? "" : " dark"}`}>{mine || draft ? "Talk it through again" : "Start the interview"}</Link>}
          {approver && !editing && <Link href={brandEditHref(id)} className={`bb-btn${mine || draft || s.interview ? "" : " dark"}`}>{mine || draft ? "Edit" : "Fill it in"}</Link>}
        </div>
      </div>

      <div className="bbp-body">
        {!open && !mine && !draft && <div className="bb-panel bb-note">Best filled in after {waitsOn(id, have).join(" and ")}: each section builds on the ones before it. You can still fill it in by hand now.</div>}

        {editing && (
          <div className="bb-panel">
            <b className="bb-h2">Edit {s.title}</b>
            <p className="bb-sub">Saving makes a draft. Nothing changes for agents until {owner ? "you keep it" : "an owner keeps it"}.</p>
            <BrandForm section={id} shape={s.fields} initial={draftFields ?? mine ?? {}} doneHref={brandHref(id)} />
          </div>
        )}

        {draft && draftFields && !editing && (
          <div className="bb-panel bb-draft">
            <div className="bb-top"><span className="bb-chip draft">Draft</span><b>Version {draft.version}, from {SOURCE[draft.source] ?? "OPERATOR"}</b><span className="bb-meta">{day(draft.created_at, tz)}</span></div>
            <Show shape={s.fields} f={draftFields} />
            <div className="bbp-btns">
              <ActionButton className="bb-btn dark" action={keepBrand.bind(null, draft.id)} disabled={!owner} title={owner ? undefined : "Only an owner can keep a draft"}>Keep this version</ActionButton>
              <ActionButton className="bb-btn" action={discardBrand.bind(null, draft.id, id)} disabled={!owner}>Discard</ActionButton>
              <Link href={brandEditHref(id)} className="bb-btn">Edit first</Link>
            </div>
            <span className="bb-meta">{draft.source === "edit" ? "Written by a person." : draft.source === "agent" ? <>Written by {draft.made_by ?? "an agent"}{draft.run_id && <> in <Link href={`/runs/${draft.run_id}`}>this run</Link></>}.</> : "Written by a model."} Agents don&apos;t see it until {owner ? "you keep it" : "an owner keeps it"}.</span>
          </div>
        )}

        {mine && !editing && <Show shape={s.fields} f={mine} />}

        {!mine && !draft && !editing && <div className="bb-panel bb-note">Nothing kept yet. {approver ? s.interview ? "Start the interview, fill it in by hand, or copy the whole prompt below into your own AI." : "Fill it in by hand." : "An approver can fill it in."}</div>}

        <div className="bbp-two">
          <div className="bb-panel">
            <b className="bb-h3">What every agent reads</b>
            {lines.length ? <><p className="bb-sub">These lines go into the brand card on every run:</p><pre className="bb-mono">{lines.join("\n")}</pre></> : <p className="bb-sub">{id === "look" ? "Agents don't read this section; it's for you and your team." : "Nothing yet: only a kept version reaches agents."}</p>}
            {id !== "look" && <span className="bb-meta">Agents you give the Brand book tool can read it in full.</span>}
          </div>
          <div className="bb-panel">
            <b className="bb-h3">Questions</b>
            <ol className="bb-qs">{s.questions.map((q, i) => <li key={i}><span>{q}</span></li>)}</ol>
            {s.interview && <>
              <p className="bb-sub">Work through them with your own AI: one prompt covers the whole section, with your kept sections filled in, and ends with a block you paste back.</p>
              <div className="bbp-btns"><CopyPrompt label="Copy the whole prompt" text={sectionPrompt(id, kept, biz.name)} />{approver && <Link href={brandWalkHref(id, "own")} className="bb-btn sm">Paste its answer</Link>}</div>
            </>}
          </div>
        </div>

        {versions.length > 0 && (
          <details className="bb-panel" id="versions">
            <summary className="bb-h3">Versions ({versions.length})</summary>
            <ul className="bb-vers">{shown.map(({ v, changed }) => (
              <li key={v.id}><b>Version {v.version}</b><span className={`bb-chip ${v.state === "kept" ? "kept" : v.state === "draft" ? "draft" : "wait"}`}>{v.state === "kept" ? "Kept" : v.state === "draft" ? "Draft" : v.state === "replaced" ? "Replaced" : "Discarded"}</span><span className="bb-meta">{day(v.created_at, tz)} · from {SOURCE[v.source] ?? "OPERATOR"}{changed.length ? ` · ${changed.join(", ")}` : ""}</span></li>
            ))}</ul>
          </details>
        )}
      </div>
    </div>
  );
}
