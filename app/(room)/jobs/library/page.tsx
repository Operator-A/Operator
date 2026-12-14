import { redirect } from "next/navigation";
import { requireSession } from "@/dashboard/data";
import { libraryCards, libraryGroups } from "@/dashboard/library";
import { LibraryHome } from "@/dashboard/components/library";
import { atLeast } from "@/core/roles";

// The whole job library (docs/job-maps.md, jobs slice 4a; its own page since New job became a chat, decided 2026-12-14),
// grouped by department, all or only the jobs that fit the tools connected. Owner only, like New job. One read round.
export default async function JobLibrary({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const [q, me] = await Promise.all([searchParams, requireSession()]);
  if (!atLeast(me.role, "owner")) redirect("/");
  const { cards } = await libraryCards();
  const filter = q.show === "fits" ? "fits" : "all";
  const shown = filter === "fits" ? cards.filter((c) => c.fits) : cards;
  return <LibraryHome groups={libraryGroups(shown)} total={cards.length} fitting={cards.filter((c) => c.fits).length} filter={filter} />;
}
