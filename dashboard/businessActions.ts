"use server";
// Switching businesses from the business menu (business switcher slice 1, decided 2026-12-03, docs/tenancy.md).
// The session cookie is issued again for another membership of the signed-in person's own address, tied to the
// same auth user or to nobody yet (then tied here, as a sign-in does). Anything else leaves the session as it was.
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { membershipsOf } from "@/core/db";
import { memberById, recordSignIn } from "@/core/members";
import { withOrg } from "@/core/tenancy";
import { switchable } from "@/core/business-switch-rules";
import { SESSION_COOKIE, newSessionToken, sessionCookieOptions } from "@/core/session";
import { asRole } from "./data";

/** Opens another of your businesses; lands on its Company page (which sends a business still setting up to /start). */
export async function switchBusiness(form: FormData): Promise<void> {
  const { me, no } = await asRole("viewer");
  if (no) redirect("/");
  const memberId = String(form.get("member") ?? "");
  const target = switchable({ userId: me.userId, orgId: me.orgId, memberId: me.id }, await membershipsOf(me.email)).find((m) => m.memberId === memberId);
  if (!target || target.orgId === me.orgId || !me.userId) redirect("/");
  const userId = me.userId;
  const tied = await withOrg(target.orgId, async () => {
    const row = await memberById(target.memberId);
    return !!row && row.email === me.email && (await recordSignIn(row, userId));
  });
  if (tied) (await cookies()).set(SESSION_COOKIE, newSessionToken(target.memberId, target.orgId), sessionCookieOptions());
  redirect("/");
}
