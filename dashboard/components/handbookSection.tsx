import Link from "next/link";
import {
  HANDBOOK_HREF, SECTION_IDS, capsNote, chapterHref, fieldRows, handbookEditHref, handbookHref, cardLinesFor, checkSection, sectionPrompt, draftsOf,
  confirmedLately, keptOf, keptRowsOf, opensFor, sectionOf, sectionsIn, staleDays, waitsOn, type BrandRow, type Field, type Fields, type SectionId,
} from "@/core/handbook-rules";
import { StillTrue } from "@/dashboard/components/handbookStillTrue";
import { brandInterviewHref } from "@/core/brand-interview-rules";
import { WALK_IDS, brandWalkHref } from "@/core/brand-onboarding-rules";
import { ActionButton } from "@/dashboard/components/client";
import { BrandForm, CopyPrompt } from "@/dashboard/components/brandClient";
import { discardBrand, keepBrand } from "@/dashboard/brandActions";

// A Handbook section (handbook slice 1, docs/handbook.md; the brand book's section page before it), to the approved
// mockup's "A section with an agent's draft": a back button, the title; on the left a waiting draft's banner with Keep
// and Discard (owner only) over the section's fields, changed ones marked with the kept text struck through, or the Edit
// form (?edit=1, which saves a draft); on the right what every agent reads, the caps note on a money policy, the
// questions with Copy prompt, and the versions. One read round. Slice 4: Still true? on a kept section 90 days on.

const SOURCE: Record<string, string> = { interview: "the interview", edit: "the Edit form", mcp: "Claude", agent: "an agent" };
const isVoiceOrAbout = (id: SectionId) => WALK_IDS.includes(id);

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

const BACK = <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>;

/** One field's value as text: a list one per line, anything else as it is. */
const asText = (v: unknown) => (Array.isArray(v) ? (v as unknown[]).map(String).join("\n") : v == null ? "" : String(v));

/** The section's caps as the gateway holds them, for the caps note on a money policy (read by the page). */
export type SectionCaps = Partial<Record<"max_refund_usd" | "max_monthly_refunds_usd" | "max_discount_percent" | "max_discount_uses" | "max_discount_days", { value: number }>>;

