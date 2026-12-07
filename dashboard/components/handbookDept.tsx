import Link from "next/link";
import { HANDBOOK_HREF } from "@/core/handbook-rules";
import { saveHowWeWork } from "@/dashboard/handbookDeptActions";
import { orgAddDeptRule, orgForgetDeptRule } from "@/dashboard/orgActions";
import { DeptRules, HowWeWork } from "./handbookDeptForms";

// A department's Handbook page (handbook slice 3, docs/handbook.md), to the approved mockup's department page: How we
// work on the left, the rules this team follows on the right, and who reads it. Only agents seated in the department
// read its page (their head included); the chief of staff reads one line per department. Still true? comes in slice 4.

const BACK = <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>;

export function DeptPageView({ id, name, readBy, fields, rules, owner }: { id: string; name: string; readBy: string; fields: Record<string, string> | null; rules: { id: string; text: string }[]; owner: boolean }) {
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
        <section className="hbp-card hbd-doc"><HowWeWork fields={fields} canEdit={owner} save={saveHowWeWork.bind(null, id)} /></section>
        <aside className="hbp-col-r">
          <section className="hbp-card glass hbd-rules"><DeptRules rules={rules} canEdit={owner} add={orgAddDeptRule.bind(null, id)} forget={orgForgetDeptRule} /></section>
          <section className="hbp-card why"><p>Other departments never see this page. The chief of staff reads what each department is for.</p></section>
        </aside>
      </div>
    </div>
  );
}
