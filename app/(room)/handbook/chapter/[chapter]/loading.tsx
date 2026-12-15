// A handbook chapter's loading screen: drawn like the page (docs/speed.md "Loading screens match their pages"). Products
// has a page of its own.
"use client";
import { usePathname } from "next/navigation";
import { ChapterSkel } from "@/dashboard/components/pageSkels";

export default function Loading() {
  return <ChapterSkel products={usePathname().split("/").pop() === "products"} />;
}