export function HandbookSectionView({ id, rows, versions, caps, owner, approver, editing, tz, bizName, now }: {
  id: SectionId; rows: BrandRow[]; versions: BrandRow[]; caps: SectionCaps | null; owner: boolean; approver: boolean; editing: boolean; tz: string; bizName: string; now: number;
}) {
  const s = sectionOf(id);
  const kept = keptOf(rows), draft = draftsOf(rows)[id], keptRow = keptRowsOf(rows)[id];
  const mine = kept[id];
  const have = new Set(SECTION_IDS.filter((x) => kept[x]));
  const open = opensFor(id, have);
  const draftFields = draft ? (() => { const c = checkSection(id, draft.fields); return "fields" in c ? c.fields : null; })() : null;
  const lines = mine ? cardLinesFor(id, mine) : [];
  const fields = fieldRows(id, mine, draftFields);
  const back = s.chapter === "about" ? HANDBOOK_HREF : chapterHref(s.chapter);
  const chapter = s.chapter === "about" ? "Handbook" : s.chapter === "voice" ? "Voice" : "Policies";
  const of = sectionsIn(s.chapter).length;
  const note = caps ? capsNote(id, { refund: caps.max_refund_usd?.value, refundMonth: caps.max_monthly_refunds_usd?.value, discountPct: caps.max_discount_percent?.value, discountUses: caps.max_discount_uses?.value, discountDays: caps.max_discount_days?.value }) : null;
  const who = draft ? (draft.source === "agent" ? (draft.made_by ?? "An agent") : SOURCE[draft.source] ? `From ${SOURCE[draft.source]}` : "A draft") : "";
  return (
    <div className="dp hbs">
      <header className="hb-sh">
        <Link href={back} className="hb-back" aria-label={`Back to ${chapter}`}>{BACK}</Link>
        <div className="hb-hl">
          <span className="bb-lab">{chapter}{of > 1 ? ` · ${s.n} of ${of}` : ""}{s.buildsOn.length ? ` · builds on ${s.buildsOn.map((b) => sectionOf(b).title).join(" and ")}` : ""}</span>
          <div className="bbp-title"><h1>{s.title}</h1>{draft ? <span className="bb-chip draft">Draft</span> : mine ? <span className="bb-chip kept">Kept</span> : <span className="bb-chip wait">{open ? "Not started" : "Locked"}</span>}</div>
          <span className="bb-sub">{keptRow ? `Kept on ${day(keptRow.kept_at, tz)} · version ${keptRow.version} · from ${SOURCE[keptRow.source] ?? "OPERATOR"}` : s.sub}</span>
        </div>
        <div className="bbp-btns">
          {approver && !editing && s.interview && <Link href={brandInterviewHref(id)} className={`bb-btn${mine || draft ? "" : " dark"}`}>{mine || draft ? "Talk it through again" : "Start the interview"}</Link>}
          {approver && !editing && <Link href={handbookEditHref(id)} className={`bb-btn${mine || draft || s.interview ? "" : " dark"}`}>{mine || draft ? "Edit" : "Fill it in"}</Link>}
        </div>
      </header>

      <div className="hbs-main">
        <section className="hbs-doc">
          {draft && draftFields && !editing && (
            <div className="hbs-banner">
              <span className="hbs-av" aria-hidden="true">{who.replace(/^From /, "").slice(0, 1).toUpperCase()}</span>
              <span className="hbs-bt"><b>{draft.source === "agent" ? `${who} suggests a new version` : `Version ${draft.version} waits for you`}</b><span>{draft.source === "agent" ? "Drafted" : `${who},`} {day(draft.created_at, tz)}.{draft.run_id && <> <Link href={`/runs/${draft.run_id}`}>See the run</Link></>} Agents don&apos;t read it until {owner ? "you keep it" : "an owner keeps it"}.</span></span>
              <ActionButton className="hbs-discard" action={discardBrand.bind(null, draft.id, id)} disabled={!owner}>Discard</ActionButton>
              <ActionButton className="hbs-keepv" action={keepBrand.bind(null, draft.id)} disabled={!owner} title={owner ? undefined : "Only an owner can keep a draft"}>Keep this version</ActionButton>
            </div>
          )}

          {keptRow && !draft && !editing && id !== "look" && <StillTrue rowId={keptRow.id} days={staleDays(keptRow, now)} fresh={confirmedLately(keptRow, now)} owner={owner} editHref={handbookEditHref(id)} />}

          {!open && !mine && !draft && <div className="bb-note hbs-note">Best filled in after {waitsOn(id, have).join(" and ")}: each section builds on the ones before it. You can still fill it in by hand now.</div>}

          {editing && (
            <div className="hbs-edit">
              <b className="bb-h2">Edit {s.title}</b>
              <p className="bb-sub">Saving makes a draft. Nothing changes for agents until {owner ? "you keep it" : "an owner keeps it"}.</p>
              <BrandForm section={id} shape={s.fields} initial={draftFields ?? mine ?? {}} doneHref={handbookHref(id)} />
            </div>
          )}

          {!editing && fields.map((f) => (
            <div key={f.key} className="hbs-row">
              <span className="hbs-lab">{f.label}</span>
              <span className="hbs-val">
                {f.changed && f.old != null && !f.group && <span className="hbs-old">{asText(f.old)}</span>}
                {f.group ? <Show shape={s.fields.filter((x) => x.key === f.key)} f={{ [f.key]: f.now }} /> : f.now == null ? <span className="hbs-old">Taken out</span> : <span className={f.changed ? "hbs-new" : undefined}>{asText(f.now)}</span>}
              </span>
            </div>
          ))}

          {!mine && !draft && !editing && <div className="bb-note hbs-note">Nothing kept yet. {approver ? s.interview ? "Start the interview, fill it in by hand, or copy the whole prompt into your own AI." : "Fill it in by hand, or copy the prompt into your own AI." : "An approver can fill it in."}</div>}
        </section>

        <aside className="hbs-rail">
          <div className="hbs-card">
            <b>What every agent reads</b>
            {lines.length ? <p className="hbs-reads">{lines.join(" ")}</p> : <p className="hbs-reads">{id === "look" ? "Agents don't read this section; it's for you and your team." : "Nothing yet: only a kept version reaches agents."}</p>}
            {id !== "look" && <span className="bb-meta">Agents you give the Handbook tool can read it in full.</span>}
          </div>
          {note && (
            <div className="hbs-card caps">
              <b>This doesn&apos;t change your caps</b>
              <p>{note} <Link href="/settings/limits">Change caps in Settings › Limits</Link></p>
            </div>
          )}
          {id !== "look" && (
            <div className="hbs-card">
              <b>Questions</b>
              <ol className="bb-qs">{s.questions.map((q, i) => <li key={i}><span>{q}</span></li>)}</ol>
              <div className="bbp-btns"><CopyPrompt label="Copy a prompt for your own AI" text={sectionPrompt(id, kept, bizName)} />{approver && s.interview && isVoiceOrAbout(id) && <Link href={brandWalkHref(id, "own")} className="bb-btn sm">Paste its answer</Link>}</div>
            </div>
          )}
          {versions.length > 0 && (
            <div className="hbs-card" id="versions">
              <b>Versions</b>
              {versions.map((v) => (
                <span key={v.id} className="hbs-ver"><span>v{v.version} · {v.state === "kept" ? "kept" : v.state === "draft" ? (v.source === "agent" ? `${v.made_by ?? "an agent"}'s draft` : "draft") : v.state === "replaced" ? "replaced" : "discarded"}{v.source === "interview" ? " · interview" : v.source === "mcp" ? " · Claude" : ""}</span><span>{day(v.created_at, tz)}</span></span>
              ))}
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
