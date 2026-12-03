import { redirect } from "next/navigation";
import { SignInCard } from "@/app/login/card";
import { pickBusiness } from "@/dashboard/authActions";
import { pickList } from "@/dashboard/signin";
import { safeNext } from "@/core/roles";
import { BusinessRows } from "@/dashboard/components/businessMenu";

export const metadata = { title: "Pick a business · Control Room" };

// After a sign-in, a person who is a member of more than one business picks which one to open
// (docs/tenancy.md, slice 8.1). The list comes from a short-lived signed cookie the sign-in set. Its rows are the business
// menu's own (business switcher slice 1).
export default async function Pick({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const sp = await searchParams;
  const list = await pickList();
  if (!list.length) redirect(`/login?problem=${encodeURIComponent("That sign-in has expired. Ask for a new link.")}`);
  return (
    <SignInCard>
      <span style={{ fontWeight: 650, fontSize: 15 }}>Which business?</span>
      <div className="stack" style={{ gap: 2 }}>
        <BusinessRows rows={list} action={pickBusiness} extra={{ next: safeNext(sp.next) }} />
      </div>
      <span className="muted" style={{ fontSize: 12 }}>Switch any time from the business name at the top left.</span>
    </SignInCard>
  );
}
