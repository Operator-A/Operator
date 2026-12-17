"use server";
// Settings > Businesses (remove a business slice 2, docs/tenancy.md "Removing a business", decided 2026-12-16): the one
// action. Owners only (asRole), and core/remove-business.ts checks again that they own the admin business, that the
// business isn't the admin business and that the typed name matches its own row. Lands back on the list.
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { removeBusiness } from "@/core/remove-business";
import { asRole } from "./data";

const LIST = "/settings/businesses";

/** Removes one business with all its data, after its exact name was typed. Can't be undone. */
export async function removeBusinessNow(form: FormData): Promise<void> {
  const { me, no } = await asRole("owner");
  const id = String(form.get("id") ?? "");
  const back = `${LIST}/${encodeURIComponent(id)}`;
  if (!me) redirect(`${back}?problem=${encodeURIComponent(no.text)}`);
  const r = await removeBusiness(me, id, form.get("typed"));
  if (!r.ok) redirect(`${back}?problem=${encodeURIComponent(r.problem)}`);
  revalidatePath(LIST);
  redirect(`${LIST}?removed=${encodeURIComponent(r.name)}`);
}
