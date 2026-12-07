import { HANDBOOK_HREF } from "@/core/handbook-rules";
import { redirect } from "next/navigation";
import { loadBook } from "@/core/handbook";
import { brandWalkHref, walkNext } from "@/core/brand-onboarding-rules";

// /handbook/walk (brand book onboarding slice 2, handbook slice 1): opens the walk at the next open talk section, or the Handbook once all are kept.
export default async function BrandWalkStart() {
  const book = await loadBook();
  const id = walkNext(book.kept, book.drafts, null);
  redirect(id ? brandWalkHref(id) : HANDBOOK_HREF);
}
