import Link from "next/link";
import { CONFIRMED_LINE, stillTrueLine } from "@/core/handbook-rules";
import { ActionButton } from "@/dashboard/components/client";
import { confirmStillTrue } from "@/dashboard/brandActions";

// Still true? (handbook slice 4, docs/handbook.md), to the approved mockup's department page: a quiet amber banner on a
// kept section or department page the owner hasn't kept or confirmed in 90 days (worked out in code), with Edit and
// "Yes, still true" (owner only, one tap: only the date it was last looked at changes). For a day after the tap it
// says "Confirmed today. Next check in 90 days." instead.
export function StillTrue({ rowId, days, fresh, owner, editHref }: { rowId: string; days: number | null; fresh: boolean; owner: boolean; editHref: string | null }) {
  if (fresh) return <div className="hb-fresh">{CONFIRMED_LINE}</div>;
  if (days == null) return null;
  return (
    <div className="hb-st">
      <span className="hb-st-t"><b>Still true?</b><span>{stillTrueLine(days)}</span></span>
      {owner && editHref && <Link href={editHref} className="hb-st-edit">Edit</Link>}
      <ActionButton className="hb-st-yes" action={confirmStillTrue.bind(null, rowId)} disabled={!owner} title={owner ? undefined : "Only an owner can confirm it"}>Yes, still true</ActionButton>
    </div>
  );
}
