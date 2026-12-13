import { notFound } from "next/navigation";
import { requireSession } from "@/dashboard/data";
import { libraryPage } from "@/dashboard/library";
import { readLibraryId } from "@/core/job-library-rules";
import { LibraryJobView } from "@/dashboard/components/library";
import { atLeast } from "@/core/roles";

// One library job (docs/job-maps.md, jobs slice 4a): its steps, what it needs, and Use this job. One read round.
export default async function LibraryJobPage({ params }: { params: Promise<{ id: string }> }) {
  const [{ id }, me] = await Promise.all([params, requireSession()]);
  const lid = readLibraryId(id);
  const p = lid ? await libraryPage(lid) : null;
  if (!p) notFound();
  return <LibraryJobView p={p} owner={atLeast(me.role, "owner")} />;
}
