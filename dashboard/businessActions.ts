"use server";
// The business menu's actions (business switcher, decided 2026-12-03, docs/tenancy.md).
// Switching (slice 1): the session cookie is issued again for another membership of the signed-in person's own address,
// tied to the same auth user or to nobody yet (then tied here, as a sign-in does). Anything else leaves the session as it was.
// New business (slice 2): an owner makes another business under their own sign-in, through newOrg like every other
// business, and is switched into it.
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { membershipsOf } from "@/core/db";
import { memberByEmail, memberById, recordSignIn } from "@/core/members";
import { newOrg } from "@/core/install";
import { saveSettings } from "@/core/settings";
import { NO_SETTINGS } from "@/core/settings-rules";
import { extensions } from "@/core/extensions";
import { NEW_BUSINESS_ADDED_BY, businessName, madeThisMonth, newBusinessBlock, slugFor } from "@/core/new-business-rules";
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

const back = (problem: string): never => redirect(`/new-business?problem=${encodeURIComponent(problem)}`);

/**
 * New business: you become its only owner; every agent starts off duty, every action type at Draft, the org switch off,
 * and nothing is copied from the business you're in. The edition is told (the hosted one starts its own trial), then
 * you're switched into it and land on setup. Owners only, at most NEW_BUSINESS_LIMITS.perPersonPerMonth in 30 days.
 */
export async function createBusiness(form: FormData): Promise<void> {
  const { me, no } = await asRole("owner");
  if (!me) return back(no.text);
  const named = businessName(form.get("name"));
  if ("problem" in named) back(named.problem);
  if (!me.userId) back("Sign out and in again first, then make the business.");
  const userId = me.userId!, name = (named as { name: string }).name;
  const block = newBusinessBlock(madeThisMonth(await membershipsOf(me.email), Date.now()));
  if (block) back(block);
  const { orgId } = await newOrg({ slug: slugFor(name), name, ownerEmail: me.email, addedBy: NEW_BUSINESS_ADDED_BY });
  const owner = await withOrg(orgId, async () => {
    await saveSettings({ ...NO_SETTINGS, ownerEmail: me.email });
    await extensions.afterNewBusiness();
    const row = await memberByEmail(me.email);
    return row && (await recordSignIn(row, userId)) ? row : null;
  });
  if (!owner) back("The business was made, but you couldn't be switched into it. Sign out and in again to open it.");
  (await cookies()).set(SESSION_COOKIE, newSessionToken(owner!.id, orgId), sessionCookieOptions());
  redirect("/start");
}
