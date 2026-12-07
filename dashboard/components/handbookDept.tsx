import Link from "next/link";
import { DEPT_FIELDS, HANDBOOK_HREF, confirmedLately, deptHref, staleDays, whoDrafted, type BrandRow } from "@/core/handbook-rules";
import { saveHowWeWork } from "@/dashboard/handbookDeptActions";
import { orgAddDeptRule, orgForgetDeptRule } from "@/dashboard/orgActions";
import { discardBrand, keepBrand } from "@/dashboard/brandActions";
import { ActionButton } from "@/dashboard/components/client";
import { StillTrue } from "@/dashboard/components/handbookStillTrue";
import { DeptRules, HowWeWork } from "./handbookDeptForms";

// A department's Handbook page (handbook slice 3, docs/handbook.md), to the approved mockup's department page: How we
// work on the left, the rules this team follows on the right, and who reads it. Only agents seated in the department
// read its page (their head included); the chief of staff reads one line per department. Slice 4: Still true? 90 days
// after the last Keep or confirm (worked out in code), and an agent's draft (handbook_draft) with Keep and Discard.

const BACK = <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>;
const day = (iso: string, tz: string) => new Date(iso).toLocaleDateString("en-US", { timeZone: tz, month: "short", day: "numeric" });

export function DeptPageView({ id, name, readBy, fields, keptRow, draft, rules, owner, editing, now, tz }: {
  id: string; name: string; readBy: string; fields: Record<string, string> | null; keptRow: BrandRow | null; draft: BrandRow | null;
  rules: { id: string; text: string }[]; owner: boolean; editing: boolean; now: number; tz: string;
}) {
  const df = (draft?.fields ?? null) as Record<string, string> | null;
  return (
    <div className="dp hbs hbp">
      <header className="hb-sh">
        <Link href={HANDBOOK_HREF} className="hb-back" aria-label="Back to Handbook">{BACK}</Link>
        <div className="hb-hl">
          <span className="bb-lab">Handbook · Departments</span>
          <h1>{name}</h1>
        </div>
        <span className="hbd-read">{readBy}</span>
      </header>
      <div className="hbd-main">
        <section className="hbp-card hbd-doc">
          {draft && df && (
            <div className="hbd-draft">
              <div className="hbs-banner">
                <span className="hbs-av" aria-hidden="true">{whoDrafted(draft).replace(/^(Drafted|Written) by /, "").slice(0, 1).toUpperCase()}</span>
                <span className="hbs-bt"><b>{whoDrafted(draft)} · version {draft.version}</b><span>Drafted {day(draft.created_at, tz)}.{draft.run_id && <> <Link href={`/runs/${draft.run_id}`}>See the run</Link></>} Agents here don&apos;t read it until {owner ? "you keep it" : "an owner keeps it"}.</span></span>
                <ActionButton className="hbs-discard" action={discardBrand.bind(null, draft.id, "dept")} disabled={!owner}>Discard</ActionButton>
                <ActionButton className="hbs-keepv" action={keepBrand.bind(null, draft.id)} disabled={!owner} title={owner ? undefined : "Only an owner can keep a draft"}>Keep this version</ActionButton>
              </div>
              <div className="hbd-grid">
                {DEPT_FIELDS.filter((d) => df[d.key] || fields?.[d.key]).map((d) => {
                  const changed = (df[d.key] ?? "") !== (fields?.[d.key] ?? "");
                  return (
                    <span key={d.key} className="hbd-kv"><span>{d.label}</span>
                      <span className="hbs-val">{changed && fields?.[d.key] && <span className="hbs-old">{fields[d.key]}</span>}{df[d.key] ? <span className={changed ? "hbs-new" : undefined}>{df[d.key]}</span> : <span className="hbs-old">Taken out</span>}</span>
                    </span>
                  );
                })}
              </div>
            </div>
          )}
          {keptRow && !draft && !editing && <StillTrue rowId={keptRow.id} days={staleDays(keptRow, now)} fresh={confirmedLately(keptRow, now)} owner={owner} editHref={`${deptHref(id)}?edit=1`} />}
          <HowWeWork key={editing ? "edit" : "show"} fields={fields} canEdit={owner} startEditing={editing && owner} save={saveHowWeWork.bind(null, id)} />
        </section>
        <aside className="hbp-col-r">
          <section className="hbp-card glass hbd-rules"><DeptRules rules={rules} canEdit={owner} add={orgAddDeptRule.bind(null, id)} forget={orgForgetDeptRule} /></section>
          <section className="hbp-card why"><p>Other departments never see this page. The chief of staff reads what each department is for.</p></section>
        </aside>
      </div>
    </div>
  );
}
