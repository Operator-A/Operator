"use server";
// The claim page's one action (one-click Shopify connect, slice 4, docs/shopify-connect.md): "Use another business"
// signs out and back in, so the existing business picker (/auth/pick) chooses. Nothing reads another business here.
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { asRole } from "@/dashboard/data";
import { SESSION_COOKIE } from "@/dashboard/session";

export async function claimWithAnotherBusiness(): Promise<void> {
  const { no } = await asRole("viewer"); if (no) redirect("/login?next=%2Fshopify%2Fclaim");
  (await cookies()).delete(SESSION_COOKIE);
  redirect("/login?next=%2Fshopify%2Fclaim");
}
