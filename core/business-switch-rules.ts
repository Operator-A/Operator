// Switching businesses inside the Control Room (business switcher slice 1, decided 2026-12-03): which of an
// address's memberships the signed-in person may open without signing in again. Pure, so check:tenancy tests it.
//
// A membership is switchable when it has the signed-in member's own address (membershipsOf already reads by
// address) and is tied to the same auth user, or to nobody yet (someone added them after they signed in; the
// switch then ties it, as a sign-in does). One tied to another auth user is never offered or opened.
import { initials } from "./business-rules";

export interface MembershipLike { memberId: string; orgId: string; orgName: string; role: string; userId: string | null }
export interface SignedIn { userId: string | null; orgId: string; memberId: string }
export interface BusinessRow { memberId: string; orgId: string; name: string; initials: string; role: string; current: boolean }

/** Of the memberships of `me`'s own address (membershipsOf), the ones `me` may switch to, the current one included. Nothing when the session isn't tied to an auth user. */
export function switchable<T extends MembershipLike>(me: SignedIn, all: readonly T[]): T[] {
  return all.filter((m) => (m.memberId === me.memberId && m.orgId === me.orgId) || (!!me.userId && (m.userId === null || m.userId === me.userId)));
}

/** The rows the business menu and /auth/pick show: by name, the current one marked. */
export function businessRows(list: readonly MembershipLike[], currentOrgId: string | null): BusinessRow[] {
  return list
    .map((m) => ({ memberId: m.memberId, orgId: m.orgId, name: m.orgName || "Your business", initials: initials(m.orgName || ""), role: m.role, current: m.orgId === currentOrgId }))
    .sort((a, b) => a.name.localeCompare(b.name, "en", { sensitivity: "base" }) || a.orgId.localeCompare(b.orgId));
}
