// Settings > Shared brain (docs/shared-brain.md, docs/settings.md): the business's choice to share counts, and, for the
// admin business's owners only, OPERATOR's playbook and the sign-up codes. Not found on a deployment for one business
// (core/admin-org.ts).
import { notFound } from "next/navigation";
import { requireSession } from "@/dashboard/data";
import { hostsManyBusinesses } from "@/core/admin-org";
import { BrainCard } from "@/dashboard/components/brainCard";
import { PlaybookCard } from "@/dashboard/components/playbookCard";
import { SignupCodesCard } from "@/dashboard/components/signupCodesCard";

export default async function BrainPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (!hostsManyBusinesses()) notFound();
  const [sp] = await Promise.all([searchParams, requireSession()]);
  const query = Object.fromEntries(Object.entries(sp).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]));
  return (
    <>
      <BrainCard query={query} />
      <PlaybookCard query={query} />
      <SignupCodesCard query={query} />
    </>
  );
}
