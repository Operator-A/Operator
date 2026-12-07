import { notFound } from "next/navigation";
import { getTz, requireSession } from "@/dashboard/data";
import { atLeast } from "@/core/roles";
import { loadBusiness } from "@/core/business";
import { UNKNOWN_BUSINESS } from "@/core/business-rules";
import { handbookNow, loadHandbookRows, loadSectionRows } from "@/core/handbook";
import { isSectionId, type SectionId } from "@/core/handbook-rules";
import { loadCaps } from "@/core/gateway";
import { HandbookSectionView } from "@/dashboard/components/handbookSection";

// A Handbook section (handbook slice 1, docs/handbook.md): one read round (the caps only on a money policy), then the
// view (dashboard/components/handbookSection.tsx).
export default async function HandbookSection({ params, searchParams }: { params: Promise<{ section: string }>; searchParams: Promise<{ edit?: string }> }) {
  const [{ section }, sp, me, tz, biz] = await Promise.all([params, searchParams, requireSession(), getTz(), loadBusiness().catch(() => UNKNOWN_BUSINESS)]);
  if (!isSectionId(section)) notFound();
  const id: SectionId = section;
  const money = id === "returns" || id === "discounts";
  const [rows, versions, caps, now] = await Promise.all([loadHandbookRows(), loadSectionRows(id), money ? loadCaps().catch(() => null) : Promise.resolve(null), handbookNow()]);
  const approver = atLeast(me.role, "approver");
  return <HandbookSectionView id={id} rows={rows} versions={versions} caps={caps} owner={atLeast(me.role, "owner")} approver={approver} editing={sp.edit != null && approver} tz={tz} bizName={biz.name} now={now} />;
}
