import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { memberFromCookie } from "@/dashboard/data";
import { SESSION_COOKIE } from "@/core/session";
import { extensions } from "@/core/extensions";

// Sign-up for the hosted edition (invite-only, card 128 slice 3). The open edition has no sign-up:
// an owner adds people on Settings > People, so this page is not found.
export const metadata = { title: "Sign up · Control Room" };

export default async function Signup({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const Page = extensions.SignupPage;
  if (!Page) notFound();
  // someone already signed in makes another business from inside the app, with no code (business switcher slice 2)
  if (await memberFromCookie((await cookies()).get(SESSION_COOKIE)?.value).catch(() => null)) redirect("/new-business");
  const query = Object.fromEntries(Object.entries(await searchParams).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]));
  return <Page query={query} />;
}
