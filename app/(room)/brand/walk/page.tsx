import { redirect } from "next/navigation";
import { loadBook } from "@/core/brand";
import { brandWalkHref, walkNext } from "@/core/brand-onboarding-rules";
import { companyHref } from "@/dashboard/company-rules";

// /brand/walk (brand book onboarding slice 2): opens the walk at the next open talk section, or the Brand tab once all are kept.
export default async function BrandWalkStart() {
  const book = await loadBook();
  const id = walkNext(book.kept, book.drafts, null);
  redirect(id ? brandWalkHref(id) : companyHref("brand"));
}
