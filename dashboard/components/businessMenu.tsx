// The business menu (business switcher slice 1, ported from the approved mockup, decided 2026-12-03): every business
// your sign-in belongs to, the current one checked. On a wide screen it drops down from the business name at the top
// left; on a phone it sits at the top of the menu drawer. /auth/pick shows the same rows after a sign-in.
// Each row is a form, so it works before any script loads; picking one posts to the action given.
import Link from "next/link";
import type { BusinessRow } from "@/core/business-switch-rules";
import { ROLE_LABELS, type Role } from "@/core/roles";
import { Icon } from "./Icon";
import { BusinessPick } from "./businessPick";

const roleWord = (r: string) => ROLE_LABELS[r as Role] ?? r;

/** One row per business. `extra` adds hidden fields to each form (the pick page's next). */
export function BusinessRows({ rows, action, extra }: { rows: readonly BusinessRow[]; action: (form: FormData) => Promise<void>; extra?: Record<string, string> }) {
  return (
    <>
      {rows.map((b) => (
        <form key={b.memberId} action={action} className="biz-f">
          <input type="hidden" name="member" value={b.memberId} />
          {extra && Object.entries(extra).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
          <BusinessPick current={b.current}>
            <span className="biz-mark">{b.initials}</span>
            <span className="biz-t"><b>{b.name}</b><span>{roleWord(b.role)}</span></span>
            {b.current && <Icon name="check" size={18} />}
          </BusinessPick>
        </form>
      ))}
    </>
  );
}

/** New business (business switcher slice 2): the menu's last row, for owners only. */
export function NewBusinessRow() {
  return (
    <Link href="/new-business" className="biz-row biz-new" role="menuitem">
      <span className="biz-mark"><Icon name="plus" size={16} /></span>New business
    </Link>
  );
}

/** The trigger's face on a wide screen: the business's mark, its name, "Mission control" and the up-down chevron. */
export function BusinessFace({ name, initials }: { name: string; initials: string }) {
  return (
    <>
      <span className="brand-mark">{initials}</span>
      <span className="biz-name"><b>{name}</b><span className="muted">Mission control</span></span>
      <Icon name="chevrons-up-down" size={16} />
    </>
  );
}

/** Phones: the current business at the top of the drawer; tapping it opens the others. No script needed. */
export function DrawerBusinesses({ rows, action, name, initials, canAdd }: { rows: readonly BusinessRow[]; action: (form: FormData) => Promise<void>; name: string; initials: string; canAdd: boolean }) {
  const others = rows.filter((b) => !b.current);
  return (
    <details className="side-biz phone-only">
      <summary>
        <span className="brand-mark">{initials}</span>
        <span className="biz-t"><b>{name}</b><span>{others.length || canAdd ? "Switch business" : "Your business"}</span></span>
        <Icon name="chevrons-up-down" size={16} />
      </summary>
      {(others.length > 0 || canAdd) && <div className="side-biz-list"><BusinessRows rows={others} action={action} />{canAdd && <NewBusinessRow />}</div>}
    </details>
  );
}
