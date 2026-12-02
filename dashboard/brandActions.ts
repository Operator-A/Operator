"use server";
// The Brand book's buttons (docs/brand-book.md, slice 2). Each checks the member's role first: any approver may
// save a draft from the Edit form; only an owner keeps or discards one. A draft changes nothing agents read;
// keeping it does, from the next run (core/brand.ts keepDraft clears the cached card).
import { revalidatePath } from "next/cache";
import { asRole } from "./data";
import { audit } from "@/core/audit";
import { discardDraft, keepDraft, saveDraft } from "@/core/brand";
import { brandHref, isSectionId, sectionOf } from "@/core/brand-rules";

type Result = { ok: boolean; text: string; href?: string };

const refresh = (section: string) => { revalidatePath("/"); revalidatePath(`/brand/${section}`); };

/** Saves the Edit form as a draft version of a section. The fields come as JSON and are checked against the section's shape. */
export async function saveBrandForm(section: string, json: string): Promise<Result> {
  const { me, no } = await asRole("approver");
  if (no) return no;
  if (!isSectionId(section)) return { ok: false, text: "That isn't a brand book section." };
  let raw: unknown;
  try { raw = JSON.parse(String(json ?? "").slice(0, 60_000)); } catch { return { ok: false, text: "The form couldn't be read." }; }
  const got = await saveDraft(section, raw, "edit", me.email);
  if ("problem" in got) return { ok: false, text: got.problem };
  await audit(me, "brand_draft", section, { version: got.version, via: "edit" });
  refresh(section);
  return { ok: true, text: `Saved as a draft of ${sectionOf(section).title}. Keep it to use it.`, href: brandHref(section) };
}

/** Keeps a draft: agents read it from their next run. Owner only. */
export async function keepBrand(id: string): Promise<Result> {
  const { me, no } = await asRole("owner");
  if (no) return no;
  const got = await keepDraft(String(id ?? "").slice(0, 40), me.email);
  if ("problem" in got) return { ok: false, text: got.problem };
  await audit(me, "brand_keep", got.section, { version: got.version });
  refresh(got.section);
  return { ok: true, text: `Kept. Every agent reads ${sectionOf(got.section).title} from its next run.` };
}

/** Discards a waiting draft. Owner only. */
export async function discardBrand(id: string, section: string): Promise<Result> {
  const { me, no } = await asRole("owner");
  if (no) return no;
  const got = await discardDraft(String(id ?? "").slice(0, 40));
  if ("problem" in got) return { ok: false, text: got.problem };
  await audit(me, "brand_discard", isSectionId(section) ? section : "brand", { id });
  refresh(isSectionId(section) ? section : "why");
  return { ok: true, text: "Draft discarded." };
}
