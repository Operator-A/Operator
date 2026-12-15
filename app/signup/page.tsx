import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { memberFromCookie } from "@/dashboard/data";
import { SESSION_COOKIE } from "@/core/session";
import { hostsManyBusinesses } from "@/core/admin-org";
import { SignupPage } from "@/dashboard/components/signupPage";

// Invite-only sign-up (card 128 slice 3), on a deployment that hosts many businesses (core/admin-org.ts). One for a
// single business has no sign-up: an owner adds people on Settings > People, so this page is not found.
export const metadata = { title: "Sign up · Control Room" };

export default async function Signup({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (!hostsManyBusinesses()) notFound();
  // someone already signed in makes another business from inside the app, with no code (business switcher slice 2)
  if (await memberFromCookie((await cookies()).get(SESSION_COOKIE)?.value).catch(() => null)) redirect("/new-business");
  const query = Object.fromEntries(Object.entries(await searchParams).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]));
  return <SignupPage query={query} />;
}
